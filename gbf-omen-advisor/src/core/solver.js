/**
 * 求解器：在可用的技能、召唤、FC 和奥义开关里，找出能解除预兆的最省方案。
 *
 * 每个可选行动折算成一个向量，表示它对各条件的推进量。攻击阶段单独模拟，因为充能、
 * 必定三连击这类技能的价值体现在那里。然后用分支定界搜索代价最小、又满足所有条件的组合。
 *
 * 推进量有保守和平均两种估计。先按保守的求解，不行再逐级放宽，这样给出的总是把握最大的方案。
 */
import {
  effectOf,
  FATAL_CHAIN_GAUGE,
  FATAL_CHAIN_ID,
  FATAL_CHAIN_KEY,
  isFatalChainReady,
  isSkillReady,
  readySummons,
  skillKey,
  summonKey,
  usesLeft,
} from './battle-state.js';
import { castsOf, CHAIN_CHARGE } from './charge.js';
import { createContribution, measure, skillUseOf } from './contribution.js';
import { MAX_CHAIN } from './damage/formula.js';
import { average as averageOf, estimate, recall, recallChain, situationOf } from './learner.js';
import { parseSkill, reaches } from './skill-parser.js';
import { traitsOf } from './traits.js';

/**
 * @typedef {'safe'|'average'} Mode safe 用偏低的估计值，average 用平均值
 * @typedef {{keys: string[], caOn: boolean}} Plan 攻击前要用的行动（Candidate.key，用几次就写几遍）和奥义开关
 *
 * @typedef {object} Candidate 一个可选行动
 * @property {string} key
 * @property {'skill'|'summon'|'fatalChain'} type
 * @property {number|null} pos      使用者的前排位置
 * @property {object|null} item     对应的技能或召唤石
 * @property {object} effect        从说明解析的效果
 * @property {number} cost
 * @property {number[]} gain        用一次对各条件的推进量
 * @property {number} uses          这回合最多用几次
 * @property {number} [needsGauge]  FC 槽还差多少才能用，要先用别的技能补上
 * @property {'observed'|'text'} basis 估计的依据：实际打出过 / 只看说明
 */

/** 没有任何实战数据时对伤害的粗略猜测，只求数量级不离谱。 */
export const GUESSED_DAMAGE = {
  skill: { safe: 300_000, average: 700_000 },
  ca: { safe: 800_000, average: 1_500_000 },
  attack: { safe: 50_000, average: 200_000 },
  chain: { safe: 300_000, average: 800_000 },
  summon: { safe: 300_000, average: 700_000 },
};
/** 没打过的弱体可能 miss，保守估计时打个折。 */
const DEBUFF_CHANCE = { safe: 0.75, average: 1 };
export const GUESSED_SWINGS = { safe: 1, average: 1.5 };

/** 搜索的步数上限。局面特别复杂时提前停下，用当时找到的最好方案。 */
const MAX_VISITED = 30_000;
/** 粗算时一次要算很多个预兆，搜索得浅一些。 */
const MAX_VISITED_ROUGHLY = 1_500;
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
/** 同一个技能接着再用一次：CD 不会更长，只是多花点层数。 */
export const REPEAT_COST = 0.4;
/** 用 `uses` 次一共多少代价。 */
const costOf = (cost, uses) => cost + (uses - 1) * REPEAT_COST;
/** 切换奥义开关只算一点点代价，避免无意义地来回切。 */
export const CA_TOGGLE_COST = 0.15;
/** 之后的预兆也用得上的行动，有别的选择就先不用。 */
export const SAVING_COST = 3;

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
 * 有实战样本就用样本，没有就用说明推断的贡献。有两种例外：
 * - 驱散：敌人当时没有强化的话样本就是 0，这不代表技能不能驱散，所以不低于说明写的数量。
 * - 几种属性的伤害：大家的主属性都一样，不能直接相加，所以只算主属性以外的部分。
 */
function gainOf(samples, guessed, conditions, mode) {
  return conditions.map((condition) => {
    const fromText = measure(condition, guessed);
    const value = samples?.length ? estimate(samples, condition, mode) : fromText;
    if (condition.kind === 'dispel') return Math.max(value, fromText);
    return condition.kind === 'elements' ? Math.max(0, value - 1) : value;
  });
}

const isAttackHit = ({ source }) => source === 'attack';
/**
 * 有的技能满足条件时会追加普攻，打出来的结果也就有两种，只看和现在一样的那种。
 * 现在不会追加的，从记录里去掉普攻的部分；现在会追加却没有记录的，攻击阶段另外模拟。
 * @returns {{samples: object[], isIncluded: boolean}} isIncluded 是追加的普攻已经算在里面
 */
function samplesFor({ extraAttack, lacksAttack }, samples) {
  if (lacksAttack) return { samples: samples.map((sample) => ({ ...sample, hits: sample.hits.filter((hit) => !isAttackHit(hit)) })), isIncluded: false };
  const attacking = extraAttack ? samples.filter(({ hits }) => hits.some(isAttackHit)) : [];
  return attacking.length > 0 ? { samples: attacking, isIncluded: true } : { samples, isIncluded: false };
}

function buildSkill(skill, pos, { state, learned, preferences, statusNames }, { conditions, needs, mode, typicalSkill }) {
  const effect = effectOf(state, skill, statusNames);
  const { samples, isIncluded } = samplesFor(effect, learned.skills[skill.id]?.samples ?? []);
  const gain = gainOf(samples, contributionFromText(effect, 'skill', typicalSkill, mode), conditions, mode);
  conditions.forEach((condition, i) => {
    if (condition.kind === 'skillUse') {
      gain[i] = skill.recastMax > 0 ? skillUseOf(skill.iconType)[condition.skillType ?? 'total'] : 0;
    }
    if (effect.cancelsOmen) gain[i] = needs[i];
  });
  return {
    key: skillKey(skill),
    type: 'skill',
    pos,
    item: skill,
    effect: isIncluded ? { ...effect, extraAttack: null } : effect,
    cost: skillCost(skill, effect, preferences[skill.id]),
    gain,
    uses: usesLeft(state, skill, effect),
    basis: samples.length > 0 ? 'observed' : 'text',
  };
}

function buildSummon(summon, { learned }, { conditions, mode, typicalSummon }) {
  const effect = parseSkill(summon.text, 0);
  const samples = learned.summons[summon.id]?.samples;
  const guessed = contributionFromText(effect, 'summon', typicalSummon, mode);
  guessed.summon = 1;
  return {
    key: summonKey(summon),
    type: 'summon',
    pos: null,
    item: summon,
    effect,
    cost: summonCost(summon),
    gain: gainOf(samples, guessed, conditions, mode),
    uses: 1,
    basis: samples?.length > 0 ? 'observed' : 'text',
  };
}

function buildFatalChain({ state, learned }, { conditions, needs, mode }) {
  const samples = learned.skills[FATAL_CHAIN_ID]?.samples;
  const guessed = createContribution({ hits: evenHits(1, GUESSED_DAMAGE.chain[mode], 'chain'), fatalChain: 1 });
  const gain = gainOf(samples, guessed, conditions, mode);
  conditions.forEach((condition, i) => {
    // 有的战斗里 FC 能打出全部属性，没试过之前只能算「有可能」。
    if (condition.kind === 'elements' && !samples?.length && mode === 'average') gain[i] = needs[i];
  });
  return {
    key: FATAL_CHAIN_KEY,
    type: 'fatalChain',
    pos: null,
    item: null,
    effect: NO_EFFECT,
    cost: FATAL_CHAIN_COST,
    gain,
    uses: 1,
    needsGauge: Math.max(0, FATAL_CHAIN_GAUGE - state.chainGauge),
    basis: samples?.length > 0 ? 'observed' : 'text',
  };
}

/** 每个前排角色在攻击阶段的三种可能：普攻、必定三连击的普攻、奥义。 */
function buildMember({ member, pos, traits }, { state, learned }, { conditions, needs, mode }, isFirst) {
  const now = situationOf(state, member);
  const attacks = recall(learned.attacks, member.pid, now);
  const swings = attacks.length > 0 ? averageOf(attacks, (sample) => sample.swings) : GUESSED_SWINGS[mode];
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
  const caGain = gainOf(recall(learned.cas, member.pid, now), guessedCa, conditions, mode);
  conditions.forEach((condition, i) => {
    // 普攻一轮、奥义一次都固定算一次攻击行动；主属性的伤害由第一个出手的人补上。
    const isFixed = condition.kind === 'attackAction';
    const isOwnElement = condition.kind === 'elements' && isFirst && needs[i] >= condition.need;
    for (const gain of [attackGain, taGain, caGain]) {
      if (isFixed) gain[i] = 1;
      if (isOwnElement) gain[i] += 1;
    }
  });
  return {
    ...traits,
    pos,
    isLeader: member.index === 0,
    charge: member.charge,
    chargeMax: member.chargeMax,
    caCost: member.caCost,
    caAllowed: member.caAllowed && !member.caSealed,
    sureTa: member.sureTaTurn === state.turn,
    attackCount: member.attackCount,
    attackGain,
    taGain,
    caGain,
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
  // 槽不够，但有技能能补满，也可以考虑。`chainGauge` 是 null 说明这场战斗没有 FC。
  const gaugeGain = skills.reduce((sum, { effect, uses }) => sum + effect.chainGauge * uses, 0);
  const canChain = isFatalChainReady(state) || (state.chainGauge !== null && state.chainGauge + gaugeGain >= FATAL_CHAIN_GAUGE);
  const fatalChain = canChain ? [buildFatalChain(context, basis)] : [];
  const attackers = state.formation.flatMap((index, pos) => {
    const member = state.members[index];
    const traits = member && traitsOf(member, context);
    return member?.alive && !member.guarding && traits.canAct ? { member, pos, traits } : [];
  });
  const members = attackers.map((attacker, i) => buildMember(attacker, context, basis, i === 0));
  const guessedChain = createContribution({ hits: evenHits(1, GUESSED_DAMAGE.chain[mode], 'chain'), chainBurst: 1 });
  return {
    needs,
    targets,
    candidates: [...skills, ...summons, ...fatalChain]
      .filter(({ key }) => !context.reserved?.has(key))
      .map((candidate) => (context.saving?.has(candidate.key) ? { ...candidate, cost: candidate.cost + SAVING_COST } : candidate)),
    members,
    /** 下标是一共几次奥义；4 次以上都一样。 */
    chainGains: Array.from({ length: MAX_CHAIN + 1 }, (_, count) => (count < 2 ? null : gainOf(recallChain(learned.chain, count), guessedChain, conditions, mode))),
  };
}

/* ---------- 攻击阶段 ---------- */

const addInto = (target, added) => added.forEach((value, i) => (target[i] += value));
const zeros = (length) => new Array(length).fill(0);
const isFor = (reach, candidate, member) => reaches(reach, { isUser: candidate.pos === member.pos, isLeader: member.isLeader });
/** 这回合出手几次。几个「再攻击」不会叠加，取次数最多的。 */
const attackCountOf = (member, chosen) =>
  chosen.reduce((most, candidate) => {
    const { multiAttack } = candidate.effect;
    return multiAttack && isFor(multiAttack.reach, candidate, member) ? Math.max(most, multiAttack.count) : most;
  }, member.attackCount);

/** 这回合有几次奥义会白送一次。 */
const repeatsOf = (member, chosen) => Math.max(member.repeats, Number(chosen.some((candidate) => isFor(candidate.effect.caRepeat, candidate, member))));

/**
 * 模拟按下攻击之后前排依次行动的结果。
 * @param {object} problem
 * @param {Candidate[]} chosen 攻击前使用的行动
 * @param {boolean} caOn 奥义开关
 * @returns {{gain: number[], moves: (import('./damage/simulate.js').Move & {pos: number})[]}}
 */
function simulateAttack(problem, chosen, caOn) {
  const gain = zeros(problem.needs.length);
  const moves = [];
  let chain = 0;
  for (const member of problem.members) {
    const sureTa = member.sureTa || chosen.some((candidate) => isFor(candidate.effect.ta, candidate, member));
    const attackGain = sureTa ? member.taGain : member.attackGain;
    if (member.canAttack) for (const candidate of chosen) if (isFor(candidate.effect.extraAttack, candidate, member)) addInto(gain, attackGain);

    const boost = chosen.reduce(
      (sum, { effect, pos }) => sum + effect.charge.party + (pos === member.pos ? effect.charge.self : 0),
      chain * CHAIN_CHARGE,
    );
    let isCharged = chosen.some((candidate) => isFor(candidate.effect.instantCa, candidate, member));
    let charge = Math.min(member.chargeMax, member.charge + boost * member.chargeRate);
    let repeats = repeatsOf(member, chosen);
    const move = { pos: member.pos, cas: 0, attacks: 0, isTriple: sureTa };
    const count = attackCountOf(member, chosen);
    for (let i = 0; i < count; i += 1) {
      const casts = caOn && member.caAllowed ? Math.max(Number(isCharged), castsOf(charge, member.caCost)) : 0;
      if (casts > 0) {
        // 每次奥义后面都可能白送一次。
        const times = casts + Math.min(casts, Math.max(0, repeats));
        for (let n = 0; n < times; n += 1) addInto(gain, member.caGain);
        move.cas += times;
        repeats -= casts;
        if (!isCharged) charge -= casts * member.caCost;
        isCharged = false;
      } else if (member.canAttack) {
        addInto(gain, attackGain);
        move.attacks += 1;
      }
    }
    chain += move.cas;
    moves.push(move);
  }
  if (chain >= 2) addInto(gain, problem.chainGains[Math.min(chain, MAX_CHAIN)]);
  return { gain, moves };
}

/** 攻击阶段对每个条件的推进上限，给搜索剪枝用，宁高勿低。 */
function attackCeiling(problem, caOn) {
  const ceiling = zeros(problem.needs.length);
  for (const member of problem.members) {
    const extras = problem.candidates.reduce((sum, candidate) => sum + (isFor(candidate.effect.extraAttack, candidate, member) ? candidate.uses : 0), 0);
    const count = attackCountOf(member, problem.candidates);
    const bestSwing = member.attackGain.map((value, i) => (member.canAttack ? Math.max(value, member.taGain[i]) : 0));
    const most = Math.max(1, castsOf(member.chargeMax, member.caCost));
    const free = Math.min(repeatsOf(member, problem.candidates), count * most);
    ceiling.forEach((_, i) => {
      const ca = caOn && member.caAllowed ? member.caGain[i] : 0;
      ceiling[i] += count * Math.max(bestSwing[i], most * ca) + free * ca + extras * bestSwing[i];
    });
  }
  if (caOn) ceiling.forEach((_, i) => (ceiling[i] += Math.max(...problem.chainGains.map((gain) => gain?.[i] ?? 0))));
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
  effect.charge.self + effect.charge.party > 0 || Boolean(effect.instantCa ?? effect.caRepeat ?? effect.ta ?? effect.extraAttack ?? effect.multiAttack);

/** FC 槽不够时，要同时用上补槽的技能才行。 */
function isFeasible(chosen) {
  const { needsGauge = 0 } = chosen.find(({ type }) => type === 'fatalChain') ?? {};
  return needsGauge <= 0 || chosen.reduce((sum, { effect }) => sum + effect.chainGauge, 0) >= needsGauge;
}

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
function searchCheapest(problem, caOn, maxVisited) {
  const { needs, targets } = problem;
  const ceiling = attackCeiling(problem, caOn);
  const attackMatters = ceiling.some((value) => value > 0);
  const isShortOfGauge = problem.candidates.some(({ needsGauge = 0 }) => needsGauge > 0);
  const order = problem.candidates
    .filter((candidate) => (attackMatters && isBooster(candidate)) || (isShortOfGauge && candidate.effect.chainGauge > 0) || candidate.gain.some((value) => value > 0))
    .sort(byEfficiency(needs));

  const rest = [{ total: zeros(needs.length), unitCost: needs.map(() => Infinity) }];
  for (const { gain, cost, uses } of order.toReversed()) {
    const next = rest[0];
    const perUse = Math.min(cost, costOf(cost, uses) / uses);
    rest.unshift({
      total: next.total.map((value, i) => value + gain[i] * uses),
      unitCost: next.unitCost.map((value, i) => (gain[i] > 0 ? Math.min(value, perUse / gain[i]) : value)),
    });
  }

  let best = null;
  let visited = 0;
  const visit = (index, chosen, direct, cost) => {
    visited += 1;
    if (visited > maxVisited || (best && cost >= best.cost - EPSILON)) return;

    const attack = simulateAttack(problem, chosen, caOn);
    if (isFeasible(chosen) && isSatisfied(problem, direct.map((value, i) => value + attack.gain[i]))) {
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
    const most = candidate.type === 'summon' && chosen.some(({ type }) => type === 'summon') ? 0 : candidate.uses;
    for (let times = 1; times <= most; times += 1) {
      const more = new Array(times).fill(candidate);
      visit(index + 1, [...chosen, ...more], direct.map((value, i) => value + candidate.gain[i] * times), cost + costOf(candidate.cost, times));
    }
    visit(index + 1, chosen, direct, cost);
  };
  visit(0, [], zeros(needs.length), 0);
  return best;
}

/**
 * 分别按奥义开、关求解，取总代价低的。
 * @param {{holdCharge?: boolean, maxVisited?: number}} [options] holdCharge 表示这回合不放奥义
 */
export function solveProblem(problem, caOnNow, { holdCharge = false, maxVisited = MAX_VISITED } = {}) {
  const choices = holdCharge ? [false] : [caOnNow, !caOnNow];
  const plans = choices.flatMap((caOn) => {
    const found = searchCheapest(problem, caOn, maxVisited);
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
    chainGains: safe.chainGains.map((gain, count) => gain && mix(gain, average.chainGains[count])),
  };
}

/** 方案里的行动，用几次就有几份。 */
const chosenIn = (candidates, keys) => keys.flatMap((wanted) => candidates.find(({ key }) => key === wanted) ?? []);

/**
 * 按方案行动后，各条件一共能推进多少。
 * @param {object} problem
 * @param {Plan} plan
 */
export function evaluatePlan(problem, { keys, caOn }) {
  const chosen = chosenIn(problem.candidates, keys);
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
  const others = problem.candidates.filter(({ type }) => type !== 'summon').flatMap((candidate) => new Array(candidate.uses).fill(candidate));
  return problem.needs.map((_, i) => {
    const direct = others.reduce((sum, { gain }) => sum + gain[i], 0) + Math.max(0, ...summons.map(({ gain }) => gain[i]));
    const attack = Math.max(...[true, false].map((caOn) => simulateAttack(problem, others, caOn).gain[i]));
    return direct + attack;
  });
}

/* ---------- 对外接口 ---------- */

const TOTAL_DAMAGE = { kind: 'damage', source: 'any' };

/**
 * 攻击前要用的行动各自大约打多少伤害，对攻击阶段有什么帮助。
 * @param {SolverContext} context
 * @param {string[]} keys
 * @returns {{pos: number|null, effect: object, damage: number}[]}
 */
export function previewActions(context, keys) {
  if (keys.length === 0) return [];
  const { candidates } = buildProblem({ ...context, reserved: null }, [TOTAL_DAMAGE], [1], [], 'average');
  return chosenIn(candidates, keys).map(({ pos, effect, gain: [damage] }) => ({ pos, effect, damage }));
}

/** 只要等几个回合就会结束，不需要做什么。 */
const isWaiting = (goal) => goal.alternatives.every(({ condition }) => condition.kind === 'wait');

/**
 * @typedef {object} Solution
 * @property {'uncancellable'|'met'|'unknown'|'safe'|'likely'|'risky'|'impossible'} verdict
 * @property {import('./progress.js').Alternative[]} [conditions] 参与求解的条件，下面各数组与它一一对应
 * @property {object} [safe]    保守估计下的问题
 * @property {object} [average] 平均估计下的问题
 * @property {Plan} [plan]      safe / likely / risky 才有
 * @property {number[]} [reach] impossible 才有：全部手段用上能推进多少
 */

/** 能靠行动解除的预兆：有条件，而且不是只能干等的。 */
export const isCancellable = ({ goals }) => goals.length > 0 && !goals.every(isWaiting);

/** 把还没满足的条件摊平成一个列表，`targets` 记住它们属于哪个预兆的哪条要求。 */
function collectTargets(omens) {
  const conditions = [];
  const targets = omens.flatMap(({ mode, goals }) => {
    const open = goals
      .filter((goal) => goal.known && !goal.met)
      .map((goal) =>
        goal.alternatives
          .filter(({ condition }) => condition.kind !== 'unknown' && condition.kind !== 'wait')
          .map((alternative) => conditions.push(alternative) - 1),
      );
    return open.length > 0 ? { mode, goals: open } : [];
  });
  return {
    conditions,
    targets,
    kinds: conditions.map(({ condition }) => condition),
    needs: conditions.map(({ remaining }) => remaining),
  };
}

/**
 * @typedef {object} SolverContext
 * @property {object} state
 * @property {import('./learner.js').Learned} learned
 * @property {Record<string, 'avoid'|'prefer'>} preferences
 * @property {Set<string>} [reserved] 不许用的行动（Candidate.key）
 * @property {Set<string>} [saving]   可以用，但有别的选择就先不用的行动
 * @property {boolean} [holdCharge]   这回合不放奥义
 */

/**
 * 粗算之后的预兆要用哪些行动，只看平均水平。
 * @param {SolverContext} context
 * @returns {{verdict: 'unknown'|'unmeasured'|'impossible'|'ready', chosen: Candidate[]}}
 *   unmeasured 是按说明文字估计不够，但还有人没打过，下不了结论
 */
export function sketch(context, omen) {
  const { targets, kinds, needs } = collectTargets([omen]);
  if (targets.length === 0) return { verdict: 'unknown', chosen: [] };
  const problem = buildProblem(context, kinds, needs, targets, 'average');
  const plan = solveProblem(problem, !context.state.caLocked, { maxVisited: MAX_VISITED_ROUGHLY });
  if (!plan) return { verdict: problem.members.every(({ observed }) => observed) ? 'impossible' : 'unmeasured', chosen: [] };
  return { verdict: 'ready', chosen: problem.candidates.filter(({ key }) => plan.keys.includes(key)) };
}

/**
 * @param {SolverContext} context
 * @param {ReturnType<import('./progress.js').evaluateOmen>[]} omens
 * @returns {Solution}
 */
export function solve(context, omens) {
  const cancellable = omens.filter(isCancellable);
  if (cancellable.length === 0) return { verdict: 'uncancellable' };
  const pending = cancellable.filter(({ met }) => !met);
  if (pending.length === 0) return { verdict: 'met' };
  const { conditions, targets, kinds, needs } = collectTargets(pending);
  if (targets.length === 0) return { verdict: 'unknown' };

  const safe = buildProblem(context, kinds, needs, targets, 'safe');
  const average = buildProblem(context, kinds, needs, targets, 'average');
  const solveWith = (optimism) => solveProblem(blend(safe, average, optimism), !context.state.caLocked, context);

  // 平均水平都不够的话，更保守的估计就不用试了。
  const riskyPlan = solveWith(1);
  if (!riskyPlan) return { verdict: 'impossible', conditions, safe, average, reach: bestReach(average) };
  const safePlan = solveWith(0);
  if (safePlan) return { verdict: 'safe', conditions, safe, average, plan: safePlan };
  const likelyPlan = solveWith(0.5);
  if (likelyPlan) return { verdict: 'likely', conditions, safe, average, plan: likelyPlan };
  return { verdict: 'risky', conditions, safe, average, plan: riskyPlan };
}
