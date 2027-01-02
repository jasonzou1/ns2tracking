/**
 * 顾问：把战斗状态、预兆进度、取舍和求解结果整理成面板可以直接显示的内容。
 */
import { effectOf, isSkillReady, skillKey } from './battle-state.js';
import { describeWait, viewDanger, viewGuide, viewLevel, viewThreat, viewUpcoming } from './briefing.js';
import { adviseBuffs, warnOfBlindness } from './buff-advice.js';
import { forecastDamage } from './damage/forecast.js';
import { accessTo, foeGuardsOf, viewFoeGuards } from './foe-guard.js';
import { findBoss } from './guide.js';
import { forecastNormalTurn } from './incoming.js';
import { describeBoost, describeCondition, describeEffect, describeHurt, describeMove, formatDamage, formatValue } from './labels.js';
import { estimate } from './learner.js';
import { hpPercentOf, knownOmens } from './omen-book.js';
import { KINDS } from './omen-parser.js';
import { justAttack, viewAttack, viewOutlook } from './outlook.js';
import { coverIn, effectsIn } from './omen-comment.js';
import { bossPicture, personOf, skillPicture, summonPicture } from './pictures.js';
import { evaluateOmen } from './progress.js';
import { DEFENSES } from './skill-parser.js';
import { evaluatePlan } from './solver.js';
import { assess, decide, planAhead } from './strategy.js';
import { findNumbers, nameKey } from './text.js';
import { translateComment } from './translate.js';
import { omenLines, upcomingOmens } from './upcoming.js';

/**
 * @typedef {object} Context
 * @property {object|null} state   战斗状态
 * @property {import('./learner.js').Learned} learned
 * @property {Record<string, 'avoid'|'prefer'>} preferences 以技能 id 为键
 * @property {Record<string, object>} rules     玩家指定的条件含义
 * @property {Record<string, boolean>} anyModes 哪些预兆只要满足任意一条
 * @property {Record<string, keyof import('./levels.js').LEVELS>} priorities 玩家改过的重要程度
 * @property {import('./omen-book.js').OmenBook} book
 * @property {import('./status-names.js').StatusNames} [statusNames] 见过的状态叫什么、有什么用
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

/** 前排位置 → 角色。 */
const memberAt = (state, pos) => state.members[state.formation[pos]];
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

/** 点了名的几个人；打全体时是 null。 */
const viewTargets = (state, targets) => (targets === 'all' ? null : targets.map((pos) => memberAt(state, pos)).filter(Boolean).map(personOf));

function viewOmen({ state, rules }, assessment) {
  const { omen, key, zh, guide, mode, goals, met, hurt, threat } = assessment;
  // 说明里还写着技能名和解除条件，那些另外显示了。
  const comment = effectsIn(omen.comment);
  return {
    key,
    boss: state.bosses.length > 1 ? state.bosses[omen.pos]?.name : '',
    name: nameOf(assessment),
    original: zh ? omen.name : '',
    comment,
    translation: guide ? null : translateComment(comment),
    effect: guide?.effect ?? '',
    why: guide?.why ?? '',
    level: goals.length > 0 ? viewLevel(assessment) : null,
    hurt: hurt.map(describeHurt),
    threat: viewThreat(threat, state),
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

/** 这个行动用 `times` 次，对各条件大约推进多少；对攻击阶段的帮助也写上。 */
function explainGain(candidate, conditions, times) {
  const gains = conditions.flatMap(({ condition }, i) => {
    const gain = candidate.gain[i] * times;
    return gain > 0 ? `${describeCondition(condition)} +${formatValue(condition, gain)}` : [];
  });
  return [...new Set([...gains, ...describeBoost(candidate.effect)])];
}

function viewStep(state, candidate, conditions, times) {
  const step = {
    type: candidate.type,
    iconType: candidate.item?.iconType ?? null,
    times,
    gains: explainGain(candidate, conditions, times),
    guessed: candidate.basis === 'text',
  };
  switch (candidate.type) {
    case 'skill': {
      const { name, picture: face } = personOf(memberAt(state, candidate.pos));
      return { ...step, actor: name, face, name: candidate.item.name, slot: candidate.item.slot, picture: skillPicture(candidate.item.icon) };
    }
    case 'summon':
      return { ...step, actor: candidate.item.key === 'supporter' ? '支援召唤' : `召唤 ${candidate.item.key}`, name: candidate.item.name, picture: summonPicture(candidate.item) };
    default:
      return { ...step, actor: '全队', name: 'フェイタルチェイン' };
  }
}

/** 放奥义的写在前面，动作一样的人合在一起。 */
function viewAttackStep(state, { moves, doneBeforeAttack }) {
  if (doneBeforeAttack) return { type: 'attack', name: '条件已满足，照常攻击', gains: [] };
  const groups = new Map();
  for (const move of moves.toSorted((a, b) => b.cas - a.cas || Number(b.isTriple) - Number(a.isTriple) || b.attacks - a.attacks)) {
    const label = describeMove(move);
    groups.set(label, [...(groups.get(label) ?? []), personOf(memberAt(state, move.pos))]);
  }
  return { type: 'attack', name: '攻击', gains: [], moves: [...groups].map(([label, people]) => ({ label, people })) };
}

/** 奥义开关和现在不一样时才需要一步。 */
function viewToggle(state, caOn) {
  return caOn === state.caLocked ? [{ type: 'toggle', name: caOn ? '打开奥义' : '关闭奥义', gains: [] }] : [];
}

function viewPlanSteps(state, solution) {
  const { plan, average, conditions } = solution;
  const chosen = average.candidates.filter(({ key }) => plan.keys.includes(key)).sort((a, b) => stepOrder(a) - stepOrder(b));
  return [
    ...chosen.map((candidate) => viewStep(state, candidate, conditions, plan.keys.filter((key) => key === candidate.key).length)),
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
function viewMitigation({ state, statusNames }, omens, plannedKeys) {
  const skills = state.skills.flatMap((skill) => {
    const { defenses } = effectOf(state, skill, statusNames);
    if (defenses.length === 0 || plannedKeys.includes(skillKey(skill)) || !isSkillReady(state, skill)) return [];
    const { name: actor, picture: face } = personOf(state.members[skill.member]);
    return { actor, face, name: skill.name, picture: skillPicture(skill.icon), labels: defenses.map((defense) => DEFENSES[defense]) };
  });
  return { skills, guards: membersToGuard(state, omens).map(personOf) };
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

/** 敌人带着无敌、回避时，打上去不一定算数。 */
const UNLANDED_NOTES = {
  shut: '敌人现在打不进去，靠命中、伤害推进的条件打了多半不算，先去掉它的无敌或回避。',
  doubtful: '敌人身上有无敌或回避，靠命中、伤害推进的条件可能打了不算，先试一下。',
};

function viewNotes(omens, { action, solution, targets, rivals, hold }, isGuess, access) {
  const notes = [];
  if (action !== 'endure' && UNLANDED_NOTES[access] && solution.conditions?.some(({ condition }) => condition.kind === 'hits' || condition.kind === 'damage')) {
    notes.push(UNLANDED_NOTES[access]);
  }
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
  expensive: ({ solution }) => ['这次扛过去更划算', `要解得用掉 ${new Set(solution.plan.keys).size} 个技能或召唤，为它不值得。`],
  reserved: ({ rivals }) => ['先扛这次，技能留给后面', `要解就得用掉${rivalKeeps(rivals)}，留给${describeRivals(rivals)}更值。`],
};

/** 这些情况下要同时给出承受攻击的手段。 */
const NEEDS_MITIGATION = new Set(['guess', 'risky', 'impossible', 'uncancellable', 'unknown', 'endure']);

function viewEndure(state, decision, omens) {
  const { reason, solution, hold } = decision;
  const [headline, detail] = ENDURE_TEXT[reason](decision);
  const guards = membersToGuard(state, omens).map(personOf);
  const isEveryone = guards.length === state.formation.filter((index) => state.members[index]?.alive).length;
  return {
    verdict: 'endure',
    headline,
    detail,
    steps: [
      ...(guards.length > 0 ? [{ type: 'guard', name: '防御', gains: [], moves: [{ label: '', people: guards }] }] : []),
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

function viewPlan(context, omens, decision, access) {
  const { state } = context;
  const isGuess = isGuesswork(decision.solution);
  const plan = decision.action === 'endure' ? viewEndure(state, decision, omens) : viewSolve(state, decision, isGuess);
  const plannedKeys = decision.action === 'endure' ? [] : (decision.solution.plan?.keys ?? []);
  const mitigation = NEEDS_MITIGATION.has(plan.verdict) ? viewMitigation(context, omens, plannedKeys) : null;
  return {
    ...plan,
    // 扛的时候，防御已经写在步骤里了。
    mitigation: mitigation && plan.verdict === 'endure' ? { ...mitigation, guards: [] } : mitigation,
    notes: viewNotes(omens, decision, isGuess, access),
  };
}

/** 解不掉的预兆这回合会发动，敌人放的是特殊技，不会普攻。 */
const willFire = ({ action, solution }) => action === 'endure' || solution.verdict === 'impossible' || solution.verdict === 'uncancellable';

/** 照方案打完会怎样。方案就是直接攻击时不用另外算，「现在按攻击」里已经有了。 */
function viewPlanOutlook(context, omens, { action, solution, hold }, ahead) {
  const { state } = context;
  const isEnduring = action === 'endure';
  const plan = isEnduring ? justAttack(state, hold ? false : undefined) : solution.plan;
  const guards = isEnduring ? membersToGuard(state, omens) : [];
  if (!plan || (plan.keys.length === 0 && plan.caOn !== state.caLocked && guards.length === 0)) return null;
  const members = state.members.map((member) => (guards.includes(member) ? { ...member, guarding: true } : member));
  const later = { ...context, state: { ...state, members } };
  return viewOutlook(later, forecastDamage(later, plan), ahead);
}

/* ---------- 技能一览 ---------- */

const DAMAGE = { kind: 'damage', source: 'any' };

function viewSkills({ state, learned, preferences, statusNames }) {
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
          picture: skillPicture(skill.icon),
          ready: isSkillReady(state, skill),
          recast: skill.recast,
          effects: describeEffect(effectOf(state, skill, statusNames)),
          observed: samples.length,
          damage: damage > 0 ? formatValue(DAMAGE, damage) : '',
          preference: preferences[skill.id] ?? null,
        };
      });
    return { ...personOf(member), skills };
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

/** 降到这些 HP 会出预兆，从近到远。 */
const hpLinesOf = (ahead, pos) =>
  [...new Set(ahead.flatMap(({ pos: at, trigger }) => (at === pos && trigger.type === 'hp' ? trigger.percents : [])))].sort((a, b) => b - a);

/** 离最近的那条线还要打多少。这回合已经打过去的，下回合就会出。 */
function viewNextLine({ hp, hpMax }, [percent]) {
  if (percent === undefined) return null;
  const left = hp - (hpMax * percent) / 100;
  return { percent, left: left > 0 ? formatDamage(left) : null };
}

/** 现在能用的、会驱散的技能。 */
const dispellersIn = ({ state, statusNames }) => state.skills.filter((skill) => isSkillReady(state, skill) && effectOf(state, skill, statusNames).dispels > 0).map(({ name }) => `「${name}」`);

const guideOmenOf = (matches, name) => matches.flatMap((found) => found?.guide.omens ?? []).find(({ keys }) => keys.includes(nameKey(name)));

/**
 * 敌人的技能里会让它自己打不进去的：预兆正显示着的，和这回合刚发动完的（有的会连着好几回合）。
 * @returns {(import('./foe-guard.js').CoverSkill & {pos: number})[]} pos 是哪个敌人的
 */
function coversIn({ state }, omens, matches) {
  const shown = omens.map(({ omen, zh, guide, goals }) => ({ pos: omen.pos, name: zh || omen.name, cover: guide?.cover ?? coverIn(omen.comment), isFired: false, isCancellable: goals.length > 0 }));
  const done = state.resolved.turn === state.turn ? state.resolved.omens.filter(({ result }) => result === 'fired') : [];
  const fired = done.map(({ name, pos }) => ({ pos, name: guideOmenOf(matches, name)?.zh ?? name, cover: guideOmenOf(matches, name)?.cover, isFired: true, isCancellable: false }));
  return [...shown, ...fired].filter(({ cover }) => cover);
}

const coversOf = (covers, boss) => covers.filter(({ pos }) => pos === boss.pos);

/** @param {ReturnType<typeof planAhead>} ahead @param {ReturnType<typeof coversIn>} covers */
function viewBosses(context, matches, ahead, covers) {
  const { state: { bosses, questId, turn }, statusNames } = context;
  const dispellers = dispellersIn(context);
  return bosses.filter(({ alive }) => alive).map((boss) => {
    const found = matches[boss.pos];
    const hpLines = hpLinesOf(ahead, boss.pos);
    return {
      name: found?.guide.zh ?? boss.name,
      original: found ? boss.name : '',
      picture: bossPicture({ images: boss.images, questId }),
      hp: boss.hp,
      hpMax: boss.hpMax,
      hpPercent: hpPercentOf(boss, 1),
      hpLines,
      nextLine: viewNextLine(boss, hpLines),
      ct: boss.ct,
      ctMax: boss.ctMax,
      guards: viewFoeGuards(boss, foeGuardsOf(boss, statusNames, turn), dispellers, coversOf(covers, boss)),
    };
  });
}

/* ---------- 增益技能 ---------- */

/** 增益技能该不该按，要看这回合有没有要挡的、敌人打不打得进去、哪些技能另有用处。 */
function viewBuffs(context, { attack, plan, danger, planned, ahead, access }) {
  const kept = ahead.flatMap(({ omens }) => omens).flatMap((omen) => omen.keep.map(({ key }) => [key, omen.guide?.zh ?? omen.entry.name]));
  return adviseBuffs(context, {
    moveOf: (pos) => attack?.members.find((member) => member.pos === pos),
    needsGuard: danger !== null || NEEDS_MITIGATION.has(plan?.verdict),
    access,
    planned,
    // 同一个技能要留给好几个预兆时，说最近的那个。
    kept: new Map(kept.reverse()),
  });
}

/** 结束的预兆只记了名字，换成译名。 */
function viewResolved({ resolved, turn }, matches) {
  if (resolved.turn !== turn) return [];
  return resolved.omens.map(({ name, result }) => ({ name: guideOmenOf(matches, name)?.zh ?? name, result }));
}

/** @param {Context} context */
export function buildView(context) {
  const { state } = context;
  if (!state) return { phase: 'waiting' };

  const matches = matchBosses(context);
  const view = {
    phase: state.ended ? 'ended' : 'battle',
    turn: state.turn,
    bosses: viewBosses(context, matches, [], []),
    /** 按哪些 HP 分阶段。有好几个敌人时各有各的线，合在一起没有意义。 */
    lines: state.bosses.length === 1 ? omenLines(context, state.bosses[0], matches[0]) : [],
    resolved: viewResolved(state, matches),
    omens: [],
    plan: null,
    danger: null,
    outlook: null,
    attack: null,
    upcoming: [],
    guides: [],
    buffs: [],
    blindness: '',
    party: viewSkills(context),
  };
  // 战斗结束后就不用再给建议了。
  if (state.ended) return view;

  const attack = forecastDamage(context, justAttack(state));
  const target = state.bosses.find(({ alive, hpMax }) => alive && hpMax > 0);
  const ownLoss = attack && target ? (attack.average / target.hpMax) * 100 : null;
  const ahead = planAhead(context, upcomingOmens(context, matches, ownLoss));
  const omens = state.omens.map((omen) => assess(context, matches[omen.pos], evaluateOmen(omen, context)));
  const decision = omens.length > 0 ? decide(context, omens, ahead) : null;
  const covers = coversIn(context, omens, matches);
  const front = state.bosses.find(({ alive }) => alive);
  const access = front ? accessTo(front, foeGuardsOf(front, context.statusNames, state.turn), coversOf(covers, front)) : 'open';
  const plan = decision && viewPlan(context, omens, decision, access);
  const planned = new Set(decision?.action === 'endure' ? [] : decision?.solution.plan?.keys);
  const danger = decision && willFire(decision) ? null : viewDanger(forecastNormalTurn(state, context.statusNames ?? {}));
  return {
    ...view,
    bosses: viewBosses(context, matches, ahead, covers),
    omens: omens.map((omen) => viewOmen(context, omen)),
    plan,
    danger,
    outlook: decision && viewPlanOutlook(context, omens, decision, ahead),
    attack: viewAttack(context, attack, ahead, access),
    buffs: viewBuffs(context, { attack, plan, danger, planned, ahead, access }),
    blindness: warnOfBlindness(context),
    upcoming: viewUpcoming(state, ahead, planned),
    guides: matches.flatMap((found, pos) => (found && state.bosses[pos].alive ? viewGuide(context, found) : [])),
  };
}
