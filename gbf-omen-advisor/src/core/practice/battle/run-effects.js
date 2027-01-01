/**
 * 执行效果：技能、奥义、召唤、被动、敌人的特殊技和机制都从这里走。有哪些效果见 ../effects.js。
 */
import { ALL } from '../effects.js';
import { RANDOM_BAD, RANDOM_GOOD } from '../status-book.js';
import { aimAt, hurtFoe, landSkill } from './deal.js';
import { ally, backline, bodyOf, foe, frontline, livingFoes, pop, specOf, targetFoe } from './fight.js';
import { fillCharge, gainChainGauge, gainCharge } from './gauges.js';
import { changeLevel } from './levels.js';
import { cancelOmen, ctMaxOf } from './omens.js';
import { attach, clear, drop, extend, lower, shorten, useBoosts } from './statuses.js';
import { attackPower, hurtAlly, knockDown, loseHp } from './suffer.js';
import { changeOf, hasFlag, holds, hpMaxOf, hpPercentOf, isAmong, levelIn, statusesOn } from './values.js';

/** @typedef {import('./fight.js').Who} Who */

/**
 * @typedef {object} Context 效果是在什么情况下发动的
 * @property {number} [to]     玩家选择的队员
 * @property {Map<number, number>} [struck] 这次被打中的队员 → 挨了几下
 * @property {'skill'|'summon'|'ca'|'other'} [source] 伤害算哪一种来源
 * @property {number} [skill]  正在用的是第几个技能，从 0 数
 * @property {number} [cast]   第几次用这个技能
 * @property {number} [charge] 放奥义之前的奥义槽
 * @property {number} [dealt]  到这里为止打了多少伤害，执行的时候累加
 * @property {import('./statuses.js').Origin} [from] 从哪里来的，同名的状态按这个分开算
 * @property {{last?: boolean, dispel?: boolean}} [outcome] 对敌人做的事成功没有，执行的时候记下来，见 conditions.js 的 success
 * @property {Set<string>} [paid] 已经付过的代价，执行的时候记下来
 */

/* ---------- 对象 ---------- */

const byHp = (fight, sign) => (a, b) => sign * (hpPercentOf(fight, ally(a)) - hpPercentOf(fight, ally(b)));

function pickSeveral(fight, items, count) {
  const left = [...items];
  return Array.from({ length: Math.min(count, items.length) }, () => left.splice(Math.floor(fight.random() * left.length), 1)[0]);
}

/** 站在旁边的队员，steps 是往后数几个；最后一个的后一位是第一个。 */
function neighbours(front, self, steps) {
  const at = front.indexOf(self);
  const near = steps.map((step) => front[(at + step + front.length) % front.length]);
  return at < 0 ? [] : [...new Set(near)].filter((index) => index !== self);
}

/** 队员里的对象。 */
function alliesFor(fight, by, { target, people = 1, among }, { to, struck }) {
  const front = frontline(fight).filter((index) => isAmong(fight, ally(index), among));
  const self = by.side === 'ally' ? [by.index] : [];
  switch (target) {
    case 'self':
      return self;
    case 'party':
      return front;
    case 'others':
      return front.filter((index) => index !== by.index);
    case 'next':
      return neighbours(frontline(fight), by.index, [1]);
    case 'beside':
      return neighbours(frontline(fight), by.index, [-1, 1]);
    case 'ally':
      return to === undefined ? self : [to];
    case 'lowestHp':
      return [...front].sort(byHp(fight, 1)).slice(0, people);
    case 'highestHp':
      return [...front].sort(byHp(fight, -1)).slice(0, people);
    case 'leader':
      return front.filter((index) => fight.setup.units[index].leader);
    case 'random':
      return pickSeveral(fight, front, people);
    case 'hit':
      return struck ? [...struck.keys()] : front;
    case 'back':
      return backline(fight);
    default:
      return [...front, ...backline(fight)];
  }
}

/** @returns {Who[]} */
function targetsOf(fight, by, effect, context) {
  const { target, among, when } = effect;
  const isMeant = (who) => bodyOf(fight, who).hp > 0 && isAmong(fight, who, among);
  if (target === 'foes') return livingFoes(fight).map(foe).filter(isMeant);
  if (target === 'foe' || (target === 'self' && by.side === 'foe')) return [foe(by.side === 'foe' ? by.index : targetFoe(fight))].filter(isMeant);
  return alliesFor(fight, by, effect, context)
    .map(ally)
    .filter((who) => isMeant(who) && (when?.targetHpBelow === undefined || hpPercentOf(fight, who) <= when.targetHpBelow));
}

/* ---------- 伤害 ---------- */

/** 满不满足条件。条件里写了要消耗状态的，满足时消耗掉；同一次行动里几处写着同样的代价，只付一次。 */
function settled(fight, by, when, context) {
  const { spend, ...rest } = when ?? {};
  const cost = spend && JSON.stringify(spend);
  const paid = (context.paid ??= new Set());
  if (cost && paid.has(cost)) return holds(fight, by, rest, context);
  if (!holds(fight, by, when, context)) return false;
  if (spend) {
    lower(fight, by, spend);
    paid.add(cost);
  }
  return true;
}

/** 有条件变强的伤害，后面的条件优先；再按级数、弱体个数增加。 */
export function poweredUp(fight, by, { variants = [], grow, ...effect }, context) {
  const power = { ...effect };
  for (const { when, ...change } of variants) if (settled(fight, by, when, context)) Object.assign(power, change);
  if (!grow) return power;
  if (grow.count === 'casts') {
    power.hits = Math.max(power.hits, Math.min(grow.hits, power.hits + Math.max(1, context.cast ?? 1) - 1));
    return power;
  }
  const enemy = foe(targetFoe(fight));
  const count = grow.count === 'debuffs' ? statusesOn(fight, enemy, 'bad').length : grow.count === 'buffs' ? statusesOn(fight, by, 'good').length : levelIn(fight, grow.foe ? enemy : by, grow);
  if (grow.hits) power.hits = Math.max(1, Math.min(grow.hits, count));
  else power.multiplier *= Math.max(1, Math.min(grow.times, count));
  return power;
}

/** 不看攻击力的伤害：固定数值、最大或当前 HP 的百分比（写了 cap 时不会超过它）。都没写就是 null。 */
function fixedDamage(fight, who, { amount, maxHp, currentHp, cap = Infinity }) {
  if (amount !== undefined) return amount;
  if (maxHp !== undefined) return Math.min(cap, (hpMaxOf(fight, who) * maxHp) / 100);
  return currentHp === undefined ? null : Math.min(cap, (bodyOf(fight, who).hp * currentHp) / 100);
}

function damage(fight, by, effect, target, context) {
  const { source = 'skill' } = context;
  const power = by.side === 'ally' && target.side === 'foe' ? poweredUp(fight, by, effect, context) : effect;
  const { element, plain, hits } = power;
  const own = by.side === 'ally' ? specOf(fight, by).element : 'none';
  if (by.side === 'ally' && target.side === 'foe' && fixedDamage(fight, target, power) === null) {
    // 被动和召唤的伤害不会用掉「1 次」的强化。
    if (context.source === 'skill' || context.source === 'ca') useBoosts(fight, by, source);
    context.dealt += landSkill(fight, aimAt(fight, by.index, target.index, { element, plain }), power, { source, plain });
    return;
  }
  for (let i = 0; i < hits; i += 1) {
    const amount = fixedDamage(fight, target, power);
    if (target.side === 'foe') {
      context.dealt += hurtFoe(fight, target.index, amount, { source: by.side === 'ally' ? source : 'other', element: plain ? 'none' : (element ?? own), by: by.side === 'ally' ? by.index : null, plain });
    } else if (by.side === 'ally') loseHp(fight, target.index, amount ?? 0);
    else {
      const hit = { from: by.index, element: plain ? 'none' : (element ?? specOf(fight, by).element) };
      hurtAlly(fight, target.index, amount === null ? { ...hit, amount: (attackPower(fight, by.index) * (power.multiplier ?? 100)) / 100 } : { ...hit, amount, isFixed: true });
    }
  }
}

/* ---------- 其他效果 ---------- */

export function heal(fight, who, amount) {
  const body = bodyOf(fight, who);
  const value = Math.floor(amount * Math.max(0, 1 + changeOf(fight, who, 'healing') / 100));
  if (hasFlag(fight, who, 'undead')) {
    loseHp(fight, who.index, value, { note: '不死族' });
    return;
  }
  if (hasFlag(fight, who, 'noHeal')) {
    pop(fight, who, { kind: 'text', text: '不能回复' });
    return;
  }
  body.hp = Math.min(hpMaxOf(fight, who), body.hp + value);
  pop(fight, who, { kind: 'heal', value });
}

const RUN = {
  damage,
  status: (fight, by, effect, target, { from }) => attach(fight, target, effect, by, from),
  randomStatus(fight, by, { side, count, turns, fixed }, target, { from }) {
    const book = side === 'good' ? RANDOM_GOOD : RANDOM_BAD;
    for (const status of pickSeveral(fight, book, count)) attach(fight, target, { status, turns, fixed }, by, from);
  },
  heal(fight, by, { percent = 0, cap = Infinity, amount, ofDealt }, target, { dealt }) {
    const most = cap * (1 + changeOf(fight, by, 'healingCap') / 100);
    heal(fight, target, amount ?? Math.min(most, ofDealt === undefined ? (hpMaxOf(fight, target) * percent) / 100 : (dealt * ofDealt) / 100));
  },
  charge(fight, by, { amount, fixed, exact }, { index }) {
    pop(fight, ally(index), { kind: 'charge', value: fixed ? fillCharge(fight, index, amount) : gainCharge(fight, index, amount, { exact }) });
  },
  /** skill 是只管第几个技能，kind 是只管哪一类，others 是不算正在用的这一个，random 是随机挑一个。 */
  recast(fight, by, { amount, skill, kind, others, random }, target, context) {
    const body = bodyOf(fight, target);
    const { skills } = specOf(fight, target);
    const inUse = others && target.index === by.index ? context.skill : undefined;
    const meant = skills.flatMap(({ type }, i) => ((skill === undefined || i === skill - 1) && (kind === undefined || type === kind) && i !== inUse ? [i] : []));
    const chosen = random ? pickSeveral(fight, meant, 1) : meant;
    body.recasts = body.recasts.map((turns, i) => (chosen.includes(i) ? (amount <= -ALL ? 0 : Math.max(0, turns + amount)) : turns));
    const name = skill === undefined && !random ? '技能' : `「${skills[chosen[0]]?.name}」`;
    pop(fight, target, { kind: 'text', text: `${name}间隔 ${amount <= -ALL ? '清零' : amount > 0 ? `+${amount}` : amount}` });
  },
  /** @returns {boolean} 有没有真的消除强化 */
  dispel(fight, by, { count }, target) {
    const removed = clear(fight, target, 'good', count);
    // 预兆的「驱散」按能消除几个算，敌人身上没有强化也算数。
    if (removed !== null && target.side === 'foe' && by.side === 'ally') fight.books[target.index].dispels += count >= ALL ? Math.max(1, removed) : count;
    return removed > 0;
  },
  cleanse: (fight, by, { count }, target) => clear(fight, target, 'bad', count),
  shorten: (fight, by, { turns, perHit }, target, { struck }) => shorten(fight, target, turns * (perHit ? (struck?.get(target.index) ?? 1) : 1)),
  extend(fight, by, { turns, status, side, longOnly }, target) {
    extend(fight, target, turns, (own) => (status ? own.id === status : !side || fight.setup.statuses[own.id].side === side) && !(longOnly && own.turns === 1));
  },
  spend: (fight, by, effect, target) => lower(fight, target, effect),
  attack: (fight, by, effect, { index }) => fight.queue.push({ do: 'attack', unit: index }),
  cast: (fight, by, { skill }, { index }) => fight.queue.push({ do: 'cast', unit: index, skill: skill - 1 }),
  /** @returns {boolean} CT 有没有变 */
  ct(fight, by, { amount }, target) {
    if (target.side !== 'foe') return false;
    const body = bodyOf(fight, target);
    const before = body.ct;
    body.ct = Math.min(ctMaxOf(fight, target.index) ?? 0, Math.max(0, before + amount));
    pop(fight, target, { kind: 'text', text: `CT ${amount > 0 ? '+' : ''}${amount >= ALL ? '满' : amount}` });
    return body.ct !== before;
  },
  down: (fight, by, effect, { index }) => knockDown(fight, index),
  retreat(fight, by, effect, { index }) {
    const [next] = backline(fight);
    const slot = fight.state.front.indexOf(index);
    if (next === undefined || slot < 0) return;
    fight.state.front[slot] = next;
    pop(fight, ally(index), { kind: 'text', text: '换下场' });
  },
  remove: (fight, by, { status }, target) => drop(fight, target, ({ id }) => id === status),
};

/** 和对象无关的效果。 */
const RUN_ONCE = {
  gauge: (fight, by, { amount }) => gainChainGauge(fight, amount),
  summonRecast({ state, setup }, by, { amount }) {
    state.summons.forEach((summon, i) => {
      summon.recast = Math.max(0, amount >= ALL ? Math.max(summon.recast, setup.summons[i].call.recast ?? 0) : summon.recast + amount);
    });
  },
  level: (fight, by, { name, amount, set }) => changeLevel(fight, by.side === 'foe' ? by.index : targetFoe(fight), name, { amount, set }),
  shuffle(fight) {
    fight.state.front = pickSeveral(fight, fight.state.front, fight.state.front.length);
  },
  repeat: ({ state }, by, { turns, effects }, { from }) => state.repeats.push({ by, turns, effects, ...(from && { from }) }),
  cancelOmen: (fight) => cancelOmen(fight, targetFoe(fight)),
  potion({ state }, by, { kind, count }) {
    state.potions[kind] += count;
  },
  note: (fight, by, { text }) => pop(fight, by, { kind: 'note', text }),
  modeCut: (fight, by) => pop(fight, by, { kind: 'note', text: '削减敌人的 OD 槽' }),
  revive,
  // 只是说明文字，不用做什么。
  remark: () => {},
  auto: () => {},
};

/** 倒下的队员复活。不在前排的，之后会去填空位。 */
function revive(fight, by, { percent, people = 1 }) {
  const fallen = fight.state.units.flatMap(({ hp }, index) => (hp <= 0 ? [index] : []));
  for (const index of fallen.slice(0, people)) {
    bodyOf(fight, ally(index)).hp = Math.ceil((hpMaxOf(fight, ally(index)) * percent) / 100);
    pop(fight, ally(index), { kind: 'text', text: '复活', tone: 'good' });
  }
}

/** 对敌人做、可能不成功的事，成功没有要记下来：后面也许写着「成功时……」。 */
const CAN_FAIL = new Set(['status', 'ct', 'dispel']);

/** @returns {boolean} 有没有回复 HP */
function runAll(fight, by, effects, context) {
  let healed = false;
  effects.forEach((effect, i) => {
    const { type, when } = effect;
    if (when?.text !== undefined) pop(fight, by, { kind: 'note', text: `没法判断的条件：${when.text}` });
    if (!settled(fight, by, when, context)) return;
    if (type === 'group') healed = runAll(fight, by, effect.effects, context) || healed;
    else if (type === 'oneOf') healed = runAll(fight, by, pickSeveral(fight, effect.effects, effect.count ?? 1), context) || healed;
    else if (type === 'encore') for (let n = 0; n < effect.times; n += 1) healed = runAll(fight, by, effects.slice(0, i), context) || healed;
    else if (RUN_ONCE[type]) RUN_ONCE[type](fight, by, effect, context);
    else {
      const results = targetsOf(fight, by, effect, context).map((target) => RUN[type](fight, by, effect, target, context));
      if (CAN_FAIL.has(type) && effect.target.startsWith('foe')) Object.assign(context.outcome, { last: results.includes(true), ...(type === 'dispel' && { dispel: results.includes(true) }) });
    }
    healed ||= type === 'heal';
  });
  return healed;
}

/**
 * @param {Who} by 谁的效果。敌人的效果里 self、foe 都是它自己，party 是玩家的队伍
 * @param {object[]} effects
 * @param {Context} [context]
 * @returns {number} 对敌人打了多少伤害
 */
export function runEffects(fight, by, effects, context = {}) {
  const moment = { dealt: 0, outcome: {}, ...context };
  const healed = runAll(fight, by, effects, moment);
  if (healed && by.side === 'ally') for (const index of livingFoes(fight)) fight.books[index].heal += 1;
  return moment.dealt;
}
