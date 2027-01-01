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

/** 用过的各算一次。 @param {Map<import('./fight.js').Status, Who>} used */
function settleUses(fight, used) {
  for (const [status, who] of used) useUp(fight, who, status);
  used.clear();
}

/** 写着「1 次」的回避、无敌、弱体无效：对方这次出手来几下都挡得住，出手结束才用掉。 */
export function useAfter(fight, who, status) {
  if (status.uses !== null) fight.shields.set(status, who);
}

/** 一次出手结束。 */
export const dropShields = (fight) => settleUses(fight, fight.shields);

/** 写着「1 次」的攻击强化，做了哪种攻击才算用掉。两边都没列的（攻击 UP、与伤提升……），打什么都算。 */
const MEANT_FOR = {
  attack: new Set(['da', 'ta', 'echo', 'thirdEcho', 'attackCap', 'attackAmplify', 'attackSupplement', 'sureDa', 'sureTa', 'flurry', 'attackAll', 'strips']),
  ca: new Set(['caDamage', 'caCap', 'caAmplify', 'caSupplement', 'caEcho']),
  skill: new Set(['skillDamage', 'skillCap', 'skillAmplify', 'skillSupplement']),
};
const MEANT_FOR_ANY = new Set(['attack', 'normal', 'magna', 'odious', 'ex', 'element', 'others', 'crit', 'cap', 'specialCap', 'amplify', 'supplement', 'critSupplement', 'critAmplify', 'strongAmplify']);

/**
 * 打之前记下用上了哪些「1 次」的强化。这次行动后面才附加的不算，留给下一次。
 * @param {'attack'|'ca'|'skill'} source
 */
export function useBoosts(fight, who, source) {
  for (const status of bodyOf(fight, who).statuses) {
    if (status.uses === null) continue;
    const { mods = {}, flags = [] } = fight.setup.statuses[status.id];
    if ([...Object.keys(mods), ...flags].some((key) => MEANT_FOR[source].has(key) || MEANT_FOR_ANY.has(key))) fight.boosts.set(status, who);
  }
}

/** 一次行动结束，用上了的各算一次。 */
export const spendBoosts = (fight) => settleUses(fight, fight.boosts);

/** 去掉符合条件的状态。最大 HP 变小之后，现在的 HP 不能超过它。 */
export function drop(fight, who, matches) {
  const body = bodyOf(fight, who);
  body.statuses = body.statuses.filter((status) => !matches(status));
  body.hp = Math.min(body.hp, hpMaxOf(fight, who));
}

/** 消耗几级，用光就消失。 */
export function lower(fight, who, { status: id, element, count }) {
  const [status] = bodyOf(fight, who).statuses.filter((other) => other.id === id && (!element || other.element === element)).sort((a, b) => b.level - a.level);
  if (!status) return;
  status.level -= count;
  if (status.level <= 0) drop(fight, who, (other) => other === status);
}

/** 受到了一次伤害：有的状态挨几下就消失。 */
export function wear(fight, who) {
  for (const status of bodyOf(fight, who).statuses) if (status.fragile) status.fragile -= 1;
  drop(fight, who, ({ fragile }) => fragile === 0);
}

/* ---------- 附加 ---------- */

/** 弱体打不打得中：(基础成功率 + 使用者的成功率加成) × (100% - 对方的耐性)。耐性到了 100%，什么都打不中。 */
function resists(fight, who, { rate = 100 }, by) {
  const resist = (specOf(fight, who).resist ?? 0) + changeOf(fight, who, 'resist');
  return !isLucky(fight, ((rate + changeOf(fight, by, 'success')) * (100 - resist)) / 100);
}

/** 被什么挡住了；没有被挡就是 null。 */
function blockedBy(fight, who, { side }, effect, by) {
  if (side === 'good') {
    const block = findFlag(fight, who, 'buffBlock');
    if (!block) return null;
    useUp(fight, who, block);
    return '强化无效';
  }
  // 自己这边附加的弱体是代价，总会附加上。
  if (by.side === who.side) return null;
  const veil = findFlag(fight, who, 'immune');
  if (veil) {
    useAfter(fight, who, veil);
    return '无效';
  }
  if (effect.fixed) return null;
  if (specOf(fight, who).immune?.includes(effect.status)) return '免疫';
  return resists(fight, who, effect, by) ? 'MISS' : null;
}

/** 持续几回合。按秒算的换成回合；敌人回合里附加的，这回合结束时马上会减一回合，所以至少给两回合。 */
function turnsFor({ stage, setup }, effect, kind) {
  const { turns, seconds } = effect;
  const lasts = turns === undefined && seconds ? Math.max(1, Math.round(seconds / setup.options.turnSeconds)) : turnsOf(effect, kind);
  return lasts !== null && stage === 'foe' ? Math.max(2, lasts) : lasts;
}

function amountOf(fight, who, { value, percent }, kind) {
  // 敌人的 HP 太多，掉血弱体是固定数值，写成百分比的不适用。
  if (who.side === 'foe' && kind.perTurn === 'damage') return value > 100 ? value : (kind.foeValue ?? FOE_DRAIN);
  // 「最大 HP 的 25%，最多 5000」的护盾，附加时就定好了。
  if (percent !== undefined && kind.flags?.includes('shield')) return Math.min(value, Math.floor((hpMaxOf(fight, who) * percent) / 100));
  return value ?? kind.value;
}

/** 数值以外还要记着的：几率的幅度、随 HP 变化的另一头、每一级的数值、按最大 HP 回复多少、反击几下。 */
function detailsOf({ amount, least, percent, hits, gain }, kind, value) {
  return {
    ...((amount ?? kind.amount) !== undefined && { amount: amount ?? kind.amount }),
    ...(kind.byHp && { least: least ?? (value * kind.least) / kind.value }),
    ...(kind.steps && { steps: kind.steps }),
    ...(percent !== undefined && { percent }),
    ...(hits !== undefined && { hits }),
    ...(gain !== undefined && { gain }),
  };
}

/** 没写加几级的，按各级的机会掷一次。 */
function rollLevel({ random }, odds) {
  let left = random() * 100;
  const index = odds.findIndex((chance) => (left -= chance) < 0);
  return index < 0 ? odds.length : index + 1;
}

/* ---------- 叠加 ---------- */

const TEAM_WIDE = new Set(['party', 'everyone', 'others']);
/**
 * 同名的数值状态在游戏里分成几「边」：不同边的加在一起，同一边的只留强的，「可叠加」的自己算一边。
 * 说明里写了是哪一边的（Stacking: Dual）照写的算；没写的按从哪里来的分，各种状态分法不一样：
 */
const LANES = {
  /** 技能、奥义、召唤、被动各算一边。 */
  kind: (effect, { kind }) => kind,
  /** 还要分是只给自己的，还是给队友的。 */
  self: ({ target }, { kind }) => (target === 'self' ? `${kind} self` : kind),
  /** 角色给的一边，召唤石给的一边。 */
  side: (effect, { kind }) => (kind === 'summon' ? kind : 'character'),
  /** 给一个人的一边，给全队的一边。 */
  reach: ({ target }) => (TEAM_WIDE.has(target) ? 'team' : 'single'),
  /** 每个技能、每个召唤石各算一边。 */
  source: (effect, { kind, name }) => `${kind} ${name}`,
  /** 只有「可叠加」的另算。 */
  single: () => 'single',
};

/** @typedef {{kind: 'skill'|'ca'|'summon'|'passive'|'foe', name: string}} Origin 效果从哪里来 */
/** @type {Origin} */
const SOMEWHERE = { kind: 'passive', name: '' };

/** 算在哪一边；同名的只能有一个时不写。「可叠加」的自己算一边，给一个人的和给全队的又分开。 */
function laneOf(effect, kind, by, from) {
  if (!kind.lanes) return undefined;
  if (effect.stack ?? kind.max) return `stack ${effect.lane ?? LANES.reach(effect)}`;
  if (kind.lanes === 'single') return 'single';
  return effect.lane ?? (by.side === 'foe' ? 'foe' : LANES[kind.lanes](effect, from));
}

/** 再叠几级，最多叠到这一次写的上限。各处每级的数值可以不一样：10% 的叠了两级，再来一级 5% 的，就是 25%。 */
function pileUp(current, added, most) {
  const before = strengthOf(current);
  const level = Math.max(current.level, Math.min(most, current.level + added.level));
  const total = before + Math.min(strengthOf(added), Math.max(0, (added.value ?? 0) * most - before));
  Object.assign(current, { level, turns: added.turns, uses: added.uses, ...(current.value !== added.value && { value: total / level }) });
}

/**
 * 附加一个状态。同一边已经有同样的状态时：能叠的加级，不能叠的留下强的那个。
 * @param {Who} who
 * @param {object} effect 见 effects.js 的 status
 * @param {Who} by
 * @param {Origin} [from]
 * @returns {boolean} 有没有附加上；「减速」是 CT 有没有真的减少
 */
export function attach(fight, who, effect, by, from = SOMEWHERE) {
  const { status: id, element, fixed, tied, fragile } = effect;
  const kind = fight.setup.statuses[id];
  const most = effect.stack ?? kind.max;
  const levels = effect.levels ?? (kind.odds ? rollLevel(fight, kind.odds) : 1);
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
    const before = body.ct;
    body.ct = Math.max(0, before - (effect.value ?? kind.value));
    return body.ct < before;
  }

  const value = amountOf(fight, who, effect, kind);
  const lane = laneOf(effect, kind, by, from);
  const added = {
    id,
    ...(value !== undefined && { value }),
    ...detailsOf(effect, kind, value),
    level: Math.min(most ?? Infinity, levels),
    turns: turnsFor(fight, effect, kind),
    uses: effect.uses ?? kind.uses ?? null,
    ...(element && { element }),
    ...(lane && { lane }),
    ...(fixed && { fixed }),
    ...(tied && { tied }),
    ...(fragile && { fragile }),
  };
  const at = body.statuses.findIndex((status) => status.id === id && status.element === element && status.lane === lane);
  const current = body.statuses[at];
  const hpMax = hpMaxOf(fight, who);
  if (!current) body.statuses.push(added);
  else if (most) pileUp(current, added, most);
  else if (Math.abs(strengthOf(added)) >= Math.abs(strengthOf(current))) body.statuses[at] = added;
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
