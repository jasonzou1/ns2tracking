/**
 * 敌人行动时我方挨了多少：更新 HP，并记下普攻每一下多少、一回合打几下、回合结束时固定掉多少血，
 * 用来估计之后会受到的伤害。
 */
import { rawDamage } from './incoming.js';
import { protectionsOf } from './protection.js';
import { isDodged, isMissed, nestedHits, toList } from './scenario.js';

/** 普攻伤害只看最近几个挨打的回合，敌人的攻击力一直在变。 */
const RECENT_TURNS = 3;

const number = (value, fallback = 0) => (value === '' || !Number.isFinite(Number(value ?? NaN)) ? fallback : Number(value));
const remember = (turns, entry) => [...turns.filter(({ turn }) => turn < entry.turn), entry].slice(-RECENT_TURNS);

/** 一条指令打在（或者回复给）我方的每一下。 */
function hitsOnParty(entry) {
  switch (entry.cmd) {
    case 'attack':
      return entry.from === 'boss' ? toList(entry.damage).flatMap(toList) : [];
    case 'super':
      return nestedHits(entry);
    case 'damage':
    case 'loop_damage':
    case 'heal':
      return entry.to === 'player' ? toList(entry.list).flat() : [];
    default:
      return [];
  }
}

/**
 * @typedef {{turn: number, hits: number[]}} NormalHits 一回合里挨的普攻，每一下一个数，减伤之前的
 *
 * @typedef {object} EnemyTurn 敌人照常普攻的一回合
 * @property {number} turn
 * @property {number} hits     一共几下，没打中的也算；每次都打全体的，只算打了几轮
 * @property {boolean} isAll   每一轮都把前排打一遍
 * @property {number} actions  行动了几次，有时一回合会攻击两次
 * @property {boolean} sureHit 带着「完全回避」的人也全都挨打了，说明回避没有用
 * @property {Record<number, number>} end 回合结束时各人固定受到多少，以队伍下标为键
 */

/** 按回放逐条记录，最后用 `finish` 收尾。 */
export class EnemyTurnRecorder {
  /** 特殊技的伤害：敌人位置 → 队伍下标 → 减伤之前的合计。 @type {Map<number, Map<number, number>>} */
  fired = new Map();
  /** 正在结算的特殊技。 */
  #special = null;
  #rounds = [];
  #actions = 0;
  #normal = new Map();
  #end = {};
  /** 带着「完全回避」的人：队伍下标 → 挨打几下、躲掉几下。 */
  #dodgers = new Map();

  constructor(state, names) {
    this.state = state;
    this.names = names;
  }

  #memberAt(hit) {
    return this.state.members[this.state.formation[Number(hit?.pos)]];
  }

  /** 减伤之前的伤害；看不出来的、防御时挨的都不要。0 是伤害无效，也不能说明敌人打多少。 */
  #rawOf(entry, hit) {
    const member = this.#memberAt(hit);
    const value = number(hit.value);
    const element = number(hit.attr ?? hit.color, this.state.bosses[Number(entry.pos)]?.element ?? 0);
    return member.guarding || value <= 0 ? null : rawDamage(member, value, element, this.names);
  }

  apply(entry) {
    if (entry.cmd === 'super') {
      const pos = Number(entry.pos);
      this.#special = this.fired.get(pos) ?? new Map();
      this.fired.set(pos, this.#special);
    }
    if (entry.cmd === 'attack' || entry.cmd === 'turn') this.#special = null;
    if (entry.cmd === 'normal_attack_start' && entry.from === 'boss') this.#actions += 1;

    const aimed = hitsOnParty(entry).filter((hit) => this.#memberAt(hit));
    const isNormal = entry.cmd === 'attack' && entry.from === 'boss';
    // 有人倒下之后人数就变了，所以在更新 HP 之前看有几个人。
    if (isNormal) {
      for (const hits of toList(entry.damage)) this.#addRound(toList(hits).filter((hit) => this.#memberAt(hit)));
      for (const hit of aimed) this.#watchDodge(hit);
    }

    const landed = aimed.filter((hit) => !isMissed(hit));
    for (const hit of landed) this.#memberAt(hit).hp = number(hit.hp, this.#memberAt(hit).hp);
    if (entry.cmd === 'heal') return;
    for (const hit of landed) {
      const { index } = this.#memberAt(hit);
      if (entry.turn_end) {
        this.#end[index] = (this.#end[index] ?? 0) + number(hit.value);
        continue;
      }
      const raw = this.#rawOf(entry, hit);
      if (raw === null) continue;
      if (isNormal && !hit.critical) this.#normal.set(index, [...(this.#normal.get(index) ?? []), Math.round(raw)]);
      else this.#special?.set(index, (this.#special.get(index) ?? 0) + Math.round(raw));
    }
  }

  #addRound(hits) {
    if (hits.length === 0) return;
    const alive = this.state.formation.filter((index) => this.state.members[index]?.alive).length;
    const isAll = hits.length === alive && new Set(hits.map(({ pos }) => Number(pos))).size === alive;
    this.#rounds.push({ count: hits.length, isAll });
  }

  #watchDodge(hit) {
    const member = this.#memberAt(hit);
    if (!protectionsOf(member, this.names).some(({ kind }) => kind === 'dodge')) return;
    const seen = this.#dodgers.get(member.index) ?? { landed: 0, dodged: 0 };
    if (isDodged(hit)) seen.dodged += 1;
    else if (!isMissed(hit)) seen.landed += 1;
    this.#dodgers.set(member.index, seen);
  }

  finish() {
    const { state } = this;
    for (const [index, hits] of this.#normal) state.members[index].normalHits = remember(state.members[index].normalHits, { turn: state.turn, hits });
    if (this.#rounds.length === 0) return;
    const isAll = this.#rounds.every((round) => round.isAll);
    const hits = isAll ? this.#rounds.length : this.#rounds.reduce((sum, { count }) => sum + count, 0);
    const sureHit = [...this.#dodgers.values()].some(({ landed, dodged }) => landed > 0 && dodged === 0);
    state.enemyTurns = remember(state.enemyTurns, { turn: state.turn, hits, isAll, actions: Math.max(1, this.#actions), sureHit, end: this.#end });
  }
}
