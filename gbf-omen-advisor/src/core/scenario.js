/**
 * 从战斗回放（接口返回的 `scenario` 指令列表）统计我方这一次行动打出了什么。
 */
import { addContribution, createContribution } from './contribution.js';
import { findStatuses } from './statuses.js';

/** 伤害条目的 miss 字段：1 未命中，4 被回避；2、3 是弱体被抵抗 / 无效。 */
const MISSED = new Set([1, 4]);
export const isMissed = (raw) => MISSED.has(Number(raw?.miss));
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

function isBossActing(entry) {
  return (entry.cmd === 'turn' && entry.mode === 'boss') || (entry.cmd === 'attack' && entry.from === 'boss') || entry.cmd === 'super';
}

const INITIAL_SOURCE = { ability: 'skill', summon: 'summon', fatalChain: 'chain' };

/**
 * 一个人在攻击阶段打出的东西。有「再攻击」时一回合会出手好几次，所以每次出手另外单独记一份。
 *
 * @typedef {object} Action 一次出手：普攻一轮，或者奥义一次
 * @property {boolean} isCharge  是不是奥义
 * @property {number} swings     普攻连击几下，奥义是 0
 * @property {TargetedContributions} dealt 包括由它触发的追加伤害
 */
class Actor {
  swings = 0;
  caCount = 0;
  dealt = new TargetedContributions();
  /** @type {Action[]} */
  actions = [];

  /** 开始一次出手。还没出手就触发的伤害算在第一次头上。 */
  begin(isCharge, swings) {
    const dealt = new TargetedContributions();
    if (this.actions.length === 0) dealt.absorb(this.dealt);
    this.actions.push({ isCharge, swings, dealt });
    if (isCharge) this.caCount += 1;
    else this.swings += swings;
  }

  /** 要记账的地方：合计，和正在进行的这一次出手。 */
  get books() {
    const action = this.actions.at(-1);
    return action ? [this.dealt, action.dealt] : [this.dealt];
  }
}

/**
 * @param {object[]} scenario
 * @param {'attack'|'ability'|'summon'|'fatalChain'|'other'} action 这次行动的种类
 * @returns {{
 *   total: TargetedContributions,
 *   actors: Map<number, Actor>,
 *   chainBurst: TargetedContributions,
 * }} actors 以前排位置为键，是攻击阶段里每个角色各自的贡献
 */
export function tallyScenario(scenario, action) {
  const total = new TargetedContributions();
  const chainBurst = new TargetedContributions();
  const actors = new Map();
  const actorAt = (pos) => {
    if (!actors.has(pos)) actors.set(pos, new Actor());
    return actors.get(pos);
  };

  let source = INITIAL_SOURCE[action] ?? 'other';
  let actor = null;
  let swing = 0;
  /** 用技能或召唤时，第一条 `ability` 是它本身，后面的都是被动、反应之类顺带触发的。 */
  let abilities = 0;
  const addHits = (rawHits, hitSource, commandColor, extra = {}) => {
    const isExtra = action !== 'attack' && abilities > 1;
    total.addHits(rawHits, hitSource, commandColor, { ...(isExtra && { extra: true }), ...extra });
    if (hitSource === 'chain') chainBurst.addHits(rawHits, hitSource, commandColor);
    else for (const book of actor?.books ?? []) book.addHits(rawHits, hitSource, commandColor, extra);
  };
  const countActor = (key) => {
    total.shared[key] += 1;
    for (const book of actor.books) book.shared[key] += 1;
  };

  for (const entry of scenario) {
    // 攻击之后轮到敌人行动，预兆在这时结算，后面的伤害不再计入。
    if (action === 'attack' && isBossActing(entry)) break;

    switch (entry.cmd) {
      case 'attack': {
        if (entry.from !== 'player') break;
        const swings = toEntries(entry.damage);
        actor = actorAt(Number(entry.pos));
        // 一次连击可能拆成几条指令，每条只带自己是第几击，所以第一击才算开始出手。
        const isBeginning = swings[0]?.[0] === 0 && !entry.companion_weapon_flag;
        const count = Number(entry.total_attack_num ?? swings.length);
        if (isBeginning) actor.begin(false, count);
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
        actor = actorAt(Number(entry.pos));
        if (!entry.is_summon) actor.begin(true, 0);
        addHits(nestedHits(entry), 'ca', entry.color);
        source = 'other';
        if (!entry.is_summon) {
          countActor('caCount');
          countActor('attackAction');
        }
        break;
      case 'chain_cutin':
        total.shared.chainBurst += 1;
        chainBurst.shared.chainBurst += 1;
        source = 'chain';
        actor = null;
        break;
      case 'ability':
        abilities += 1;
        if (entry.to === 'boss') {
          // 敌人身上的状态被触发了，不是谁打的。
          if (action === 'attack') [source, actor] = ['other', null];
          break;
        }
        source = 'skill';
        if (action === 'attack' && entry.pos !== undefined) actor = actorAt(Number(entry.pos));
        break;
      case 'summon':
        addHits(nestedHits(entry), 'summon', entry.color);
        source = 'summon';
        break;
      case 'damage':
      case 'loop_damage':
        if (entry.to === 'boss') addHits(toList(entry.list).flat(), source, entry.color);
        break;
      case 'message':
        for (const [pos, messages] of toEntries(entry.data?.boss)) {
          countMessages(messages, total.boss(pos));
          for (const book of actor?.books ?? []) countMessages(messages, book.boss(pos));
        }
        break;
      case 'heal':
        if (entry.to === 'player') total.shared.heal += 1;
        break;
    }
  }
  return { total, actors, chainBurst };
}
