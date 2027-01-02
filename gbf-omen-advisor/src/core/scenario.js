/**
 * 从战斗回放（接口返回的 `scenario` 指令列表）统计我方这一次行动打出了什么。
 */
import { addContribution, createContribution } from './contribution.js';
import { findStatuses } from './statuses.js';

/** 伤害条目的 miss 字段：1 未命中，4 被回避；2、3 是弱体被抵抗 / 无效。 */
const DODGED = 4;
const MISSED = new Set([1, DODGED]);
export const isMissed = (raw) => MISSED.has(Number(raw?.miss));
export const isDodged = (raw) => Number(raw?.miss) === DODGED;
/** 这一下打出多少，没打中是 0。 */
export const valueOf = (raw) => (isMissed(raw) ? 0 : Number(raw?.value ?? raw?.split?.join?.('') ?? 0) || 0);
/** 状态提示的 type：1、7 是强化（金色字），其余按弱体处理。 */
const BUFF_MESSAGE_TYPES = new Set([1, 7]);

/** 服务器的列表有时是数组，有时是以下标为键的对象，下面两个函数对两种都适用。 */
export function toEntries(collection) {
  return Object.entries(collection ?? {}).map(([key, value]) => [Number(key), value]);
}

export function toList(collection) {
  return Object.values(collection ?? {});
}

/** 奥义和召唤的伤害藏在 `list[].damage[]` 里。 */
export function nestedHits(entry) {
  return toList(entry.list).flatMap((part) => toList(part?.damage));
}

/** 一条指令打在敌人身上的每一下。 */
export function hitsOnBosses(entry) {
  switch (entry.cmd) {
    case 'attack':
      return entry.from === 'player' ? toList(entry.damage).flatMap(toList) : [];
    case 'damage':
    case 'loop_damage':
      return entry.to === 'boss' ? toList(entry.list).flat() : [];
    case 'special':
    case 'special_npc':
    case 'summon':
      return nestedHits(entry);
    default:
      return [];
  }
}

function toHit(raw, source, commandColor) {
  if (isMissed(raw)) return null;
  const value = Number(raw.value ?? raw.split?.join?.(''));
  if (!(value > 0)) return null;
  const element = raw.attr ?? raw.color ?? commandColor;
  if (element === undefined || element === null || element === '') return { value, source };
  const plain = Number(element) === 0;
  return { value, source, element: Number(element), ...(plain && { plain }) };
}

/** 按敌人位置分别累计，返回时再挑出需要的那一个。 */
class TargetedContributions {
  shared = createContribution();
  byBoss = new Map();

  boss(pos) {
    if (!this.byBoss.has(pos)) this.byBoss.set(pos, createContribution());
    return this.byBoss.get(pos);
  }

  addHits(rawHits, source, commandColor, extra) {
    for (const raw of rawHits) {
      const hit = raw && toHit(raw, source, commandColor);
      if (hit) this.boss(Number(raw.pos ?? 0)).hits.push({ ...hit, ...extra });
    }
  }

  /** 把另一份并进来。 */
  absorb({ shared, byBoss }) {
    addContribution(this.shared, shared);
    for (const [pos, dealt] of byBoss) addContribution(this.boss(pos), dealt);
  }

  /** 合并成针对某个敌人的贡献。 */
  toward(pos) {
    const total = addContribution(createContribution(), this.shared);
    const targeted = this.byBoss.get(pos);
    return targeted ? addContribution(total, targeted) : total;
  }

  /** 受到推进最多的敌人位置，用来记录技能的单体效果。 */
  mainTarget() {
    const weight = ({ hits, debuffs, dispels }) => hits.length + debuffs + dispels;
    return [...this.byBoss].sort(([, a], [, b]) => weight(b) - weight(a))[0]?.[0] ?? 0;
  }
}

function countMessages(messages, contribution) {
  for (const message of toList(messages)) {
    if (Number(message?.miss) > 0) continue;
    if (message?.dispel !== undefined) {
      contribution.dispels += 1;
    } else if (!BUFF_MESSAGE_TYPES.has(Number(message?.type))) {
      contribution.debuffs += 1;
      for (const id of findStatuses(String(message?.text ?? ''))) {
        contribution.statuses[id] = (contribution.statuses[id] ?? 0) + 1;
      }
    }
  }
}

/**
 * 我方一轮普攻的开头：谁、连击几下。一轮可能拆成几条指令，第一条的编号是 0；反击、副手武器追加的不算。
 * @returns {{member: number, count: number}|null} member 是队伍下标；不是开头时是 null
 */
export function readSwing(entry) {
  if (entry.cmd !== 'attack' || entry.from !== 'player' || entry.companion_weapon_flag || entry.effect) return null;
  const swings = toEntries(entry.damage);
  return swings[0]?.[0] === 0 ? { member: Number(entry.num), count: Number(entry.total_attack_num ?? swings.length) } : null;
}

/** 从这条指令起轮到敌人行动。 */
export function isBossActing(entry) {
  return (entry.cmd === 'turn' && entry.mode === 'boss') || (entry.cmd === 'attack' && entry.from === 'boss') || entry.cmd === 'super';
}

const INITIAL_SOURCE = { ability: 'skill', summon: 'summon', fatalChain: 'chain' };

/**
 * 一个人在攻击阶段打出的东西。有「再攻击」时一回合会出手好几次，所以每次出手另外单独记一份。
 *
 * @typedef {object} Action 一次出手：普攻一轮，或者奥义一次
 * @property {boolean} isCharge  是不是奥义
 * @property {number} swings     普攻连击几下，奥义是 0
 * @property {number|null} charge 出手前的奥义槽，这次攻击里变过才知道
 * @property {TargetedContributions} dealt 包括由它触发的追加伤害
 */
class Actor {
  swings = 0;
  caCount = 0;
  dealt = new TargetedContributions();
  /** @type {Action[]} */
  actions = [];

  /** 开始一次出手。还没出手就触发的伤害算在第一次头上。 */
  begin(isCharge, swings, charge = null) {
    const dealt = new TargetedContributions();
    if (!this.hasActed) dealt.absorb(this.dealt);
    this.actions.push({ isCharge, swings, charge, dealt });
    if (isCharge) this.caCount += 1;
    else this.swings += swings;
  }

  get hasActed() {
    return this.actions.length > 0;
  }

  /** 要记账的地方：合计，和正在进行的这一次出手。 */
  get books() {
    const action = this.actions.at(-1);
    return action ? [this.dealt, action.dealt] : [this.dealt];
  }
}

/**
 * 一次行动打出了什么。攻击时还要分清是谁的功劳，好预测下一回合：
 * - 一个人出手之后触发的伤害，不管是谁的被动，都算在他这次出手里，因为他不出手就不会有；
 * - 奥义连锁和它触发的，合成一份；
 * - 敌人身上的状态触发的、敌人行动之后才打出的（回合结束时的被动、持续伤害、反击），每回合都差不多，另外算一份。
 *
 * @typedef {object} Tally
 * @property {TargetedContributions} total       推进预兆的部分，不含敌人行动之后的
 * @property {Map<number, Actor>} actors          以前排位置为键，攻击阶段里每个人各自的
 * @property {TargetedContributions} chainBurst
 * @property {TargetedContributions} aftermath
 * @property {boolean} hasEnemyTurn               攻击之后敌人行动了；中途就打完了的没有
 */

/**
 * @param {object[]} scenario
 * @param {'attack'|'ability'|'summon'|'fatalChain'|'other'} action 这次行动的种类
 * @returns {Tally}
 */
export function tallyScenario(scenario, action) {
  const total = new TargetedContributions();
  const chainBurst = new TargetedContributions();
  const aftermath = new TargetedContributions();
  const actors = new Map();
  const actorAt = (pos) => {
    if (!actors.has(pos)) actors.set(pos, new Actor());
    return actors.get(pos);
  };

  const isAttack = action === 'attack';
  // 攻击之后轮到敌人行动，预兆在这时结算，后面的伤害不再计入。
  const enemyTurn = isAttack ? scenario.findIndex(isBossActing) : -1;
  const hasEnemyTurn = enemyTurn >= 0;

  let source = INITIAL_SOURCE[action] ?? 'other';
  /** 正在出手的人；还没人出手就触发的，先算在触发的人头上。 */
  let actor = null;
  /** 奥义连锁、敌人身上的状态触发的，不算在谁头上，记在这里。 */
  let common = null;
  let swing = 0;
  /** 前排位置 → 奥义槽，变过的才有。 */
  const charges = new Map();
  /** 用技能或召唤时，第一条 `ability` 是它本身，后面的都是被动、反应之类顺带触发的。 */
  let abilities = 0;
  const booksNow = () => (common ? [common] : (actor?.books ?? []));
  const act = (pos) => {
    actor = actorAt(Number(pos));
    common = null;
  };
  const addHits = (rawHits, hitSource, commandColor, extra = {}) => {
    const isExtra = !isAttack && abilities > 1;
    total.addHits(rawHits, hitSource, commandColor, { ...(isExtra && { extra: true }), ...extra });
    for (const book of booksNow()) book.addHits(rawHits, hitSource, commandColor, extra);
  };
  const countActor = (key) => {
    total.shared[key] += 1;
    for (const book of actor.books) book.shared[key] += 1;
  };

  for (const entry of hasEnemyTurn ? scenario.slice(0, enemyTurn) : scenario) {
    switch (entry.cmd) {
      case 'attack': {
        if (entry.from !== 'player') break;
        const swings = toEntries(entry.damage);
        act(entry.pos);
        // 一次连击可能拆成几条指令，每条只带自己是第几击，所以第一击才算开始出手。
        const isBeginning = swings[0]?.[0] === 0 && !entry.companion_weapon_flag;
        const count = Number(entry.total_attack_num ?? swings.length);
        if (isBeginning) actor.begin(false, count, charges.get(Number(entry.pos)));
        for (const [, hits] of swings) {
          // 同一击里有攻击本身和追击，编上号才分得出哪些是一起的。
          swing += 1;
          addHits(toList(hits), 'attack', entry.color, entry.companion_weapon_flag ? {} : { swing });
        }
        source = 'other';
        if (isBeginning) {
          countActor('attackAction');
          if (count >= 3) countActor('ta');
        }
        break;
      }
      case 'special':
      case 'special_npc':
        act(entry.pos);
        if (!entry.is_summon) actor.begin(true, 0, charges.get(Number(entry.pos)));
        addHits(nestedHits(entry), 'ca', entry.color);
        source = 'other';
        if (!entry.is_summon) {
          countActor('caCount');
          countActor('attackAction');
        }
        break;
      case 'chain_cutin':
        common = chainBurst;
        total.shared.chainBurst += 1;
        chainBurst.shared.chainBurst += 1;
        source = 'chain';
        break;
      case 'ability':
        abilities += 1;
        if (entry.to === 'boss') {
          // 敌人身上的状态被触发了，不是谁打的。
          if (isAttack) {
            common = aftermath;
            source = 'other';
          }
          break;
        }
        source = 'skill';
        if (isAttack && entry.pos !== undefined && !common && !actor?.hasActed) actor = actorAt(Number(entry.pos));
        break;
      case 'summon':
        addHits(nestedHits(entry), 'summon', entry.color);
        source = 'summon';
        break;
      case 'damage':
      case 'loop_damage':
        addHits(hitsOnBosses(entry), source, entry.color);
        break;
      case 'message':
        for (const [pos, messages] of toEntries(entry.data?.boss)) {
          countMessages(messages, total.boss(pos));
          for (const book of booksNow()) countMessages(messages, book.boss(pos));
        }
        break;
      case 'heal':
        if (entry.to === 'player') total.shared.heal += 1;
        break;
      case 'recast':
        if (entry.to === 'player') charges.set(Number(entry.pos), Number(entry.value));
        break;
    }
  }
  if (hasEnemyTurn) for (const entry of scenario.slice(enemyTurn)) aftermath.addHits(hitsOnBosses(entry), 'other', entry.color);
  return { total, actors, chainBurst, aftermath, hasEnemyTurn };
}
