/**
 * 状态：附加、消耗、到期，以及它们合起来让各项数值变了多少。
 */
import { BONUSES } from '../../damage/bonuses.js';
import { FOE_DRAIN } from '../effects.js';
import { bodyOf, isLucky, pop, specOf } from './fight.js';

/** @typedef {import('./fight.js').Who} Who */

const kindOf = ({ setup }, { id }) => setup.statuses[id];
export const labelOf = (fight, status) => kindOf(fight, status).label;

/** 一个状态的数值，叠了几级就是几倍。 @param {import('./fight.js').Status} status */
export const strengthOf = ({ value = 0, level }) => value * level;

/* ---------- 查询 ---------- */

export const findFlag = (fight, who, flag) => bodyOf(fight, who).statuses.find((status) => kindOf(fight, status).flags?.includes(flag));
export const hasFlag = (fight, who, flag) => findFlag(fight, who, flag) !== undefined;
export const statusesOn = (fight, who, side) => bodyOf(fight, who).statuses.filter((status) => kindOf(fight, status).side === side);

/** 敌人的计数带来的变化：有的作用在它自己身上，有的作用在我方全队。 */
function levelChange({ setup, state }, { side, index }, key) {
  let sum = 0;
  setup.foes.forEach(({ marks }, i) => {
    if (side === 'foe' ? i !== index : state.foes[i].hp <= 0) return;
    for (const { name, on, perLevel, mods } of marks) {
      if (on !== (side === 'foe' ? 'foe' : 'party')) continue;
      const level = state.foes[i].levels[name];
      sum += (perLevel[key] ?? 0) * level + (mods[level]?.[key] ?? 0);
    }
  });
  return sum;
}

/**
 * 某一项合计变化了多少，键见 status-book.js 的 EXTRA_MODS 和 bonuses.js。
 * @param {string} [element] 写明了属性的状态，只对这种属性有用
 */
export function changeOf(fight, who, key, element) {
  let sum = levelChange(fight, who, key);
  for (const status of bodyOf(fight, who).statuses) {
    const share = kindOf(fight, status).mods?.[key];
    if (share && (!status.element || status.element === element)) sum += share * strengthOf(status);
  }
  return sum;
}

/** 减伤一共多少。 @param {boolean} [onlyElemental] 敌人无视全属性减伤时，只有对应属性的减伤有用 */
export function cutOf(fight, who, element, onlyElemental = false) {
  if (!onlyElemental) return changeOf(fight, who, 'cut', element);
  return bodyOf(fight, who).statuses
    .filter((status) => status.element === element)
    .reduce((sum, status) => sum + (kindOf(fight, status).mods?.cut ?? 0) * strengthOf(status), 0);
}

/** 战斗里的状态对伤害公式各项的影响。普通的「攻击 UP」算进通常攻刃那一项。 */
export function buffsOf(fight, who, element) {
  const totals = {};
  for (const key of Object.keys(BONUSES)) {
    const change = changeOf(fight, who, key, element) + (key === 'normal' ? changeOf(fight, who, 'attack', element) : 0);
    if (change !== 0) totals[key] = change;
  }
  return totals;
}

export function hpMaxOf(fight, who) {
  const fixed = findFlag(fight, who, 'maxHpFixed');
  if (fixed) return strengthOf(fixed);
  return Math.max(1, Math.round(specOf(fight, who).hp * (1 + changeOf(fight, who, 'hp') / 100)));
}
export const hpPercentOf = (fight, who) => (bodyOf(fight, who).hp / hpMaxOf(fight, who)) * 100;

/* ---------- 附加 ---------- */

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

/** 敌人回合里附加的状态，这回合结束时马上会减一回合，所以至少给两回合。 */
const turnsFor = ({ stage }, turns) => (turns !== null && stage === 'foe' ? Math.max(2, turns) : turns);

const amountOf = (who, { value }, kind) => {
  // 敌人的 HP 太多，掉血弱体是固定数值，写成百分比的不适用。
  if (who.side === 'foe' && kind.perTurn === 'damage') return value > 100 ? value : FOE_DRAIN;
  return value ?? kind.value;
};

/**
 * 附加一个状态。已经有同样的状态时：能叠的加一级，不能叠的留下强的那个。
 * @param {Who} who
 * @param {object} effect 见 effects.js 的 status
 * @param {Who} by
 * @returns {boolean} 有没有附加上
 */
export function attach(fight, who, effect, by) {
  const { status: id, element, stack, fixed, tied } = effect;
  const kind = fight.setup.statuses[id];
  const blocked = blockedBy(fight, who, kind, effect, by);
  pop(fight, who, { kind: 'status', text: kind.label, side: kind.side, ...(blocked && { blocked }) });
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
    level: 1,
    turns: turnsFor(fight, effect.turns === undefined ? kind.turns : effect.turns),
    uses: effect.uses ?? kind.uses ?? null,
    ...(element && { element }),
    ...(fixed && { fixed }),
    ...(tied && { tied }),
  };
  const current = body.statuses.find((status) => status.id === id && status.element === element);
  const hpMax = hpMaxOf(fight, who);
  if (!current) body.statuses.push(added);
  else if (stack) Object.assign(current, { level: Math.min(stack, current.level + 1), turns: added.turns, uses: added.uses });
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

/** 强化缩短几回合。 */
export function shorten(fight, who, turns) {
  for (const status of statusesOn(fight, who, 'good')) if (status.turns !== null && !status.fixed) status.turns -= turns;
  drop(fight, who, (status) => status.turns !== null && status.turns <= 0);
}

/** 过了一回合。返回这回合到期的状态。 */
export function tick(fight, who) {
  const { statuses } = bodyOf(fight, who);
  const ended = statuses.filter(({ turns }) => turns === 1);
  for (const status of statuses) if (status.turns !== null) status.turns -= 1;
  drop(fight, who, (status) => ended.includes(status));
  return ended;
}
