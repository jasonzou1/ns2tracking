/**
 * 模拟：一支队伍从现在开始连续攻击若干回合。
 * 连击次数和伤害都带随机，所以把这几回合反复打很多遍，看结果大多落在哪里。
 */

import { reaches } from '../skill-parser.js';

/** 每一击各增加多少奥义槽：单次 10%，二连 22%，三连 37%。 */
const CHARGE_BY_SWING = [10, 12, 15];
/** 每有一个队友先放了奥义，后面的人奥义槽 +10%（所以 100/90/80/70 就能四连）。 */
export const CHAIN_CHARGE = 10;

const DEFAULT_RUNS = 400;

/** 固定的随机序列：同样的输入总是得到同样的结果，面板上的数字不会无故跳动。 */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** 三连击两轮的话，充能也算两轮。 */
export function chargeFrom(swings) {
  let gained = 0;
  for (let i = 0; i < swings; i += 1) gained += CHARGE_BY_SWING[i % CHARGE_BY_SWING.length];
  return gained;
}

/**
 * @typedef {object} Actor 一个前排角色
 * @property {number} charge
 * @property {number} chargeMax
 * @property {number} caCost
 * @property {boolean} caAllowed
 * @property {boolean} [sureTa]   第一回合必定三连击
 * @property {number} [attackCount] 第一回合出手几次，省略是 1
 * @property {boolean} [isLeader] 是不是主角
 * @property {(random: () => number, sureTa: boolean) => {damage: number, swings: number}} attack
 * @property {(random: () => number) => number} ca
 * @property {TeamSkill[]} [skills] 转好就用的技能
 *
 * @typedef {object} Boost 一个行动的伤害和它对攻击阶段的帮助
 * @property {(random: () => number) => number} damage
 * @property {{self: number, party: number}} charge
 * @property {import('../skill-parser.js').Reach|null} ta
 * @property {import('../skill-parser.js').Reach|null} instantCa
 * @property {{reach: import('../skill-parser.js').Reach, count: number}|null} [multiAttack] 这回合出手几次
 *
 * @typedef {Boost & {recast: number, recastMax: number}} TeamSkill recast 是还要几回合才能用
 *
 * @typedef {object} Team
 * @property {Actor[]} actors 按出手顺序
 * @property {(random: () => number, chargeAttacks: number[]) => number} chain 奥义连锁的伤害
 * @property {(Boost & {owner: number})[]} [openers] 只在第一回合攻击前用的行动；owner 是使用者在 actors 里的位置，没有就是 -1
 */

/** 打一回合，伤害记进 tally，返回总伤害。 */
function playTurn({ actors, chain, openers = [] }, fight, { caOn, random, isFirst }, tally) {
  let total = 0;
  const deal = (damage, book, key) => {
    total += damage;
    book[key] += damage;
  };

  const used = [];
  for (const opener of isFirst ? openers : []) {
    deal(opener.damage(random), tally, 'openers');
    used.push({ skill: opener, owner: opener.owner });
  }
  actors.forEach((actor, owner) => {
    (actor.skills ?? []).forEach((skill, i) => {
      if (fight[owner].recasts[i] > 0) return;
      fight[owner].recasts[i] = Math.max(1, skill.recastMax);
      deal(skill.damage(random), tally.actors[owner], 'skill');
      used.push({ skill, owner });
    });
  });

  const chargeAttacks = [];
  actors.forEach((actor, i) => {
    const me = fight[i];
    const isMine = ({ owner }) => owner === i;
    const isForMe = (reach, use) => reaches(reach, { isUser: isMine(use), isLeader: Boolean(actor.isLeader) });
    const boost = used.reduce((sum, use) => sum + use.skill.charge.party + (isMine(use) ? use.skill.charge.self : 0), 0);
    const sureTa = Boolean(isFirst && actor.sureTa) || used.some((use) => isForMe(use.skill.ta, use));
    let isCharged = used.some((use) => isForMe(use.skill.instantCa, use));
    me.charge = Math.min(actor.chargeMax, me.charge + boost + chargeAttacks.length * CHAIN_CHARGE);

    // 几个「再攻击」不会叠加，取次数最多的。
    const strikes = used.flatMap((use) => (isForMe(use.skill.multiAttack?.reach, use) ? use.skill.multiAttack.count : []));
    const count = Math.max(1, (isFirst && actor.attackCount) || 1, ...strikes);
    for (let strike = 0; strike < count; strike += 1) {
      const isRelease = caOn && actor.caAllowed && (isCharged || me.charge >= actor.caCost);
      if (isFirst && strike === 0) tally.moves[i] = { move: isRelease ? 'ca' : sureTa ? 'ta' : 'attack', count };
      if (isRelease) {
        const damage = actor.ca(random);
        deal(damage, tally.actors[i], 'ca');
        if (strike === 0) chargeAttacks.push(damage);
        me.charge = Math.max(0, me.charge - actor.caCost);
        isCharged = false;
      } else {
        const { damage, swings } = actor.attack(random, sureTa);
        deal(damage, tally.actors[i], 'attack');
        me.charge = Math.min(actor.chargeMax, me.charge + chargeFrom(swings));
      }
    }
  });
  if (chargeAttacks.length >= 2) deal(chain(random, chargeAttacks), tally, 'chain');
  for (const { recasts } of fight) recasts.forEach((recast, i) => (recasts[i] = Math.max(0, recast - 1)));
  return total;
}

/**
 * @param {Team} team
 * @param {{turns?: number, caOn?: boolean, runs?: number, seed?: number}} [options]
 * @returns {{
 *   cumulative: number[][],
 *   actors: {attack: number, ca: number, skill: number}[],
 *   chain: number,
 *   openers: number,
 *   moves: {move: 'ca'|'ta'|'attack', count: number}[],
 * }} cumulative[t] 是到第 t+1 回合结束时的累计伤害，每遍模拟一个数，从小到大排好；
 *   actors、chain、openers 是平均每遍打了多少；moves 是第一回合各人先做什么、一共出手几次
 */
export function simulate(team, { turns = 1, caOn = true, runs = DEFAULT_RUNS, seed = 1 } = {}) {
  const random = createRandom(seed);
  const cumulative = Array.from({ length: turns }, () => []);
  const tally = { actors: team.actors.map(() => ({ attack: 0, ca: 0, skill: 0 })), chain: 0, openers: 0, moves: [] };

  for (let run = 0; run < runs; run += 1) {
    const fight = team.actors.map(({ charge, skills = [] }) => ({ charge, recasts: skills.map(({ recast }) => recast) }));
    let total = 0;
    for (let turn = 0; turn < turns; turn += 1) {
      total += playTurn(team, fight, { caOn, random, isFirst: turn === 0 }, tally);
      cumulative[turn].push(total);
    }
  }

  const perRun = (book) => Object.fromEntries(Object.entries(book).map(([key, value]) => [key, value / runs]));
  return {
    cumulative: cumulative.map((totals) => totals.sort((a, b) => a - b)),
    actors: tally.actors.map(perRun),
    chain: tally.chain / runs,
    openers: tally.openers / runs,
    moves: tally.moves,
  };
}

/** 八成的结果落在 low～high 之间。@param {number[]} sorted */
export function summarize(sorted) {
  const at = (share) => sorted[Math.round((sorted.length - 1) * share)];
  return { low: at(0.1), average: sorted.reduce((sum, value) => sum + value, 0) / sorted.length, high: at(0.9) };
}

/** 打出至少这么多伤害的机会，0～1。 */
export const chanceOf = (sorted, damage) => sorted.filter((value) => value >= damage).length / sorted.length;
