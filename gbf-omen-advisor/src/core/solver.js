/**
 * 求解器：在可用的技能、召唤、FC 和奥义开关里，找出能解除预兆的最省方案。
 *
 * 每个可选行动折算成一个向量，表示它对各条件的推进量。攻击阶段单独模拟，因为充能、
 * 必定三连击这类技能的价值体现在那里。然后用分支定界搜索代价最小、又满足所有条件的组合。
 *
 * 推进量有保守和平均两种估计。先按保守的求解，不行再逐级放宽，这样给出的总是把握最大的方案。
 */
import { FATAL_CHAIN_ID, isFatalChainReady, isSkillReady, readySummons } from './battle-state.js';
import { createContribution, measure, skillUseOf } from './contribution.js';
import { estimate } from './learner.js';
import { parseSkill } from './skill-parser.js';

/**
 * @typedef {'safe'|'average'} Mode safe 用偏低的估计值，average 用平均值
 * @typedef {{keys: string[], caOn: boolean}} Plan 攻击前要用的行动（Candidate.key）和奥义开关
 *
 * @typedef {object} Candidate 一个可选行动
 * @property {string} key
 * @property {'skill'|'summon'|'fatalChain'} type
 * @property {number|null} pos      使用者的前排位置
 * @property {object|null} item     对应的技能或召唤石
 * @property {object} effect        从说明解析的效果
 * @property {number} cost
 * @property {number[]} gain        对各条件的推进量
 * @property {'observed'|'text'} basis 估计的依据：实际打出过 / 只看说明
 */

/** 没有任何实战数据时对伤害的粗略猜测，只求数量级不离谱。 */
const GUESSED_DAMAGE = {
  skill: { safe: 300_000, average: 700_000 },
  ca: { safe: 800_000, average: 1_500_000 },
  attack: { safe: 50_000, average: 200_000 },
  chain: { safe: 300_000, average: 800_000 },
  summon: { safe: 300_000, average: 700_000 },
};
/** 没打过的弱体可能 miss，保守估计时打个折。 */
const DEBUFF_CHANCE = { safe: 0.75, average: 1 };
const GUESSED_SWINGS = { safe: 1, average: 1.5 };

/** 每有一个队友先放了奥义，后面的人奥义槽 +10%（所以 100/90/80/70 就能四连）。 */
const CHAIN_CHARGE = 10;
/** 搜索的步数上限。局面特别复杂时提前停下，用当时找到的最好方案。 */
const MAX_VISITED = 30_000;
const EPSILON = 1e-6;

const NO_EFFECT = parseSkill('', 0);

/* ---------- 代价：数值只用来比较高低 ---------- */

function skillCost(skill, effect, preference) {
  let cost = 1 + Math.min(skill.recastMax, 15) / 10;
  if (effect.heal) cost += 1.2;
  if (effect.defenses.length > 0) cost += 1.5;
  if (effect.cancelsOmen) cost += 2;
  if (preference === 'avoid') cost += 6;
  if (preference === 'prefer') cost = Math.max(0.2, cost - 0.8);
  return cost;
}

const summonCost = (summon) => 1.8 + Math.min(summon.recastMax ?? 10, 15) / 10;
const FATAL_CHAIN_COST = 3;
/** 切换奥义开关只算一点点代价，避免无意义地来回切。 */
export const CA_TOGGLE_COST = 0.15;

/* ---------- 推进量估计 ---------- */

function evenHits(count, totalDamage, source, plain = false) {
  return count > 0 ? [{ value: totalDamage / count, source, plain, n: count }] : [];
}

/** 用打过的其他技能推测没打过的技能大概多少伤害。 */
function typicalDamage(book, source, mode) {
  const condition = { kind: 'damage', source };
  const totals = Object.values(book)
    .map(({ samples }) => estimate(samples, condition, 'average'))
    .filter((total) => total > 0)
    .sort((a, b) => a - b);
  if (totals.length === 0) return GUESSED_DAMAGE[source][mode];
  return totals[Math.floor(totals.length / 2)] * (mode === 'safe' ? 0.6 : 1);
}

function contributionFromText(effect, source, damage, mode) {
  const chance = DEBUFF_CHANCE[mode];
  return createContribution({
    hits: evenHits(effect.hits, damage, source, effect.plain),
    debuffs: effect.debuffs * chance,
    statuses: Object.fromEntries(effect.statuses.map((id) => [id, chance])),
    dispels: effect.dispels,
    heal: effect.heal ? 1 : 0,
  });
}

/**
 * 有实战样本就用样本，没有就用说明推断的贡献。
 * 驱散例外：敌人当时没有强化的话样本就是 0，这不代表技能不能驱散，所以不低于说明写的数量。
 */
function gainOf(samples, guessed, conditions, mode) {
  return conditions.map((condition) => {
    const fromText = measure(condition, guessed);
    if (!samples?.length) return fromText;
    const observed = estimate(samples, condition, mode);
    return condition.kind === 'dispel' ? Math.max(observed, fromText) : observed;
  });
}

function buildSkill(skill, pos, { learned, preferences }, { conditions, needs, mode, typicalSkill }) {
  const effect = parseSkill(skill.text, skill.iconType);
  const samples = learned.skills[skill.id]?.samples;
  const gain = gainOf(samples, contributionFromText(effect, 'skill', typicalSkill, mode), conditions, mode);
  conditions.forEach((condition, i) => {
    if (condition.kind === 'skillUse') {
      gain[i] = skill.recastMax > 0 ? skillUseOf(skill.iconType)[condition.skillType ?? 'total'] : 0;
    }
    if (effect.cancelsOmen) gain[i] = needs[i];
  });
  return {
    key: `skill:${skill.id}`,
    type: 'skill',
    pos,
    item: skill,
    // 样本里已经包含了追加普攻打出的伤害，不再重复模拟。
    effect: samples?.length > 0 ? { ...effect, extraAttack: null } : effect,
    cost: skillCost(skill, effect, preferences[skill.id]),
    gain,
    basis: samples?.length > 0 ? 'observed' : 'text',
  };
}

function buildSummon(summon, { learned }, { conditions, mode, typicalSummon }) {
  const effect = parseSkill(summon.text, 0);
  const samples = learned.summons[summon.id]?.samples;
  const guessed = contributionFromText(effect, 'summon', typicalSummon, mode);
  guessed.summon = 1;
  return {
    key: `summon:${summon.key}`,
    type: 'summon',
    pos: null,
    item: summon,
    effect,
    cost: summonCost(summon),
    gain: gainOf(samples, guessed, conditions, mode),
    basis: samples?.length > 0 ? 'observed' : 'text',
  };
}

function buildFatalChain({ learned }, { conditions, mode }) {
  const samples = learned.skills[FATAL_CHAIN_ID]?.samples;
  const guessed = createContribution({ hits: evenHits(1, GUESSED_DAMAGE.chain[mode], 'chain'), fatalChain: 1 });
  return {
    key: 'fatalChain',
    type: 'fatalChain',
    pos: null,
    item: null,
    effect: NO_EFFECT,
    cost: FATAL_CHAIN_COST,
    gain: gainOf(samples, guessed, conditions, mode),
    basis: samples?.length > 0 ? 'observed' : 'text',
  };
}

/** 每个前排角色在攻击阶段的三种可能：普攻、必定三连击的普攻、奥义。 */
function buildMember(member, pos, { state, learned }, { conditions, mode }) {
  const attacks = learned.attacks[member.pid]?.samples ?? [];
  const swings = attacks.length > 0 ? attacks.reduce((sum, sample) => sum + sample.swings, 0) / attacks.length : GUESSED_SWINGS[mode];
  const guessedAttack = createContribution({
    hits: evenHits(swings, swings * GUESSED_DAMAGE.attack[mode], 'attack'),
    ta: mode === 'average' ? 0.2 : 0,
  });
  const attackGain = gainOf(attacks, guessedAttack, conditions, mode);

  const triples = attacks.filter((sample) => sample.ta > 0);
  const taGain =
    triples.length > 0
      ? gainOf(triples, guessedAttack, conditions, mode)
      : conditions.map((condition, i) => (condition.kind === 'ta' ? 1 : (attackGain[i] * 3) / Math.max(swings, 1)));

  const guessedCa = createContribution({ hits: evenHits(1, GUESSED_DAMAGE.ca[mode], 'ca'), caCount: 1 });
  return {
    pos,
    charge: member.charge,
    chargeMax: member.chargeMax,
    caCost: member.caCost,
    caAllowed: member.caAllowed && !member.caSealed,
    sureTa: member.sureTaTurn === state.turn,
    attackGain,
    taGain,
    caGain: gainOf(learned.cas[member.pid]?.samples, guessedCa, conditions, mode),
    observed: attacks.length > 0,
  };
}

function buildProblem(context, conditions, needs, targets, mode) {
  const { state, learned } = context;
  const basis = {
    conditions,
    needs,
    mode,
    typicalSkill: typicalDamage(learned.skills, 'skill', mode),
    typicalSummon: typicalDamage(learned.summons, 'summon', mode),
  };
  const skills = state.skills
    .filter((skill) => isSkillReady(state, skill))
    .map((skill) => buildSkill(skill, state.formation.indexOf(skill.member), context, basis));
  const summons = readySummons(state).map((summon) => buildSummon(summon, context, basis));
  const fatalChain = isFatalChainReady(state) ? [buildFatalChain(context, basis)] : [];
  const members = state.formation.flatMap((index, pos) => {
    const member = state.members[index];
    return member?.alive && !member.guarding ? buildMember(member, pos, context, basis) : [];
  });
  const guessedChain = createContribution({ hits: evenHits(1, GUESSED_DAMAGE.chain[mode], 'chain'), chainBurst: 1 });
  return {
    needs,
    targets,
    candidates: [...skills, ...summons, ...fatalChain],
    members,
    chainGain: gainOf(learned.chain.samples, guessedChain, conditions, mode),
  };
}

/* ---------- 攻击阶段 ---------- */

const addInto = (target, added) => added.forEach((value, i) => (target[i] += value));
const zeros = (length) => new Array(length).fill(0);
const reaches = (side, candidate, member) => side === 'party' || (side === 'self' && candidate.pos === member.pos);

/**
 * 模拟按下攻击之后前排依次行动的结果。
 * @param {object} problem
 * @param {Candidate[]} chosen 攻击前使用的行动
 * @param {boolean} caOn 奥义开关
 */
function simulateAttack(problem, chosen, caOn) {
  const gain = zeros(problem.needs.length);
  const moves = [];
  let chain = 0;
  for (const member of problem.members) {
    const sureTa = member.sureTa || chosen.some((candidate) => reaches(candidate.effect.ta, candidate, member));
    const attackGain = sureTa ? member.taGain : member.attackGain;
    for (const candidate of chosen) if (reaches(candidate.effect.extraAttack, candidate, member)) addInto(gain, attackGain);

    const boost = chosen.reduce(
      (sum, { effect, pos }) => sum + effect.charge.party + (pos === member.pos ? effect.charge.self : 0),
      chain * CHAIN_CHARGE,
    );
    const charged = chosen.some((candidate) => reaches(candidate.effect.instantCa, candidate, member));
    const isReady = charged || Math.min(member.chargeMax, member.charge + boost) >= member.caCost;
    if (caOn && member.caAllowed && isReady) {
      addInto(gain, member.caGain);
      chain += 1;
      moves.push({ pos: member.pos, move: 'ca' });
    } else {
      addInto(gain, attackGain);
      moves.push({ pos: member.pos, move: sureTa ? 'ta' : 'attack' });
    }
  }
  if (chain >= 2) addInto(gain, problem.chainGain);
  return { gain, moves };
}

/** 攻击阶段对每个条件的推进上限，给搜索剪枝用，宁高勿低。 */
function attackCeiling(problem, caOn) {
  const ceiling = zeros(problem.needs.length);
  for (const member of problem.members) {
    const extras = problem.candidates.filter((candidate) => reaches(candidate.effect.extraAttack, candidate, member)).length;
    const bestSwing = member.attackGain.map((value, i) => Math.max(value, member.taGain[i]));
    ceiling.forEach((_, i) => {
      ceiling[i] += Math.max(bestSwing[i], caOn && member.caAllowed ? member.caGain[i] : 0) + extras * bestSwing[i];
    });
  }
  if (caOn) addInto(ceiling, problem.chainGain);
  return ceiling;
}

/* ---------- 搜索 ---------- */

/**
 * 把每个条件的缺口（或代价下界）按「预兆 → 要求 → 达成方式」的结构合并：
 * 可以任选其一的取最小，必须全部满足的取最大。
 */
function worstOf(targets, valueOf) {
  return Math.max(
    ...targets.map(({ mode, goals }) => {
      const perGoal = goals.map((indexes) => Math.min(...indexes.map(valueOf)));
      return mode === 'any' ? Math.min(...perGoal) : Math.max(...perGoal);
    }),
  );
}

export function isSatisfied({ needs, targets }, gain) {
  return worstOf(targets, (i) => needs[i] - gain[i]) <= EPSILON;
}

const isBooster = ({ effect }) =>
  effect.charge.self + effect.charge.party > 0 || Boolean(effect.instantCa ?? effect.ta ?? effect.extraAttack);

/** 单位代价推进得越多排得越前，搜索能更早找到好方案。 */
function byEfficiency(needs) {
  const efficiency = (candidate) => {
    const coverage = candidate.gain.reduce((sum, value, i) => sum + Math.min(value / needs[i], 1), 0);
    return (coverage + (isBooster(candidate) ? 0.1 : 0)) / candidate.cost;
  };
  return (a, b) => efficiency(b) - efficiency(a);
}

/**
 * 分支定界。`rest[k]` 是从第 k 个候选往后，每个条件最多还能推进多少、每单位最便宜要花多少，
 * 由此得到剩余代价的下界：比已知最优还贵、或者根本够不着的分支直接剪掉。
 */
function searchCheapest(problem, caOn) {
  const { needs, targets } = problem;
  const ceiling = attackCeiling(problem, caOn);
  const attackMatters = ceiling.some((value) => value > 0);
  const order = problem.candidates
    .filter((candidate) => (attackMatters && isBooster(candidate)) || candidate.gain.some((value) => value > 0))
    .sort(byEfficiency(needs));

  const rest = [{ total: zeros(needs.length), unitCost: needs.map(() => Infinity) }];
  for (const { gain, cost } of order.toReversed()) {
    const next = rest[0];
    rest.unshift({
      total: next.total.map((value, i) => value + gain[i]),
      unitCost: next.unitCost.map((value, i) => (gain[i] > 0 ? Math.min(value, cost / gain[i]) : value)),
    });
  }

  let best = null;
  let visited = 0;
  const visit = (index, chosen, direct, cost) => {
    visited += 1;
    if (visited > MAX_VISITED || (best && cost >= best.cost - EPSILON)) return;

    const attack = simulateAttack(problem, chosen, caOn);
    if (isSatisfied(problem, direct.map((value, i) => value + attack.gain[i]))) {
      best = { chosen, cost };
      return;
    }
    if (index === order.length) return;

    const lowerBound = worstOf(targets, (i) => {
      const missing = needs[i] - direct[i] - ceiling[i];
      if (missing <= EPSILON) return 0;
      return missing > rest[index].total[i] + EPSILON ? Infinity : missing * rest[index].unitCost[i];
    });
    if (lowerBound === Infinity || (best && cost + lowerBound >= best.cost - EPSILON)) return;

    const candidate = order[index];
    // 一回合只能召唤一次。
    if (candidate.type !== 'summon' || !chosen.some(({ type }) => type === 'summon')) {
      visit(index + 1, [...chosen, candidate], direct.map((value, i) => value + candidate.gain[i]), cost + candidate.cost);
    }
    visit(index + 1, chosen, direct, cost);
  };
  visit(0, [], zeros(needs.length), 0);
  return best;
}

/** 分别按奥义开、关求解，取总代价低的。 */
export function solveProblem(problem, caOnNow) {
  const plans = [caOnNow, !caOnNow].flatMap((caOn) => {
    const found = searchCheapest(problem, caOn);
    if (!found) return [];
    return { keys: found.chosen.map(({ key }) => key), caOn, cost: found.cost + (caOn === caOnNow ? 0 : CA_TOGGLE_COST) };
  });
  return plans.sort((a, b) => a.cost - b.cost)[0] ?? null;
}

/** 介于保守和平均之间的估计，optimism 为 0 时就是保守估计。 */
function blend(safe, average, optimism) {
  const mix = (low, high) => low.map((value, i) => value + (high[i] - value) * optimism);
  return {
    ...safe,
    candidates: safe.candidates.map((candidate, k) => ({ ...candidate, gain: mix(candidate.gain, average.candidates[k].gain) })),
    members: safe.members.map((member, k) => ({
      ...member,
      attackGain: mix(member.attackGain, average.members[k].attackGain),
      taGain: mix(member.taGain, average.members[k].taGain),
      caGain: mix(member.caGain, average.members[k].caGain),
    })),
    chainGain: mix(safe.chainGain, average.chainGain),
  };
}

/**
 * 按方案行动后，各条件一共能推进多少。
 * @param {object} problem
 * @param {Plan} plan
 */
export function evaluatePlan(problem, { keys, caOn }) {
  const chosen = problem.candidates.filter(({ key }) => keys.includes(key));
  const direct = zeros(problem.needs.length);
  for (const { gain } of chosen) addInto(direct, gain);
  const attack = simulateAttack(problem, chosen, caOn);
  return {
    total: direct.map((value, i) => value + attack.gain[i]),
    moves: attack.moves,
    doneBeforeAttack: isSatisfied(problem, direct),
  };
}

/** 全部手段用上最多能推进到多少，用来说明为什么解不掉。 */
function bestReach(problem) {
  const summons = problem.candidates.filter(({ type }) => type === 'summon');
  const others = problem.candidates.filter(({ type }) => type !== 'summon');
  return problem.needs.map((_, i) => {
    const direct = others.reduce((sum, { gain }) => sum + gain[i], 0) + Math.max(0, ...summons.map(({ gain }) => gain[i]));
    const attack = Math.max(...[true, false].map((caOn) => simulateAttack(problem, others, caOn).gain[i]));
    return direct + attack;
  });
}

/* ---------- 对外接口 ---------- */

/**
 * @typedef {object} Solution
 * @property {'uncancellable'|'met'|'unknown'|'safe'|'likely'|'risky'|'impossible'} verdict
 * @property {import('./progress.js').Alternative[]} [conditions] 参与求解的条件，下面各数组与它一一对应
 * @property {object} [safe]    保守估计下的问题
 * @property {object} [average] 平均估计下的问题
 * @property {Plan} [plan]      safe / likely / risky 才有
 * @property {number[]} [reach] impossible 才有：全部手段用上能推进多少
 */

/**
 * @param {{state: object, learned: object, preferences: Record<string, 'avoid'|'prefer'>}} context
 * @param {ReturnType<import('./progress.js').evaluateOmen>[]} omens
 * @returns {Solution}
 */
export function solve(context, omens) {
  const cancellable = omens.filter(({ goals }) => goals.length > 0);
  if (cancellable.length === 0) return { verdict: 'uncancellable' };
  const pending = cancellable.filter(({ met }) => !met);
  if (pending.length === 0) return { verdict: 'met' };

  const conditions = [];
  const targets = pending.flatMap(({ mode, goals }) => {
    const open = goals
      .filter((goal) => goal.known && !goal.met)
      .map((goal) =>
        goal.alternatives
          .filter(({ condition }) => condition.kind !== 'unknown')
          .map((alternative) => conditions.push(alternative) - 1),
      );
    return open.length > 0 ? { mode, goals: open } : [];
  });
  if (targets.length === 0) return { verdict: 'unknown' };

  const kinds = conditions.map(({ condition }) => condition);
  const needs = conditions.map(({ remaining }) => remaining);
  const safe = buildProblem(context, kinds, needs, targets, 'safe');
  const average = buildProblem(context, kinds, needs, targets, 'average');
  const solveWith = (optimism) => solveProblem(blend(safe, average, optimism), !context.state.caLocked);

  // 平均水平都不够的话，更保守的估计就不用试了。
  const riskyPlan = solveWith(1);
  if (!riskyPlan) return { verdict: 'impossible', conditions, safe, average, reach: bestReach(average) };
  const safePlan = solveWith(0);
  if (safePlan) return { verdict: 'safe', conditions, safe, average, plan: safePlan };
  const likelyPlan = solveWith(0.5);
  if (likelyPlan) return { verdict: 'likely', conditions, safe, average, plan: likelyPlan };
  return { verdict: 'risky', conditions, safe, average, plan: riskyPlan };
}
