/**
 * 普攻、奥义、技能打一下，各套用哪些加成。
 *
 * 三种都从同一个数算起：这个人普攻一下、衰减之前的伤害，下面叫 raw。奥义和技能再乘上自己的倍率。
 */
import { echoesOf } from './bonuses.js';
import { CEILINGS, CURVES, curveFor } from './curves.js';

const factor = (percent) => 1 + percent / 100;

/**
 * @typedef {import('./formula.js').Strike} Strike
 * @typedef {import('./bonuses.js').Totals} Totals
 *
 * @typedef {object} Facing 打的敌人决定的部分
 * @property {keyof CEILINGS|'none'} [ceiling] 单次伤害封顶是哪一种，不知道就不封
 * @property {number} [taken] 敌人身上「受到的伤害增加」的合计
 *
 * @typedef {object} Potency 一个奥义或技能有多强
 * @property {number} multiplier 倍率，450 表示普攻一下的 450%
 * @property {number} cap        没有任何上限提升时，一下最多打多少
 * @property {number[][]} [curve] 衰减线，游戏数据里写着的才有；没有就照上限找最像的
 * @property {(Potency & {hits: number})[]} [more] 主要那一下以外的追加伤害
 * @property {number} [flat]     固定的伤害，不随攻击力变
 */

const facing = ({ ceiling, taken = 0 }) => ({ ceiling: CEILINGS[ceiling], taken });

/** 普攻一下。没写明追击分几下打的，当作一下。 @returns {Strike} */
export function normalStrike(raw, /** @type {Totals & {echoes?: number[]}} */ bonuses, /** @type {Facing} */ foe = {}) {
  const { cap = 0, specialCap = 0, attackCap = 0, amplify = 0, attackAmplify = 0, supplement = 0, attackSupplement = 0, echoes = echoesOf(bonuses) } = bonuses;
  return {
    raw,
    curve: CURVES.attack,
    capUp: cap + specialCap + attackCap,
    amplify: amplify + attackAmplify,
    supplement: supplement + attackSupplement,
    ...facing(foe),
    echoes,
  };
}

/** 奥义一次。「特殊奥义上限」推的是封顶，不是普通的上限。 @returns {Strike} */
export function chargeStrike(raw, /** @type {Potency} */ { multiplier, cap, curve = curveFor('ca', cap) }, /** @type {Totals} */ bonuses, /** @type {Facing} */ foe = {}) {
  const { cap: capUp = 0, specialCap = 0, amplify = 0, caAmplify = 0, supplement = 0, caDamage = 0, caCap = 0, specialCaCap = 0, caSupplement = 0 } = bonuses;
  return {
    raw: (raw * multiplier * factor(caDamage)) / 100,
    curve,
    capUp: capUp + specialCap + caCap,
    amplify: amplify + caAmplify,
    supplement: supplement + caSupplement,
    supplementFirst: true,
    ...facing(foe),
    ceilingUp: specialCaCap,
  };
}

/** 技能一下。打好几下的技能，每一下各自衰减。「技能伤害 UP」直接加在倍率上：250% 的技能 +50%，就是 300%。 @returns {Strike} */
export function skillStrike(raw, /** @type {Potency} */ { multiplier, cap, curve = curveFor('skill', cap) }, /** @type {Totals} */ bonuses, /** @type {Facing} */ foe = {}) {
  const { cap: capUp = 0, specialCap = 0, amplify = 0, skillAmplify = 0, supplement = 0, skillDamage = 0, skillCap = 0, skillSupplement = 0 } = bonuses;
  return {
    raw: (raw * Math.max(0, multiplier + skillDamage)) / 100,
    curve,
    capUp: capUp + specialCap + skillCap,
    amplify: amplify + skillAmplify,
    supplement: supplement + skillSupplement,
    supplementFirst: true,
    ...facing(foe),
  };
}

/** 衰减之前的伤害是到上限所需的几倍；超过 1 之后再加攻击力几乎没用。 */
export const reachOf = ({ raw, curve, capUp }) => raw / (curve.at(-1)[0] * factor(capUp));
