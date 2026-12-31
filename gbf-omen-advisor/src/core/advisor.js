/**
 * 顾问：把战斗状态、预兆进度、取舍和求解结果整理成面板可以直接显示的内容。
 */
import { hpRatio, isSkillReady } from './battle-state.js';
import { describeWait, viewGuide, viewLevel, viewThreat, viewUpcoming } from './briefing.js';
import { findBoss } from './guide.js';
import { describeBoost, describeCondition, describeEffect, describeHurt, formatValue } from './labels.js';
import { estimate } from './learner.js';
import { hpPercentOf, knownOmens } from './omen-book.js';
import { KINDS } from './omen-parser.js';
import { evaluateOmen } from './progress.js';
import { DEFENSES, parseSkill } from './skill-parser.js';
import { evaluatePlan, predictDamage } from './solver.js';
import { assess, decide, planAhead } from './strategy.js';
import { findNumbers, nameKey } from './text.js';
import { translateComment } from './translate.js';
import { upcomingOmens } from './upcoming.js';

/**
 * @typedef {object} Context
 * @property {object|null} state   战斗状态
 * @property {import('./learner.js').Learned} learned
 * @property {Record<string, 'avoid'|'prefer'>} preferences 以技能 id 为键
 * @property {Record<string, object>} rules     玩家指定的条件含义
 * @property {Record<string, boolean>} anyModes 哪些预兆只要满足任意一条
 * @property {Record<string, keyof import('./levels.js').LEVELS>} priorities 玩家改过的重要程度
 * @property {import('./omen-book.js').OmenBook} book
 */

const VERDICT_TEXT = {
  met: ['条件应该已经满足', '如果游戏里预兆还在，说明有条件理解错了，可以在下面改。'],
  unknown: ['还看不懂这个条件', '请在下面指定它是什么意思，之后会自动记住。'],
  uncancellable: ['这个预兆没有解除条件', '准备好承受这次攻击。'],
  safe: ['照这样打就能解除', '按保守估计也够。'],
  likely: ['照这样打大概率能解除', '保守估计差一点，平均水平绰绰有余。'],
  risky: ['有机会解除，但不稳', '要打出平均水平才刚好够，最好同时做好承受的准备。'],
  guess: ['估计这样打能解除', '还缺你队伍的实战数据，数值只是粗略估计；打过一两回合后会换成实际数据。'],
  impossible: ['这回合估计解不掉', '能用的都用上也不够，不如省下技能准备承受。'],
};

/** 前排位置 → 角色名。 */
const memberName = (state, pos) => state.members[state.formation[pos]].name;
const nameOf = ({ zh, omen }) => zh || omen.name;
const actionNames = (candidates) => candidates.map(({ item }) => `「${item?.name ?? 'フェイタルチェイン'}」`).join('');

/* ---------- 预兆 ---------- */

function viewGoal(goal, rules) {
  return {
    key: goal.key,
    raw: goal.raw,
    known: goal.known,
    met: goal.met,
    manual: Object.hasOwn(rules, goal.key),
    // 指定含义时要选哪个数字是目标。
    numbers: findNumbers(goal.raw).map(({ value }) => value),
    alternatives: goal.alternatives.map(({ condition, total, remaining }) => ({
      label: describeCondition(condition),
      progress: total > 0 ? Math.min(1, (total - remaining) / total) : 1,
      done: formatValue(condition, total - remaining),
      total: formatValue(condition, total),
    })),
  };
}

function viewTargets(state, targets) {
  if (targets === 'all') return '全体';
  return targets.map((pos) => state.members[state.formation[pos]]?.name).filter(Boolean).join('、');
}

function viewOmen({ state, rules }, assessment) {
  const { omen, key, zh, guide, mode, goals, met, threat } = assessment;
  return {
    key,
    boss: state.bosses.length > 1 ? state.bosses[omen.pos]?.name : '',
    name: nameOf(assessment),
    original: zh ? omen.name : '',
    comment: omen.comment,
    translation: guide ? null : translateComment(omen.comment),
    effect: guide?.effect ?? '',
    why: guide?.why ?? '',
    level: goals.length > 0 ? viewLevel(assessment) : null,
    hurt: guide?.hurt.map(describeHurt) ?? [],
    threat: viewThreat(threat),
    targets: viewTargets(state, omen.targets),
    mode,
    met,
    goals: goals.map((goal) => viewGoal(goal, rules)),
  };
}

/* ---------- 方案 ---------- */

/** 先给强化，再上弱体和驱散，然后打伤害，召唤和 FC 收尾。 */
function stepOrder({ type, effect }) {
  if (type === 'summon') return 4;
  if (type === 'fatalChain') return 5;
  if (describeBoost(effect).length > 0) return 1;
  return effect.hits > 0 ? 3 : 2;
}

/** 这个行动对各条件大约推进多少；对攻击阶段的帮助也写上。 */
function explainGain(candidate, conditions) {
  const gains = conditions.flatMap(({ condition }, i) => {
    const gain = candidate.gain[i];
    return gain > 0 ? `${describeCondition(condition)} +${formatValue(condition, gain)}` : [];
  });
  return [...new Set([...gains, ...describeBoost(candidate.effect)])];
}

function viewStep(state, candidate, conditions) {
  const step = {
    type: candidate.type,
    iconType: candidate.item?.iconType ?? null,
    gains: explainGain(candidate, conditions),
    guessed: candidate.basis === 'text',
  };
  switch (candidate.type) {
    case 'skill':
      return { ...step, actor: memberName(state, candidate.pos), name: candidate.item.name, slot: candidate.item.slot };
    case 'summon':
      return { ...step, actor: candidate.item.key === 'supporter' ? '支援召唤' : `召唤 ${candidate.item.key}`, name: candidate.item.name };
    default:
      return { ...step, actor: '全队', name: 'フェイタルチェイン' };
  }
}

const MOVE_LABELS = { ca: '奥义', ta: '三连击', attack: '普攻' };

function viewAttackStep(state, { moves, doneBeforeAttack }) {
  if (doneBeforeAttack) return { type: 'attack', name: '条件已满足，照常攻击', gains: [] };
  const groups = Object.keys(MOVE_LABELS).flatMap((move) => {
    const names = moves.filter((entry) => entry.move === move).map(({ pos }) => memberName(state, pos));
    return names.length > 0 ? `${names.join('、')}${MOVE_LABELS[move]}` : [];
  });
  return { type: 'attack', name: '攻击', gains: groups };
}

/** 奥义开关和现在不一样时才需要一步。 */
function viewToggle(state, caOn) {
  return caOn === state.caLocked ? [{ type: 'toggle', name: caOn ? '打开奥义' : '关闭奥义', gains: [] }] : [];
}

function viewPlanSteps(state, solution) {
  const { plan, average, conditions } = solution;
  const chosen = average.candidates.filter(({ key }) => plan.keys.includes(key)).sort((a, b) => stepOrder(a) - stepOrder(b));
  return [
    ...chosen.map((candidate) => viewStep(state, candidate, conditions)),
    ...viewToggle(state, plan.caOn),
    viewAttackStep(state, evaluatePlan(average, plan)),
  ];
}

/** 每个条件还需要多少、预计能打出多少（保守～平均）。 */
function viewForecast({ conditions, safe, average, plan, reach }) {
  const low = plan ? evaluatePlan(safe, plan).total : reach;
  const high = plan ? evaluatePlan(average, plan).total : reach;
  return conditions.map(({ condition, remaining }, i) => {
    const [from, to] = [low[i], high[i]].map((value) => formatValue(condition, value));
    return {
      label: describeCondition(condition),
      need: formatValue(condition, remaining),
      expected: from === to ? from : `${from}～${to}`,
      enough: low[i] >= remaining,
    };
  });
}

/** 谁该防御：算得出伤害时只要不防御会倒下的人，算不出时被点名的都算上。 */
function membersToGuard(state, omens) {
  const threats = omens.flatMap(({ threat }) => threat.members);
  const isNeeded = ({ outcome }) => outcome === 'guard' || outcome === 'unknown';
  return state.formation
    .map((index) => state.members[index])
    .filter((member) => member?.alive && member.canGuard && !member.guarding)
    .filter((member) => threats.some((threat) => threat.index === member.index && isNeeded(threat)));
}

/** 解不掉或没把握时，还能靠什么扛过去。 */
function viewMitigation(state, omens, plannedKeys) {
  const skills = state.skills.flatMap((skill) => {
    const { defenses } = parseSkill(skill.text, skill.iconType);
    if (defenses.length === 0 || plannedKeys.includes(`skill:${skill.id}`) || !isSkillReady(state, skill)) return [];
    const actor = state.members[skill.member].name;
    return { actor, name: skill.name, labels: defenses.map((defense) => DEFENSES[defense]) };
  });
  return { skills, guards: membersToGuard(state, omens).map(({ name }) => name) };
}

/**
 * 结论是不是建立在猜测上。技能说明会写打几次，但不写伤害数值；
 * 普攻至少打一次是肯定的，再往上能打几次、打多少，全靠实战数据。
 */
function isGuesswork({ verdict, conditions, safe, average, plan }) {
  if (!conditions) return false;
  const advances = (gain, isAffected) => conditions.some(({ condition }, i) => isAffected(condition) && gain[i] > 0);
  const needsDamage = (condition) => KINDS[condition.kind].amount || condition.threshold;
  const needsHits = ({ kind }) => kind === 'hits' || kind === 'damage';

  const chosen = average.candidates.filter(({ key }) => !plan || plan.keys.includes(key));
  if (chosen.some(({ basis, gain }) => basis === 'text' && advances(gain, needsDamage))) return true;
  if (plan && evaluatePlan(safe, plan).doneBeforeAttack) return false;
  const isUncertain = verdict === 'safe' ? needsDamage : needsHits;
  return average.members.some(({ observed, attackGain }) => !observed && advances(attackGain, isUncertain));
}

/** 后面的哪个预兆，几个形态同时可能出现时只举一个例子。 */
function describeRivals(rivals) {
  const [first] = rivals;
  const others = rivals.filter(({ turns }) => turns === first.turns).length - 1;
  return `${describeWait(first)}的「${first.guide?.zh ?? first.entry.name}」${others > 0 ? '等' : ''}`;
}
const rivalKeeps = (rivals) => actionNames([...new Map(rivals.flatMap(({ keep }) => keep.map((item) => [item.key, item]))).values()]);

function viewNotes(omens, { action, solution, targets, rivals, hold }, isGuess) {
  const notes = [];
  const goals = targets.flatMap((omen) => omen.goals);
  const turnLimit = Math.max(0, ...goals.map((goal) => goal.turnLimit));
  if (goals.some(({ known }) => !known) && solution.verdict !== 'unknown') {
    notes.push('有条件没认出来，方案没有把它算进去。');
  }
  if (turnLimit > 0 && solution.verdict === 'impossible') {
    notes.push(`条件限时 ${turnLimit} 回合，可以跨回合累计，这回合先推进一部分也算数。`);
  }
  if (isGuess && solution.verdict === 'impossible') {
    notes.push('还缺你队伍的实战数据，这个结论偏保守；打过一两回合后会更准。');
  }
  if (action !== 'endure' && rivals.length > 0) {
    notes.push(`会用到本来想留给${describeRivals(rivals)}的${rivalKeeps(rivals)}。这次不解可能有人倒下，所以先解这个。`);
  }
  if (hold) {
    const isReleased = action !== 'endure' && solution.plan?.caOn;
    notes.push(
      isReleased
        ? `奥义会放掉，${describeRivals([hold])}可能来不及攒回来。`
        : `${describeRivals([hold])}要靠奥义，这回合先把奥义槽留着。`,
    );
  }
  if (solution.conditions?.some(({ condition }) => condition.kind === 'debuff' || condition.kind === 'status')) {
    notes.push('弱体可能 miss，没中时方案会马上重新计算。');
  }
  if (new Set(omens.map(({ omen }) => omen.pos)).size > 1) {
    notes.push('有多个敌人同时出现预兆，单体技能只能打到一个，注意切换目标。');
  }
  return notes;
}

/** 没打算解的预兆，说明为什么扛更划算。 */
const ENDURE_TEXT = {
  level: () => ['这个不用专门解', '不值得花技能，扛过去就好。'],
  expensive: ({ solution }) => ['这次扛过去更划算', `要解得用掉 ${solution.plan.keys.length} 个技能或召唤，为它不值得。`],
  reserved: ({ rivals }) => ['先扛这次，技能留给后面', `要解就得用掉${rivalKeeps(rivals)}，留给${describeRivals(rivals)}更值。`],
};

/** 这些情况下要同时给出承受攻击的手段。 */
const NEEDS_MITIGATION = new Set(['guess', 'risky', 'impossible', 'uncancellable', 'unknown', 'endure']);

function viewEndure(state, decision, omens) {
  const { reason, solution, hold } = decision;
  const [headline, detail] = ENDURE_TEXT[reason](decision);
  const guards = membersToGuard(state, omens).map(({ name }) => name);
  const isEveryone = guards.length === state.formation.filter((index) => state.members[index]?.alive).length;
  return {
    verdict: 'endure',
    headline,
    detail,
    steps: [
      ...(guards.length > 0 ? [{ type: 'guard', name: '防御', gains: [guards.join('、')] }] : []),
      ...(hold ? viewToggle(state, false) : []),
      { type: 'attack', name: isEveryone ? '按攻击结束回合' : guards.length > 0 ? '其他人照常攻击' : '照常攻击', gains: [] },
    ],
    forecast: [],
    alternative: solution.plan ? { steps: viewPlanSteps(state, solution), forecast: viewForecast(solution) } : null,
  };
}

/** 跨回合累计的预兆，这回合推进得够不够快。 */
function describeSpread({ pace, targets }) {
  const turnsLeft = Math.max(...targets.map((omen) => omen.turnsLeft));
  const headline = '分几回合解，这回合先推进一部分';
  return pace === turnsLeft
    ? [headline, `进度跨回合累计。照这样打，大约 ${pace} 回合能解完。`]
    : [headline, `进度跨回合累计。照这样打大约要 ${pace} 回合，比建议的 ${turnsLeft} 回合慢，能多推进就多推进。`];
}

function viewSolve(state, decision, isGuess) {
  const { action, solution, targets } = decision;
  const { plan, conditions } = solution;
  const verdict = plan && isGuess ? 'guess' : solution.verdict;
  const isStuck = verdict === 'impossible' && targets.some(({ turnsLeft }) => turnsLeft > 1);
  const [headline, detail] =
    action === 'spread' ? describeSpread(decision) : isStuck ? ['这回合推进不了多少', '进度跨回合累计，先照常攻击。'] : VERDICT_TEXT[verdict];
  return {
    verdict,
    headline: action === 'solve' && verdict === 'safe' && plan.keys.length === 0 ? '直接攻击就能解除' : headline,
    detail,
    steps: plan ? viewPlanSteps(state, solution) : [],
    forecast: conditions ? viewForecast(solution) : [],
    alternative: null,
  };
}

function viewPlan({ state }, omens, decision) {
  const isGuess = isGuesswork(decision.solution);
  const plan = decision.action === 'endure' ? viewEndure(state, decision, omens) : viewSolve(state, decision, isGuess);
  const plannedKeys = decision.action === 'endure' ? [] : (decision.solution.plan?.keys ?? []);
  const mitigation = NEEDS_MITIGATION.has(plan.verdict) ? viewMitigation(state, omens, plannedKeys) : null;
  return {
    ...plan,
    // 扛的时候，防御已经写在步骤里了。
    mitigation: mitigation && plan.verdict === 'endure' ? { ...mitigation, guards: [] } : mitigation,
    notes: viewNotes(omens, decision, isGuess),
  };
}

/* ---------- 这回合能打多少 ---------- */

const DAMAGE = { kind: 'damage', source: 'any' };
const percentOf = (boss, damage) => (damage / boss.hpMax) * 100;

/** 只按攻击、不用技能。`caOn` 为空时按现在的奥义开关。 */
const justAttack = ({ caLocked }, caOn = !caLocked) => ({ keys: [], caOn });

/** 实际会怎么打：照方案；没有方案就只攻击，该防御的人防御，要留的奥义留着。 */
function likelyMoves(context, omens, decision, ahead) {
  const { state } = context;
  if (decision && decision.action !== 'endure' && decision.solution.plan) return { context, plan: decision.solution.plan };
  const holds = ahead.some((group) => group.omens.some(({ needsCharge }) => needsCharge));
  const guards = decision?.action === 'endure' ? membersToGuard(state, omens) : [];
  const members = state.members.map((member) => (guards.includes(member) ? { ...member, guarding: true } : member));
  return { context: { ...context, state: { ...state, members } }, plan: justAttack(state, holds ? false : undefined) };
}

/**
 * 打完之后敌人大约剩多少 HP、会不会碰到下一个触发点。只算自己的伤害。
 * 有好几个敌人时分不清打在谁身上，只给总伤害。
 */
function viewOutlook({ context, plan }, ahead) {
  const enemies = context.state.bosses.filter(({ alive }) => alive);
  const damage = predictDamage(context, plan);
  if (!damage) return null;
  const [low, high] = [damage.low, damage.high].map((value) => formatValue(DAMAGE, value));
  const total = { damage: low === high ? low : `${low}～${high}`, hpAfter: null, crossed: [] };
  if (enemies.length !== 1 || !(enemies[0].hpMax > 0)) return total;

  const [boss] = enemies;
  const left = Math.max(0, hpRatio(boss) - percentOf(boss, damage.high));
  const crossed = ahead.filter(({ trigger }) => trigger.type === 'hp' && trigger.percents[0] >= left);
  return {
    ...total,
    hpAfter: Math.round(left * 10) / 10,
    crossed: crossed.map(({ trigger, omens }) => ({
      percent: trigger.percents[0],
      names: omens.map(({ guide, entry }) => guide?.zh ?? entry.name),
      isDangerous: omens.some(({ level, verdict }) => level === 'must' && verdict === 'impossible'),
    })),
  };
}

/* ---------- 技能一览 ---------- */

function viewSkills({ state, learned, preferences }) {
  return state.formation.flatMap((index) => {
    const member = state.members[index];
    if (!member) return [];
    const skills = state.skills
      .filter((skill) => skill.member === index)
      .map((skill) => {
        const samples = learned.skills[skill.id]?.samples ?? [];
        const damage = samples.length > 0 ? estimate(samples, DAMAGE, 'average') : 0;
        return {
          id: skill.id,
          name: skill.name,
          iconType: skill.iconType,
          ready: isSkillReady(state, skill),
          recast: skill.recast,
          effects: describeEffect(parseSkill(skill.text, skill.iconType)),
          observed: samples.length,
          damage: damage > 0 ? formatValue(DAMAGE, damage) : '',
          preference: preferences[skill.id] ?? null,
        };
      });
    return { name: member.name, skills };
  });
}

/* ---------- 对外接口 ---------- */

/** 每个敌人对应的攻略。名字对不上时，靠它出现过的预兆来认。 */
function matchBosses({ state, book }) {
  return state.bosses.map((boss) => {
    const shown = state.omens.filter(({ pos }) => pos === boss.pos).map(({ name }) => name);
    const seen = knownOmens(book, boss).map(({ entry }) => entry.name);
    return findBoss(boss, [...shown, ...seen]);
  });
}

function viewBoss(boss, found) {
  return {
    name: found?.guide.zh ?? boss.name,
    original: found ? boss.name : '',
    hpPercent: hpPercentOf(boss),
    ct: boss.ct,
    ctMax: boss.ctMax,
  };
}

/** 结束的预兆只记了名字，换成译名。 */
function viewResolved({ resolved, turn }, matches) {
  if (resolved.turn !== turn) return [];
  const translate = (name) => matches.flatMap((found) => found?.guide.omens ?? []).find(({ keys }) => keys.includes(nameKey(name)))?.zh ?? name;
  return resolved.omens.map(({ name, result }) => ({ name: translate(name), result }));
}

/** @param {Context} context */
export function buildView(context) {
  const { state } = context;
  if (!state) return { phase: 'waiting' };

  const matches = matchBosses(context);
  const view = {
    phase: state.ended ? 'ended' : 'battle',
    turn: state.turn,
    bosses: state.bosses.filter(({ alive }) => alive).map((boss) => viewBoss(boss, matches[boss.pos])),
    resolved: viewResolved(state, matches),
    omens: [],
    plan: null,
    outlook: null,
    upcoming: [],
    guides: [],
    party: viewSkills(context),
  };
  // 战斗结束后就不用再给建议了。
  if (state.ended) return view;

  const ownDamage = predictDamage(context, justAttack(state));
  const target = state.bosses.find(({ alive, hpMax }) => alive && hpMax > 0);
  const ahead = planAhead(context, upcomingOmens(context, matches, ownDamage && target ? percentOf(target, ownDamage.high) : null));
  const omens = state.omens.map((omen) => assess(context, matches[omen.pos], evaluateOmen(omen, context)));
  const decision = omens.length > 0 ? decide(context, omens, ahead) : null;
  return {
    ...view,
    omens: omens.map((omen) => viewOmen(context, omen)),
    plan: decision && viewPlan(context, omens, decision),
    outlook: viewOutlook(likelyMoves(context, omens, decision, ahead), ahead),
    upcoming: viewUpcoming(state, ahead),
    guides: matches.flatMap((found, pos) => (found && state.bosses[pos].alive ? viewGuide(context, found) : [])),
  };
}
