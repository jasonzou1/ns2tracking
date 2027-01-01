/**
 * 奥义槽和 FC 槽的增减。
 */
import { scaleCharge } from '../../charge.js';
import { ally, bodyOf, specOf } from './fight.js';
import { chainGaugeMax, changeOf, hasFlag } from './values.js';

/**
 * 奥义槽增减。上升的时候，「奥义槽上升量」的增减都算上。
 * @param {number} amount 平常涨多少，负数是减少
 * @param {{exact?: boolean}} [how] exact：正好涨这么多，「上升量」没有影响
 * @returns {number} 实际增减了多少，不看有没有满
 */
export function gainCharge(fight, unit, amount, { exact = false } = {}) {
  const who = ally(unit);
  if (amount > 0 && hasFlag(fight, who, 'noCharge')) return 0;
  const body = bodyOf(fight, who);
  const change = amount > 0 && !exact ? scaleCharge(amount, Math.max(0, 1 + changeOf(fight, who, 'chargeGain') / 100)) : amount;
  body.charge = Math.min(specOf(fight, who).chargeMax, Math.max(0, body.charge + change));
  return change;
}

/** 奥义槽直接涨到这么多，「上升量」没有影响。 @returns {number} 涨了多少 */
export function fillCharge(fight, unit, amount) {
  const who = ally(unit);
  const body = bodyOf(fight, who);
  if (hasFlag(fight, who, 'noCharge') || body.charge >= amount) return 0;
  const change = Math.min(specOf(fight, who).chargeMax, amount) - body.charge;
  body.charge += change;
  return change;
}

/** FC 槽增减。加上限的队员倒下之后，已经攒到的不会少掉，只是不再涨。 */
export function gainChainGauge(fight, amount) {
  const { state } = fight;
  state.chainGauge = Math.min(Math.max(chainGaugeMax(fight), state.chainGauge), Math.max(0, state.chainGauge + amount));
}
