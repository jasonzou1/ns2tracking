/** 按伤害公式造出实战里会看到的数字，真正的倍率是已知的，用来检查反推得对不对。 */
import { critFactor, rollOf, strikeDamage } from '../src/core/damage/formula.js';
import { createRandom } from '../src/core/damage/simulate.js';
import { chargeStrike, normalStrike, skillStrike } from '../src/core/damage/strikes.js';

const STRIKES = { cas: chargeStrike, skills: skillStrike };

/**
 * @param {object} truth
 * @param {'cas'|'skills'} truth.book
 * @param {number} truth.multiplier
 * @param {number} truth.cap
 * @param {number} [truth.times] 用一次打几下
 * @param {import('../src/core/damage/bonuses.js').Totals} [truth.bonuses]
 * @param {number[]} raws 每条线索里，普攻衰减之前的伤害
 */
export function makeClues({ book, multiplier, cap, times = 1, bonuses = {}, grid = 'g', seed = 1 }, raws) {
  const random = createRandom(seed);
  const hit = (strike) => {
    const isCritical = random() * 100 < (bonuses.crit ?? 0);
    return strikeDamage({ ...strike, raw: strike.raw * (isCritical ? critFactor('strong') : 1) }, rollOf(random));
  };
  const hits = (count, strike) => Array.from({ length: count }, () => hit(strike));
  return raws.map((raw, i) => ({
    battle: String(i),
    grid,
    normal: hits(5, normalStrike(raw, bonuses)),
    hits: hits(times, STRIKES[book](raw, { multiplier, cap }, bonuses)),
    times,
    gap: 0,
  }));
}
