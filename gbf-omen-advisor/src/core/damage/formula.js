/**
 * 伤害公式。以游戏编队页的「推定伤害」为起点：那是主角普攻一下、敌人防御值 10、没有任何增减益时的伤害，
 * 攻击力和武器盘已经全部算在里面。这里只需要再乘上「和那时候有什么不同」。
 *
 * 百分比一律写成 25 这样的数，表示 25%。
 */
import { attenuate, CURVES } from './curves.js';

/** 推定伤害假定的防御值。 */
const ESTIMATE_DEFENSE = 10;
/** 防御 DOWN 叠得再多，敌人的防御也只会降到一半。 */
const MAX_DEFENSE_DOWN = 50;
/** 有利属性 +50%，不利 -25%，和属性攻击的加成相加。 */
export const MATCHUPS = { strong: 50, even: 0, weak: -25 };
/** 武器技能的暴击固定是 1.5 倍，而且只对有利属性的敌人生效。 */
const CRIT_BONUS = 0.5;
/** 每次伤害有 ±5% 的浮动。 */
const RANDOM_RANGE = 0.05;

/** 这些加成彼此相乘；同一项里的各个来源先相加。 */
export const MULTIPLIERS = [
  'normal',
  'normalStamina',
  'normalEnmity',
  'magna',
  'magnaStamina',
  'magnaEnmity',
  'ex',
  'exStamina',
  'exEnmity',
];

const factor = (percent) => 1 + percent / 100;

/**
 * 由推定伤害的两个数反推属性攻击的加成：有利时是 1.5 + 加成，普通属性是 1 + 加成，比值已知就能解出来。
 * @returns {number|null} 百分比；两个数不合理时是 null
 */
export function elementBonus({ strong, even }) {
  const ratio = strong / even;
  if (!(ratio > 1 && ratio <= 1.5)) return null;
  return ((1.5 - ratio) / (ratio - 1)) * 100;
}

/**
 * @typedef {object} Situation 打的时候和推定伤害有什么不同
 * @property {number} defense       敌人的防御值，训练木人是 10
 * @property {number} [defenseDown] 敌人身上防御 DOWN 的合计
 * @property {keyof MATCHUPS} matchup
 * @property {Partial<Record<string, number>>} [totals]  武器技能合计，键是 MULTIPLIERS；推定伤害里已经包含
 * @property {Partial<Record<string, number>>} [added]   在那之上又增加的，键是 MULTIPLIERS
 * @property {number} [elementUp]   增加的属性攻击
 * @property {number} [others]      其余独立相乘的增益，已经乘好的倍数
 */

/**
 * 主角普攻一下，衰减之前的伤害。
 * @param {{strong: number, even: number}} estimate 推定伤害：对有利属性、对普通属性
 * @param {Situation} situation
 */
export function hitBeforeCap(estimate, { defense, defenseDown = 0, matchup, totals = {}, added = {}, elementUp = 0, others = 1 }) {
  const element = elementBonus(estimate) ?? 0;
  const base = matchup === 'strong' ? estimate.strong : estimate.even;
  const baseElement = factor(element + MATCHUPS[matchup === 'strong' ? 'strong' : 'even']);
  const actualElement = factor(element + MATCHUPS[matchup] + elementUp);
  const boosts = MULTIPLIERS.reduce(
    (product, key) => product * (factor((totals[key] ?? 0) + (added[key] ?? 0)) / factor(totals[key] ?? 0)),
    others,
  );
  const actualDefense = defense * factor(-Math.min(defenseDown, MAX_DEFENSE_DOWN));
  return base * (actualElement / baseElement) * boosts * (ESTIMATE_DEFENSE / actualDefense);
}

/* ---------- 一次伤害 ---------- */

/**
 * @typedef {object} Strike 一次伤害的参数。比例都是小数，0.2 表示 20%
 * @property {number} raw          衰减之前的伤害，不含随机浮动
 * @property {number[][]} curve    见 CURVES
 * @property {number} [capUp]
 * @property {number} [amplify]    与伤提升，衰减之后再乘
 * @property {number} [supplement] 与伤加算，每一下固定增加的数值
 * @property {boolean} [supplementFirst] 技能和奥义先加后乘，普攻先乘后加
 * @property {number} [echo]       追击，按打出的伤害再打一份；与伤加算不参与
 */

/**
 * @param {Strike} strike
 * @param {number} roll 随机浮动的倍数，0.95～1.05
 * @returns {number} 实际伤害，和游戏一样向上取整
 */
export function strikeDamage({ raw, curve, capUp = 0, amplify = 0, supplement = 0, supplementFirst = false, echo = 0 }, roll = 1) {
  const dealt = attenuate(raw * roll, curve, capUp);
  if (supplementFirst) return Math.ceil((dealt + supplement) * (1 + amplify));
  const boosted = dealt * (1 + amplify);
  return Math.ceil(boosted + supplement) + (echo > 0 ? Math.ceil(boosted * echo) : 0);
}

/** 掷一次随机浮动。@param {() => number} random 0～1 */
export const rollOf = (random) => 1 + (random() * 2 - 1) * RANDOM_RANGE;

/** 暴击时的倍数；不是有利属性就不会暴击。 */
export const critBonus = (matchup) => (matchup === 'strong' ? CRIT_BONUS : 0);

/* ---------- 奥义连锁 ---------- */

/** 几个人一起放奥义时，连锁伤害是奥义总伤害的多少，用哪条衰减线。最多只算前 4 个人的奥义。 */
const CHAINS = {
  2: { share: 1 / 4, curve: CURVES.chain2 },
  3: { share: 1 / 3, curve: CURVES.chain3 },
  4: { share: 1 / 2, curve: CURVES.chain4 },
};
const MAX_CHAIN = 4;

/** 按人数查连锁的参数；不足 2 人没有连锁。 */
export const chainOf = (count) => CHAINS[Math.min(count, MAX_CHAIN)] ?? null;

/**
 * 连锁没有随机浮动，属性只看有利不利，普通的上限提升对它也不起作用。
 * @param {number[]} chargeAttacks 这回合按顺序打出的奥义伤害
 */
export function chainDamage(chargeAttacks, matchup, { capUp = 0, damageUp = 0 } = {}) {
  const chain = chainOf(chargeAttacks.length);
  if (!chain) return 0;
  const total = chargeAttacks.slice(0, MAX_CHAIN).reduce((sum, value) => sum + value, 0);
  return Math.ceil(attenuate(total * chain.share * factor(MATCHUPS[matchup]) * (1 + damageUp), chain.curve, capUp));
}
