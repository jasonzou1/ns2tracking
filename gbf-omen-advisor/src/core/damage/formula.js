/**
 * 伤害公式：攻击力 × 各项加成 ÷ 敌人的防御，过一遍衰减，再算与伤，最后封顶。出处和核对用的算例见 docs/sources.md 与测试。
 *
 * 百分比一律写成 25 这样的数，表示 25%。
 */
import { attenuate, CURVES, softCap, unattenuate } from './curves.js';

/** 这些加成彼此相乘，同一项里的各个来源先相加；属性攻击另外算，因为要和属性相性相加。 */
const MULTIPLIED = [
  'normal',
  'normalStamina',
  'normalEnmity',
  'magna',
  'magnaStamina',
  'magnaEnmity',
  'odious',
  'odiousStamina',
  'odiousEnmity',
  'ex',
  'exStamina',
  'exEnmity',
  'others',
];
/** 属性相性：有利 +50%，不利 -25%；`plain` 是无属性的敌人。 */
export const MATCHUPS = { strong: 50, even: 0, weak: -25, plain: 0 };
/** 防御 DOWN 叠得再多，敌人的防御也只会降到一半。 */
export const MAX_DEFENSE_DOWN = 50;
/** 武器技能的暴击固定多打 50%，只对有利属性或无属性的敌人生效。 */
const CRIT_BONUS = 50;
const CRIT_MATCHUPS = new Set(['strong', 'plain']);
/** 每次伤害有 ±5% 的浮动。 */
export const RANDOM_RANGE = 0.05;

const factor = (percent) => 1 + percent / 100;

/**
 * 普攻一下，衰减之前的伤害。
 * @param {object} situation
 * @param {number} situation.attack      编成页显示的攻击力
 * @param {Partial<Record<string, number>>} situation.bonuses 各项加成，键见 bonuses.js
 * @param {keyof MATCHUPS} situation.matchup
 * @param {number} situation.defense     敌人的防御值，训练木人是 10
 * @param {number} [situation.defenseDown] 敌人身上防御 DOWN 的合计
 */
export function hitBeforeCap({ attack, bonuses, matchup, defense, defenseDown = 0 }) {
  const multiplier = MULTIPLIED.reduce((product, key) => product * factor(bonuses[key] ?? 0), 1);
  const element = factor((bonuses.element ?? 0) + MATCHUPS[matchup]);
  const actualDefense = defense * factor(-Math.min(defenseDown, MAX_DEFENSE_DOWN)) * factor(-(bonuses.ignoreDefense ?? 0));
  return (Math.ceil(attack / 10) * 10 * multiplier * element) / actualDefense;
}

/* ---------- 一次伤害 ---------- */

/**
 * @typedef {object} Strike 一次伤害的参数
 * @property {number} raw          衰减之前的伤害，不含随机浮动
 * @property {number[][]} curve    衰减线，见 curves.js
 * @property {number} [capUp]      上限提升
 * @property {number} [amplify]    与伤提升，衰减之后再乘
 * @property {number} [taken]      敌人身上「受到的伤害增加」，也是衰减之后乘，和与伤提升彼此相乘
 * @property {number} [supplement] 与伤加算，每一下固定增加的数值
 * @property {boolean} [supplementFirst] 技能和奥义的与伤加算也吃与伤提升，普攻的不吃
 * @property {number[][]} [ceiling] 封顶，见 curves.js 的 CEILINGS；没有就是不封顶
 * @property {number} [ceilingUp]  特殊奥义上限，把封顶往上推
 * @property {number[]} [echoes]   追击，每个来源各打一下，各是百分之几
 */

/** 最后一步：封顶，再和游戏一样向上取整。 */
const settle = ({ ceiling = [], ceilingUp = 0 }, damage) => Math.ceil(attenuate(damage, ceiling, ceilingUp / 100));

/**
 * @param {Strike} strike
 * @param {number} [roll] 随机浮动的倍数，0.95～1.05
 * @returns {number} 实际伤害
 */
export function strikeDamage(strike, roll = 1) {
  const { raw, curve, capUp = 0, amplify = 0, taken = 0, supplement = 0, supplementFirst = false, echoes = [] } = strike;
  const dealt = attenuate(raw * roll, curve, capUp / 100) * factor(taken);
  const main = settle(strike, supplementFirst ? (dealt + supplement) * factor(amplify) : dealt * factor(amplify) + supplement);
  return echoes.reduce((sum, echo) => sum + echoDamage(strike, main, echo), main);
}

/**
 * 追击一下打多少。普攻的追击每一下也加满与伤加算；奥义的追击是整个奥义伤害的百分之几。两样都和实战记录里的数字对得上。
 * @param {Strike} strike
 * @param {number} main 它跟着的那一下打了多少
 * @param {number} echo 百分之几
 */
export const echoDamage = ({ supplement = 0, supplementFirst }, main, echo) =>
  Math.ceil(supplementFirst ? (main * echo) / 100 : ((main - supplement) * echo) / 100 + supplement);

/** `strikeDamage` 的反函数：打出这么多伤害，衰减之前是多少。不含追击和随机浮动。 */
export function rawOf(damage, { curve, capUp = 0, amplify = 0, taken = 0, supplement = 0, supplementFirst = false, ceiling = [], ceilingUp = 0 }) {
  const before = unattenuate(damage, ceiling, ceilingUp / 100);
  const dealt = supplementFirst ? before / factor(amplify) - supplement : (before - supplement) / factor(amplify);
  return unattenuate(Math.max(0, dealt / factor(taken)), curve, capUp / 100);
}

/** 掷一次随机浮动。@param {() => number} random 0～1 */
export const rollOf = (random) => 1 + (random() * 2 - 1) * RANDOM_RANGE;

/** 暴击时伤害的倍数；对这种敌人不会暴击时是 1。 */
export const critFactor = (matchup) => (CRIT_MATCHUPS.has(matchup) ? factor(CRIT_BONUS) : 1);

/* ---------- 奥义连锁 ---------- */

/** 几个人一起放奥义时，连锁伤害是奥义总伤害的多少，用哪条衰减线。最多只算前 4 次奥义。 */
const CHAINS = {
  2: { share: 1 / 4, curve: CURVES.chain2 },
  3: { share: 1 / 3, curve: CURVES.chain3 },
  4: { share: 1 / 2, curve: CURVES.chain4 },
};
export const MAX_CHAIN = 4;

/** 这么多次奥义的连锁，上限大约多少。 */
export const chainCap = (count) => softCap(CHAINS[Math.min(count, MAX_CHAIN)].curve);

/**
 * 连锁没有随机浮动，属性只看有利不利，普通的上限提升对它不起作用，也不封顶。与伤加算有用，和奥义一样先加再乘与伤提升。
 * @param {number[]} chargeAttacks 这回合按顺序打出的奥义伤害
 */
export function chainDamage(chargeAttacks, matchup, { capUp = 0, damageUp = 0, amplify = 0, taken = 0, supplement = 0 } = {}) {
  const chain = CHAINS[Math.min(chargeAttacks.length, MAX_CHAIN)];
  if (!chain) return 0;
  const total = chargeAttacks.slice(0, MAX_CHAIN).reduce((sum, value) => sum + value, 0);
  const dealt = attenuate(total * chain.share * factor(MATCHUPS[matchup]) * factor(damageUp), chain.curve, capUp / 100);
  return Math.ceil((dealt * factor(taken) + supplement) * factor(amplify));
}
