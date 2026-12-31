/**
 * 执行效果：技能、奥义、召唤、被动、敌人的特殊技和机制都从这里走。有哪些效果见 ../effects.js。
 */
import { ALL } from '../effects.js';
import { RANDOM_BAD, RANDOM_GOOD } from '../status-book.js';
import { aimAt, hurtFoe, landSkill } from './deal.js';
import { ally, backline, bodyOf, foe, frontline, isLucky, livingFoes, pop, specOf, targetFoe } from './fight.js';
import { changeLevel, isInLevel } from './levels.js';
import { cancelOmen, ctMaxOf } from './omens.js';
import { attach, changeOf, clear, drop, hasFlag, hpMaxOf, hpPercentOf, shorten } from './statuses.js';
import { attackPower, hurtAlly, knockDown, loseHp } from './suffer.js';

/** @typedef {import('./fight.js').Who} Who */

/**
 * @typedef {object} Context 效果是在什么情况下发动的
 * @property {number} [to]     玩家选择的队员
 * @property {Map<number, number>} [struck] 这次被打中的队员 → 挨了几下
 * @property {'skill'|'summon'|'ca'|'other'} [source] 伤害算哪一种来源
 */

/* ---------- 条件和对象 ---------- */

const hasStatus = (fight, who, id) => bodyOf(fight, who).statuses.some((status) => status.id === id);

/** @param {Who} by 谁的效果 */
export function holds(fight, by, { hpBelow = 100, hpAbove = 0, status, foeStatus, level, every = 1, from = 1, chance = 100 } = {}) {
  const enemy = by.side === 'foe' ? by.index : targetFoe(fight);
  const { turn } = fight.state;
  const hp = Math.ceil(hpPercentOf(fight, by));
  return (
    hp <= hpBelow &&
    hp >= hpAbove &&
    (!status || hasStatus(fight, by, status)) &&
    (!foeStatus || hasStatus(fight, foe(enemy), foeStatus)) &&
    (!level || isInLevel(fight, enemy, level)) &&
    turn >= from &&
    turn % every === 0 &&
    (chance >= 100 || isLucky(fight, chance))
  );
}

const byHp = (fight, sign) => (a, b) => sign * (hpPercentOf(fight, ally(a)) - hpPercentOf(fight, ally(b)));

function pickSeveral(fight, items, count) {
  const left = [...items];
  return Array.from({ length: Math.min(count, items.length) }, () => left.splice(Math.floor(fight.random() * left.length), 1)[0]);
}

/** 队员里的对象。 */
function alliesFor(fight, by, target, people, { to, struck }) {
  const front = frontline(fight);
  const self = by.side === 'ally' ? [by.index] : [];
  switch (target) {
    case 'self':
      return self;
    case 'party':
      return front;
    case 'others':
      return front.filter((index) => index !== by.index);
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
function targetsOf(fight, by, { target, people = 1, when }, context) {
  if (target === 'foes') return livingFoes(fight).map(foe);
  if (target === 'foe' || (target === 'self' && by.side === 'foe')) return [foe(by.side === 'foe' ? by.index : targetFoe(fight))].filter((who) => bodyOf(fight, who).hp > 0);
  return alliesFor(fight, by, target, people, context)
    .map(ally)
    .filter((who) => bodyOf(fight, who).hp > 0 && (when?.targetHpBelow === undefined || hpPercentOf(fight, who) <= when.targetHpBelow));
}

/* ---------- 各种效果 ---------- */

/** 不看攻击力的伤害：固定数值、最大或当前 HP 的百分比。都没写就是 null。 */
function fixedDamage(fight, who, { amount, maxHp, currentHp }) {
  if (amount !== undefined) return amount;
  if (maxHp !== undefined) return (hpMaxOf(fight, who) * maxHp) / 100;
  return currentHp === undefined ? null : (bodyOf(fight, who).hp * currentHp) / 100;
}

function damage(fight, by, effect, target, { source = 'skill' }) {
  const { element, plain, hits } = effect;
  const own = by.side === 'ally' ? specOf(fight, by).element : 'none';
  for (let i = 0; i < hits; i += 1) {
    const amount = fixedDamage(fight, target, effect);
    if (target.side === 'foe') {
      if (amount === null) return landSkill(fight, aimAt(fight, by.index, target.index, { element, plain }), effect, { source, plain });
      hurtFoe(fight, target.index, amount, { source: by.side === 'ally' ? source : 'other', element: plain ? 'none' : (element ?? own), by: by.side === 'ally' ? by.index : null, plain });
    } else if (by.side === 'ally') loseHp(fight, target.index, amount ?? 0);
    else {
      const hit = { from: by.index, element: plain ? 'none' : (element ?? specOf(fight, by).element) };
      hurtAlly(fight, target.index, amount === null ? { ...hit, amount: (attackPower(fight, by.index) * (effect.multiplier ?? 100)) / 100 } : { ...hit, amount, isFixed: true });
    }
  }
}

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

/** 奥义槽增减。 */
export function gainCharge(fight, unit, amount) {
  const who = ally(unit);
  if (amount > 0 && hasFlag(fight, who, 'noCharge')) return;
  const body = bodyOf(fight, who);
  body.charge = Math.min(specOf(fight, who).chargeMax, Math.max(0, body.charge + amount));
}

const RUN = {
  damage,
  status: (fight, by, effect, target) => attach(fight, target, effect, by),
  randomStatus(fight, by, { side, count, turns, fixed }, target) {
    const book = side === 'good' ? RANDOM_GOOD : RANDOM_BAD;
    for (const status of pickSeveral(fight, book, count)) attach(fight, target, { status, turns, fixed }, by);
  },
  heal(fight, by, { percent, cap = Infinity, amount }, target) {
    heal(fight, target, amount ?? Math.min(cap, (hpMaxOf(fight, target) * (percent ?? 0)) / 100));
  },
  charge(fight, by, { amount }, { index }) {
    gainCharge(fight, index, amount);
    pop(fight, ally(index), { kind: 'charge', value: amount });
  },
  recast(fight, by, { amount }, target) {
    const body = bodyOf(fight, target);
    body.recasts = body.recasts.map((turns) => (amount <= -ALL ? 0 : Math.max(0, turns + amount)));
    pop(fight, target, { kind: 'text', text: `技能间隔 ${amount <= -ALL ? '清零' : amount > 0 ? `+${amount}` : amount}` });
  },
  dispel(fight, by, { count }, target) {
    const removed = clear(fight, target, 'good', count);
    if (removed === null || target.side !== 'foe' || by.side !== 'ally') return;
    // 预兆的「驱散」按能消除几个算，敌人身上没有强化也算数。
    fight.books[target.index].dispels += count >= ALL ? Math.max(1, removed) : count;
  },
  cleanse: (fight, by, { count }, target) => clear(fight, target, 'bad', count),
  shorten: (fight, by, { turns, perHit }, target, { struck }) => shorten(fight, target, turns * (perHit ? (struck?.get(target.index) ?? 1) : 1)),
  attack: (fight, by, effect, { index }) => fight.queue.push({ do: 'attack', unit: index }),
  cast: (fight, by, { skill }, { index }) => fight.queue.push({ do: 'cast', unit: index, skill: skill - 1 }),
  ct(fight, by, { amount }, target) {
    if (target.side !== 'foe') return;
    const body = bodyOf(fight, target);
    body.ct = Math.min(ctMaxOf(fight, target.index) ?? 0, Math.max(0, body.ct + amount));
    pop(fight, target, { kind: 'text', text: `CT ${amount > 0 ? '+' : ''}${amount >= ALL ? '满' : amount}` });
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
  gauge(fight, by, { amount }) {
    const { state } = fight;
    state.chainGauge = Math.min(100, Math.max(0, state.chainGauge + amount));
  },
  summonRecast({ state, setup }, by, { amount }) {
    state.summons.forEach((summon, i) => {
      summon.recast = Math.max(0, amount >= ALL ? Math.max(summon.recast, setup.summons[i].call.recast ?? 0) : summon.recast + amount);
    });
  },
  level: (fight, by, { name, amount, set }) => changeLevel(fight, by.side === 'foe' ? by.index : targetFoe(fight), name, { amount, set }),
  shuffle(fight) {
    fight.state.front = pickSeveral(fight, fight.state.front, fight.state.front.length);
  },
  repeat: ({ state }, by, { turns, effects }) => state.repeats.push({ by, turns, effects }),
  cancelOmen: (fight) => cancelOmen(fight, targetFoe(fight)),
  note: (fight, by, { text }) => pop(fight, by, { kind: 'note', text }),
};

/** 倒下的队员复活。不在前排的，之后会去填空位。 */
function revive(fight, { percent, people = 1 }) {
  const fallen = fight.state.units.flatMap(({ hp }, index) => (hp <= 0 ? [index] : []));
  for (const index of fallen.slice(0, people)) {
    bodyOf(fight, ally(index)).hp = Math.ceil((hpMaxOf(fight, ally(index)) * percent) / 100);
    pop(fight, ally(index), { kind: 'text', text: '复活', tone: 'good' });
  }
}

/**
 * @param {Who} by 谁的效果。敌人的效果里 self、foe 都是它自己，party 是玩家的队伍
 * @param {object[]} effects
 * @param {Context} [context]
 */
export function runEffects(fight, by, effects, context = {}) {
  let healed = false;
  for (const effect of effects) {
    if (!holds(fight, by, effect.when)) continue;
    if (effect.type === 'revive') revive(fight, effect);
    else if (RUN_ONCE[effect.type]) RUN_ONCE[effect.type](fight, by, effect);
    else for (const target of targetsOf(fight, by, effect, context)) RUN[effect.type](fight, by, effect, target, context);
    healed ||= effect.type === 'heal' && by.side === 'ally';
  }
  if (healed) for (const index of livingFoes(fight)) fight.books[index].heal += 1;
}

