/**
 * 模拟：一支队伍从现在开始连续攻击若干回合。
 * 连击次数和伤害都带随机，所以把这几回合反复打很多遍，看结果大多落在哪里。
 */
import { castsOf, CHAIN_CHARGE, chargeFrom } from '../charge.js';
import { reaches } from '../skill-parser.js';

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

/**
 * @typedef {object} Actor 一个前排角色
 * @property {number} charge
 * @property {number} chargeMax
 * @property {number} caCost
 * @property {boolean} caAllowed
 * @property {number} [chargeRate] 奥义槽涨得多快，省略是 1，即平常的速度
 * @property {boolean} [sureTa]   第一回合必定三连击
 * @property {number} [attackCount] 第一回合出手几次，省略是 1
 * @property {boolean} [canAttack]  第一回合能不能普攻，省略是能
 * @property {number} [repeats]     第一回合有几次奥义会白送一次，省略是 0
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
 * @property {import('../skill-parser.js').Reach|null} [caRepeat] 下一次奥义再发动一次
 * @property {{reach: import('../skill-parser.js').Reach, count: number}|null} [multiAttack] 这回合出手几次
 *
 * @typedef {Boost & {recast: number, recastMax: number}} TeamSkill recast 是还要几回合才能用
 *
 * @typedef {object} Team
 * @property {Actor[]} actors 按出手顺序
 * @property {(random: () => number, chargeAttacks: number[]) => number} chain 奥义连锁的伤害
 * @property {(Boost & {owner: number})[]} [openers] 只在第一回合攻击前用的行动；owner 是使用者在 actors 里的位置，没有就是 -1
 *
 * @typedef {object} Move 一个人一回合怎么出手
 * @property {number} cas       放几次奥义，白送的也算
 * @property {number} attacks   普攻几轮
 * @property {boolean} isTriple 普攻必定三连击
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

  const gainCharge = (i, amount) => {
    fight[i].charge = Math.min(actors[i].chargeMax, fight[i].charge + amount * (actors[i].chargeRate ?? 1));
  };
  const isForMe = (reach, { owner }, i) => reaches(reach, { isUser: owner === i, isLeader: Boolean(actors[i].isLeader) });
  for (const [i] of actors.entries()) {
    for (const { skill, owner } of used) gainCharge(i, skill.charge.party + (owner === i ? skill.charge.self : 0));
  }

  const chargeAttacks = [];
  const released = new Set();
  actors.forEach((actor, i) => {
    const me = fight[i];
    const sureTa = Boolean(isFirst && actor.sureTa) || used.some((use) => isForMe(use.skill.ta, use, i));
    let isCharged = used.some((use) => isForMe(use.skill.instantCa, use, i));
    let repeats = Math.max((isFirst && actor.repeats) || 0, Number(used.some((use) => isForMe(use.skill.caRepeat, use, i))));
    const release = () => {
      const damage = actor.ca(random);
      deal(damage, tally.actors[i], 'ca');
      chargeAttacks.push(damage);
      released.add(i);
      actors.forEach((_, other) => released.has(other) || gainCharge(other, CHAIN_CHARGE));
      if (isFirst) tally.moves[i].cas += 1;
    };

    // 几个「再攻击」不会叠加，取次数最多的。
    const strikes = used.flatMap((use) => (isForMe(use.skill.multiAttack?.reach, use, i) ? use.skill.multiAttack.count : []));
    const count = Math.max(1, (isFirst && actor.attackCount) || 1, ...strikes);
    for (let strike = 0; strike < count; strike += 1) {
      const casts = caOn && actor.caAllowed ? Math.max(Number(isCharged), castsOf(me.charge, actor.caCost)) : 0;
      if (casts > 0) {
        // 「奥义立刻可用」代替奥义槽，用了它就不扣。
        if (!isCharged) me.charge -= casts * actor.caCost;
        isCharged = false;
        for (let n = 0; n < casts; n += 1) {
          release();
          if (repeats > 0) release();
          repeats -= 1;
        }
      } else if (!isFirst || actor.canAttack !== false) {
        const { damage, swings } = actor.attack(random, sureTa);
        deal(damage, tally.actors[i], 'attack');
        gainCharge(i, chargeFrom(swings));
        if (isFirst) Object.assign(tally.moves[i], { attacks: tally.moves[i].attacks + 1, isTriple: sureTa });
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
 *   moves: Move[],
 * }} cumulative[t] 是到第 t+1 回合结束时的累计伤害，每遍模拟一个数，从小到大排好；
 *   actors、chain、openers 是平均每遍打了多少；moves 是第一回合各人通常怎么出手
 */
export function simulate(team, { turns = 1, caOn = true, runs = DEFAULT_RUNS, seed = 1 } = {}) {
  const random = createRandom(seed);
  const cumulative = Array.from({ length: turns }, () => []);
  const tally = {
    actors: team.actors.map(() => ({ attack: 0, ca: 0, skill: 0 })),
    chain: 0,
    openers: 0,
    moves: team.actors.map(() => ({ cas: 0, attacks: 0, isTriple: false })),
  };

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
    moves: tally.moves.map(({ cas, attacks, isTriple }) => ({ cas: Math.round(cas / runs), attacks: Math.round(attacks / runs), isTriple })),
  };
}

/** 八成的结果落在 low～high 之间。@param {number[]} sorted */
export function summarize(sorted) {
  const at = (share) => sorted[Math.round((sorted.length - 1) * share)];
  return { low: at(0.1), average: sorted.reduce((sum, value) => sum + value, 0) / sorted.length, high: at(0.9) };
}

/** 打出至少这么多伤害的机会，0～1。 */
export const chanceOf = (sorted, damage) => sorted.filter((value) => value >= damage).length / sorted.length;
