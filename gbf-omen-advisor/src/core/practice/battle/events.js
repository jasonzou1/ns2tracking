/**
 * 发生了某件事，谁的被动、敌人的哪条机制要跟着发动。这里只排队，处理在 settle.js。
 */
import { backline, bodyOf, foe, frontline, specOf } from './fight.js';
import { isInPlace } from './values.js';

/** 队员的被动，没写明的要站在前排才发动。 @param {number[]} [units] 只通知这几个人 */
export function notify(fight, event, units = [...frontline(fight), ...backline(fight)]) {
  for (const unit of units) {
    fight.setup.units[unit].passives.forEach((passive, index) => {
      if (passive.on === event && isInPlace(fight, passive, unit)) fight.queue.push({ do: 'passive', unit, index });
    });
  }
}

/**
 * 敌人的机制。
 * @param {number} [move] 和哪个预兆有关
 * @param {boolean} [isGeneral] 没有写明是哪个预兆的规则，要不要跟着发动
 */
export function notifyFoe(fight, index, event, move, isGeneral = true) {
  specOf(fight, foe(index)).rules.forEach((rule, i) => {
    if (rule.on === event && (rule.moves ? rule.moves.includes(move) : isGeneral)) fight.queue.push({ do: 'rule', foe: index, index: i });
  });
}

/** 每回合、整场各最多发动几次。能发动就记一次。 */
export function takeLimit(body, key, { perTurn = Infinity, total = Infinity }) {
  const used = body.limits[key] ?? { turn: 0, total: 0 };
  if (used.turn >= perTurn || used.total >= total) return false;
  body.limits[key] = { turn: used.turn + 1, total: used.total + 1 };
  return true;
}

export function resetTurnLimits(fight, who) {
  for (const used of Object.values(bodyOf(fight, who).limits)) used.turn = 0;
}
