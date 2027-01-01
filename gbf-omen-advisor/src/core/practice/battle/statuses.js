/**
 * 状态的变化：附加、加级、消耗、清除、延长、到期。查询在 values.js。
 */
import { FOE_DRAIN, turnsOf } from '../effects.js';
import { bodyOf, isLucky, pop, specOf } from './fight.js';
import { changeOf, findFlag, hpMaxOf, statusesOn, strengthOf } from './values.js';

/** @typedef {import('./fight.js').Who} Who */

/** 触发了一次，用完就消失。 */
export function useUp(fight, who, status) {
  if (status.uses === null) return;
  status.uses -= 1;
  if (status.uses <= 0) drop(fight, who, (other) => other === status);
}

/** 去掉符合条件的状态。最大 HP 变小之后，现在的 HP 不能超过它。 */
export function drop(fight, who, matches) {
  const body = bodyOf(fight, who);
  body.statuses = body.statuses.filter((status) => !matches(status));
  body.hp = Math.min(body.hp, hpMaxOf(fight, who));
}

/** 消耗几级，用光就消失。 */
export function lower(fight, who, { status: id, element, count }) {
  const status = bodyOf(fight, who).statuses.find((other) => other.id === id && (!element || other.element === element));
  if (!status) return;
  status.level -= count;
  if (status.level <= 0) drop(fight, who, (other) => other === status);
}

/* ---------- 附加 ---------- */

/** 弱体打不打得中：基础成功率 + 使用者的成功率加成 - 对方的耐性。 */
function resists(fight, who, { rate = 100 }, by) {
  const spec = specOf(fight, who);
  const resist = (spec.resist ?? 0) + changeOf(fight, who, 'resist');
  return !isLucky(fight, rate + changeOf(fight, by, 'success') - resist);
}

/** 被什么挡住了；没有被挡就是 null。 */
function blockedBy(fight, who, { side }, effect, by) {
  const guard = findFlag(fight, who, side === 'bad' ? 'immune' : 'buffBlock');
  if (guard && by.side !== who.side) {
    useUp(fight, who, guard);
    return '无效';
  }
  if (guard && side === 'good') {
    useUp(fight, who, guard);
    return '强化无效';
  }
  if (side === 'good' || effect.fixed || by.side === who.side) return null;
  if (specOf(fight, who).immune?.includes(effect.status)) return '免疫';
  return resists(fight, who, effect, by) ? 'MISS' : null;
}

/** 持续几回合。按秒算的换成回合；敌人回合里附加的，这回合结束时马上会减一回合，所以至少给两回合。 */
function turnsFor({ stage, setup }, effect, kind) {
  const { turns, seconds } = effect;
  const lasts = turns === undefined && seconds ? Math.max(1, Math.round(seconds / setup.options.turnSeconds)) : turnsOf(effect, kind);
  return lasts !== null && stage === 'foe' ? Math.max(2, lasts) : lasts;
}

const amountOf = (who, { value }, kind) => {
  // 敌人的 HP 太多，掉血弱体是固定数值，写成百分比的不适用。
  if (who.side === 'foe' && kind.perTurn === 'damage') return value > 100 ? value : FOE_DRAIN;
  return value ?? kind.value;
};

/** 数值以外还要记着的：几率的幅度、随 HP 变化的另一头、按最大 HP 回复多少、反击几下。 */
function detailsOf({ amount, least, percent, hits }, kind, value) {
  return {
    ...((amount ?? kind.amount) !== undefined && { amount: amount ?? kind.amount }),
    ...(kind.byHp && { least: least ?? (value * kind.least) / kind.value }),
    ...(percent !== undefined && { percent }),
    ...(hits !== undefined && { hits }),
  };
}

/**
 * 附加一个状态。已经有同样的状态时：能叠的加级，不能叠的留下强的那个。
 * @param {Who} who
 * @param {object} effect 见 effects.js 的 status
 * @param {Who} by
 * @returns {boolean} 有没有附加上
 */
export function attach(fight, who, effect, by) {
  const { status: id, element, levels = 1, fixed, tied } = effect;
  const kind = fight.setup.statuses[id];
  const most = effect.stack ?? kind.max;
  const blocked = blockedBy(fight, who, kind, effect, by);
  pop(fight, who, { kind: 'status', text: levels > 1 ? `${kind.label} +${levels}` : kind.label, side: kind.side, ...(blocked && { blocked }) });
  if (blocked) return false;

  if (who.side === 'foe' && kind.side === 'bad' && by.side === 'ally') {
    const book = fight.books[who.index];
    book.debuffs += 1;
    book.statuses[id] = (book.statuses[id] ?? 0) + 1;
  }
  const body = bodyOf(fight, who);
  if (kind.flags?.includes('slows')) {
    body.ct = Math.max(0, body.ct - (effect.value ?? kind.value));
    return true;
  }

  const value = amountOf(who, effect, kind);
  const added = {
    id,
    ...(value !== undefined && { value }),
    ...detailsOf(effect, kind, value),
    level: Math.min(most ?? Infinity, levels),
    turns: turnsFor(fight, effect, kind),
    uses: effect.uses ?? kind.uses ?? null,
    ...(element && { element }),
    ...(fixed && { fixed }),
    ...(tied && { tied }),
  };
  const current = body.statuses.find((status) => status.id === id && status.element === element);
  const hpMax = hpMaxOf(fight, who);
  if (!current) body.statuses.push(added);
  else if (most) Object.assign(current, { level: Math.min(most, current.level + levels), turns: added.turns, uses: added.uses });
  else if (Math.abs(strengthOf(added)) >= Math.abs(strengthOf(current))) Object.assign(current, added);
  // 最大 HP 变多时，多出来的部分是满的；变少时，HP 不能超过上限。
  const change = hpMaxOf(fight, who) - hpMax;
  if (body.hp > 0 && change !== 0) body.hp = Math.min(body.hp + Math.max(0, change), hpMax + change);
  return true;
}

/* ---------- 清除 ---------- */

/**
 * 清除弱体、驱散强化，先去掉先附加的。
 * @returns {number|null} 去掉了几个；被「驱散无效」挡住了是 null
 */
export function clear(fight, who, side, count) {
  const guard = side === 'good' && findFlag(fight, who, 'dispelGuard');
  if (guard) {
    useUp(fight, who, guard);
    pop(fight, who, { kind: 'text', text: '驱散无效' });
    return null;
  }
  const removed = statusesOn(fight, who, side).filter(({ fixed }) => !fixed).slice(0, count);
  drop(fight, who, (status) => removed.includes(status));
  if (removed.length > 0) pop(fight, who, { kind: 'text', text: `${side === 'good' ? '强化' : '弱体'} -${removed.length}` });
  return removed.length;
}

/** 剩下的回合增加或减少，减到 0 就消失。 @param {(status: object) => boolean} matches */
export function extend(fight, who, turns, matches) {
  for (const status of bodyOf(fight, who).statuses) if (status.turns !== null && matches(status)) status.turns += turns;
  drop(fight, who, (status) => status.turns !== null && status.turns <= 0);
}

/** 强化缩短几回合。 */
export const shorten = (fight, who, turns) => extend(fight, who, -turns, (status) => !status.fixed && fight.setup.statuses[status.id].side === 'good');

/** 过了一回合。返回这回合到期的状态。 */
export function tick(fight, who) {
  const { statuses } = bodyOf(fight, who);
  const ended = statuses.filter(({ turns }) => turns === 1);
  for (const status of statuses) if (status.turns !== null) status.turns -= 1;
  drop(fight, who, (status) => ended.includes(status));
  return ended;
}
