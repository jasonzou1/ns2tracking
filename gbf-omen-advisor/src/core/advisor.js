/**
 * 顾问：把战斗状态、预兆进度和求解结果整理成面板可以直接显示的内容。
 */
import { isSkillReady, projectState } from './battle-state.js';
import { describeBoost, describeCondition, describeEffect, formatValue } from './labels.js';
import { hpPercentOf, knownOmens } from './omen-book.js';
import { KINDS } from './omen-parser.js';
import { evaluateOmen } from './progress.js';
import { DEFENSES, parseSkill } from './skill-parser.js';
import { evaluatePlan, solve } from './solver.js';
import { findNumbers } from './text.js';

/**
 * @typedef {object} Context
 * @property {object|null} state   战斗状态
 * @property {import('./learner.js').Learned} learned
 * @property {Record<string, 'avoid'|'prefer'>} preferences 以技能 id 为键
 * @property {Record<string, object>} rules     玩家指定的条件含义
 * @property {Record<string, boolean>} anyModes 哪些预兆只要满足任意一条
 * @property {import('./omen-book.js').OmenBook} book
 */

const MAX_KNOWN_OMENS = 8;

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

const memberName = (state, pos) => state.members[state.formation[pos]].name;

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

function viewOmen({ state, rules }, { omen, key, mode, goals, met }) {
  return {
    key,
    boss: state.bosses.length > 1 ? state.bosses[omen.pos]?.name : '',
    name: omen.name,
    comment: omen.comment,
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

function viewPlanSteps(state, solution) {
  const { plan, average, conditions } = solution;
  const chosen = average.candidates.filter(({ key }) => plan.keys.includes(key)).sort((a, b) => stepOrder(a) - stepOrder(b));
  const steps = chosen.map((candidate) => viewStep(state, candidate, conditions));
  if (plan.caOn === state.caLocked) {
    steps.push({ type: 'toggle', name: plan.caOn ? '打开奥义' : '关闭奥义', gains: [] });
  }
  steps.push(viewAttackStep(state, evaluatePlan(average, plan)));
  return steps;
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

/** 解不掉或没把握时，还能靠什么扛过去。 */
function viewMitigation(state, omens, plannedKeys) {
  const skills = state.skills.flatMap((skill) => {
    const { defenses } = parseSkill(skill.text, skill.iconType);
    if (defenses.length === 0 || plannedKeys.includes(`skill:${skill.id}`) || !isSkillReady(state, skill)) return [];
    const actor = state.members[skill.member].name;
    return { actor, name: skill.name, labels: defenses.map((defense) => DEFENSES[defense]) };
  });
  const targeted = (pos) => omens.some(({ omen }) => omen.targets === 'all' || omen.targets.includes(pos));
  const guards = state.formation.flatMap((index, pos) => {
    const member = state.members[index];
    return member?.alive && member.canGuard && !member.guarding && targeted(pos) ? member.name : [];
  });
  return { skills, guards };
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

function viewNotes(omens, solution, isGuess) {
  const notes = [];
  const goals = omens.flatMap((omen) => omen.goals);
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
  if (solution.conditions?.some(({ condition }) => condition.kind === 'debuff' || condition.kind === 'status')) {
    notes.push('弱体可能 miss，没中时方案会马上重新计算。');
  }
  if (new Set(omens.map(({ omen }) => omen.pos)).size > 1) {
    notes.push('有多个敌人同时出现预兆，单体技能只能打到一个，注意切换目标。');
  }
  return notes;
}

/** 这些情况下要同时给出承受攻击的手段。 */
const NEEDS_MITIGATION = new Set(['guess', 'risky', 'impossible', 'uncancellable', 'unknown']);

function viewPlan(context, omens) {
  const { state } = context;
  const solution = solve(context, omens);
  const { plan, conditions } = solution;
  const isGuess = isGuesswork(solution);
  const verdict = plan && isGuess ? 'guess' : solution.verdict;
  const [headline, detail] = VERDICT_TEXT[verdict];
  return {
    verdict,
    headline: verdict === 'safe' && plan.keys.length === 0 ? '直接攻击就能解除' : headline,
    detail,
    steps: plan ? viewPlanSteps(state, solution) : [],
    forecast: conditions ? viewForecast(solution) : [],
    mitigation: NEEDS_MITIGATION.has(verdict) ? viewMitigation(state, omens, plan?.keys ?? []) : null,
    notes: viewNotes(omens, solution, isGuess),
  };
}

/* ---------- 没有预兆的回合 ---------- */

/**
 * 这个敌人以前出现过的预兆，以及为了应对它们要留哪些技能。
 * 需要留的是：届时用得上、现在用掉又来不及转好的技能。
 */
function viewKnownOmens(context) {
  const { state, book } = context;
  const known = state.bosses
    .filter(({ alive }) => alive)
    .flatMap((boss) => knownOmens(book, boss).map((item) => ({ ...item, boss })));
  return known.slice(0, MAX_KNOWN_OMENS).map(({ entry, omen, boss }) => {
    const turns = entry.isCtMax ? Math.max(1, boss.ctMax - boss.ct) : 1;
    const { plan, verdict } = solve({ ...context, state: projectState(state, turns) }, [evaluateOmen(omen, context)]);
    const keep = state.skills.filter(
      (skill) => plan?.keys.includes(`skill:${skill.id}`) && isSkillReady(state, skill) && skill.recastMax > turns,
    );
    return {
      name: entry.name,
      texts: entry.texts,
      hpPercent: entry.hpPercent,
      cancelled: entry.cancelled,
      fired: entry.fired,
      verdict,
      keep: keep.map((skill) => ({ actor: state.members[skill.member].name, name: skill.name })),
    };
  });
}

/* ---------- 技能一览 ---------- */

function viewSkills({ state, learned, preferences }) {
  return state.formation.flatMap((index) => {
    const member = state.members[index];
    if (!member) return [];
    const skills = state.skills
      .filter((skill) => skill.member === index)
      .map((skill) => ({
        id: skill.id,
        name: skill.name,
        iconType: skill.iconType,
        ready: isSkillReady(state, skill),
        recast: skill.recast,
        effects: describeEffect(parseSkill(skill.text, skill.iconType)),
        observed: learned.skills[skill.id]?.samples.length ?? 0,
        preference: preferences[skill.id] ?? null,
      }));
    return { name: member.name, skills };
  });
}

/* ---------- 对外接口 ---------- */

/** @param {Context} context */
export function buildView(context) {
  const { state } = context;
  if (!state) return { phase: 'waiting' };

  // 战斗结束后就不用再给建议了。
  const omens = state.ended ? [] : state.omens.map((omen) => evaluateOmen(omen, context));
  return {
    phase: state.ended ? 'ended' : 'battle',
    turn: state.turn,
    bosses: state.bosses
      .filter(({ alive }) => alive)
      .map((boss) => ({ name: boss.name, hpPercent: hpPercentOf(boss), ct: boss.ct, ctMax: boss.ctMax })),
    resolved: state.resolved.turn === state.turn ? state.resolved.omens : [],
    omens: omens.map((omen) => viewOmen(context, omen)),
    plan: omens.length > 0 ? viewPlan(context, omens) : null,
    known: omens.length === 0 && !state.ended ? viewKnownOmens(context) : [],
    party: viewSkills(context),
  };
}
