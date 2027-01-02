/**
 * 从现在的战斗局面出发，预测按下攻击（或照方案打完）会造成多少伤害。
 * 用的是实战里打出来的数字，自然包含了武器盘、增减益和敌人的防御；和现在局面越像的记录越优先。
 */
import { measure } from '../contribution.js';
import { average, isOtherGrid, recall, recallAfter, recallChain, situationOf } from '../learner.js';
import { reaches } from '../skill-parser.js';
import { GUESSED_DAMAGE, GUESSED_SWINGS, previewActions } from '../solver.js';
import { traitsOf } from '../traits.js';
import { expectedHits } from './expected.js';
import { chainDamage, rollOf } from './formula.js';
import { simulate, summarize } from './simulate.js';

const DAMAGE = { kind: 'damage', source: 'any' };
const TRIPLE = 3;
/** 一次奥义大约顶几击普攻，两者的伤害上限也差不多是这个比例。 */
const SWINGS_PER_CA = 4;
/** 参考价值低于这个数，说明当时的增减益和现在差得比较多。 */
const CLOSE_ENOUGH = 0.4;

/**
 * @typedef {{damage: number, swings: number, weight: number, isOther?: boolean}} Draw 一次出手的记录，isOther 是带着别的武器盘打的
 * @typedef {object} Basis 预测的依据
 * @property {'measured'|'teammates'|'computed'|'guess'} kind 自己打过 / 参考队友 / 没打过，按武器盘算的 / 粗略猜的
 * @property {number} count    有几次记录
 * @property {boolean} isClose 当时的局面和现在像不像
 * @property {boolean} isOther 记录全是带着别的武器盘打的
 */

const toDraw = (now) => (sample) => ({ damage: measure(DAMAGE, sample), swings: sample.swings ?? 0, weight: sample.weight, isOther: isOtherGrid(sample, now) });

/** 整队都没有普攻或奥义的记录时，用另一种换算；两种都没有就不会走到这里。 */
function guess(attacks, cas) {
  const perSwing = attacks.length > 0 ? average(attacks, ({ damage, swings }) => damage / swings) : average(cas, ({ damage }) => damage) / SWINGS_PER_CA;
  const swings = GUESSED_SWINGS.average;
  return {
    attack: { damage: perSwing * swings, swings, weight: 1 },
    ca: { damage: Math.max(GUESSED_DAMAGE.ca.average, perSwing * SWINGS_PER_CA), swings: 0, weight: 1 },
  };
}

/** 谁都没打过时，按武器盘算的。后备上来的人不知道，当作和前排的平均一样。 */
function compute(expected, index) {
  const own = expected[index] ? [expected[index]] : expected;
  const swings = GUESSED_SWINGS.average;
  return { attack: { damage: average(own, ({ hit }) => hit) * swings, swings, weight: 1 }, ca: { damage: average(own, ({ caHit }) => caHit), swings: 0, weight: 1 } };
}

/** 依次用：自己打过的、队友打过的、算出来或者猜的。 @returns {{draws: Draw[], basis: Basis}} */
function sourceOf(own, teammates, fallback, fallbackKind) {
  const [kind, draws] = own.length > 0 ? ['measured', own] : teammates.length > 0 ? ['teammates', teammates] : [fallbackKind, [fallback]];
  return { draws, basis: { kind, count: own.length, isClose: draws.some(({ weight }) => weight >= CLOSE_ENOUGH), isOther: draws.every(({ isOther }) => isOther) } };
}

/** 随机抽一次记录，weight 越大越容易抽到。 */
function pick(draws, random) {
  let at = random() * draws.reduce((sum, { weight }) => sum + weight, 0);
  return draws.find(({ weight }) => (at -= weight) < 0) ?? draws.at(-1);
}

/** 按记录重演一次普攻；必定三连击时优先用真的三连过的记录，没有就按比例换算。 */
function drawAttack(draws, random, sureTa) {
  const triples = sureTa ? draws.filter(({ swings }) => swings >= TRIPLE) : [];
  const { damage, swings } = pick(triples.length > 0 ? triples : draws, random);
  const actual = sureTa ? Math.max(TRIPLE, swings) : swings;
  return { damage: (damage * actual * rollOf(random)) / swings, swings: actual };
}

function drawChain(chain, random, chargeAttacks) {
  const known = recallChain(chain, chargeAttacks.length);
  // 还没见过连锁，就按公式算；带的多半是有利属性。
  return known.length > 0 ? measure(DAMAGE, pick(known.map((sample) => ({ ...sample, weight: 1 })), random)) : chainDamage(chargeAttacks, 'strong');
}

/**
 * @typedef {object} Forecast
 * @property {number} low      八成的情况落在 low～high 之间
 * @property {number} average
 * @property {number} high
 * @property {number[]} outcomes 每次模拟的总伤害，从小到大
 * @property {(import('./simulate.js').Move & {pos: number, damage: number, basis: Basis})[]} members
 *   damage 是这个人的合计
 * @property {number} chain    奥义连锁平均打多少
 * @property {number} after    敌人行动之后还会打多少：被动、持续伤害、反击
 */

/**
 * @param {import('../solver.js').SolverContext} context
 * @param {import('../solver.js').Plan} plan
 * @returns {Forecast|null} 前排没有人打过，也不知道武器盘，无从预测时是 null
 */
export function forecastDamage(context, { keys, caOn }) {
  const { state, learned } = context;
  const front = state.formation.flatMap((index, pos) => {
    const member = state.members[index];
    const traits = member && traitsOf(member, context);
    if (!member?.alive || member.guarding || !traits.canAct) return [];
    const now = situationOf(state, member);
    const [attacks, cas] = ['attacks', 'cas'].map((kind) => recall(learned[kind], member.pid, now).map(toDraw(now)));
    return { pos, member, traits, attacks, cas };
  });
  const everyAttack = front.flatMap(({ attacks }) => attacks);
  const everyCa = front.flatMap(({ cas }) => cas);
  const isNew = everyAttack.length + everyCa.length === 0;
  const expected = isNew ? expectedHits(context) : null;
  if (isNew && !expected) return null;

  const guessed = isNew ? null : guess(everyAttack, everyCa);
  const sources = front.map(({ member, attacks, cas }) => {
    const [fallback, kind] = isNew ? [compute(expected, member.index), 'computed'] : [guessed, 'guess'];
    return { attack: sourceOf(attacks, everyAttack, fallback.attack, kind), ca: sourceOf(cas, everyCa, fallback.ca, kind) };
  });

  const actors = front.map(({ member, traits }, i) => ({
    ...traits,
    charge: member.charge,
    chargeMax: member.chargeMax,
    caCost: member.caCost,
    caAllowed: member.caAllowed && !member.caSealed,
    sureTa: member.sureTaTurn === state.turn,
    attackCount: member.attackCount,
    isLeader: member.index === 0,
    attack: (random, sureTa) => drawAttack(sources[i].attack.draws, random, sureTa),
    ca: (random) => pick(sources[i].ca.draws, random).damage * rollOf(random),
  }));
  const openers = previewActions(context, keys).map(({ pos, effect, damage }) => {
    const owner = front.findIndex((member) => member.pos === pos);
    const extra = sources.filter((_, i) => front[i].traits.canAttack && reaches(effect.extraAttack, { isUser: i === owner, isLeader: front[i].member.index === 0 }));
    return {
      ...effect,
      owner,
      damage: (random) => extra.reduce((sum, { attack }) => sum + drawAttack(attack.draws, random, false).damage, damage * rollOf(random)),
    };
  });

  const result = simulate({ actors, openers, chain: (random, dealt) => drawChain(learned.chain, random, dealt) }, { caOn });
  const target = state.bosses.find(({ alive }) => alive);
  const after = recallAfter(learned.after, target?.enemyId);
  const outcomes = result.cumulative[0].map((damage) => damage + after);
  return {
    ...summarize(outcomes),
    outcomes,
    members: front.map(({ pos }, i) => {
      const move = result.moves[i];
      const { attack, ca } = result.actors[i];
      return { pos, ...move, damage: attack + ca, basis: sources[i][move.cas > 0 ? 'ca' : 'attack'].basis };
    }),
    chain: result.chain,
    after,
  };
}
