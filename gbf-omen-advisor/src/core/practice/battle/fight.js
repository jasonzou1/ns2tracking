/**
 * 战斗里到处要用的基础：找到某个队员或敌人，记录画面。
 *
 * `fight` 是执行一条指令期间的工作对象：
 *   setup   不变的资料：队员、召唤石、敌人、状态表、选项，见 ../setup.js
 *   state   战况，全部是能存成 JSON 的数据；执行中直接改这一份
 *   random  这条指令用的随机序列
 *   stage   进行到哪一步：start / command / attack / foe / end
 *   queue   接下来要处理的事：被动、敌人的机制、追加的普攻，见 settle.js
 *   charges 这回合放过的奥义，依次是谁放的、打了多少
 *   shields 这次出手已经挡下过攻击的状态，见 statuses.js
 *   boosts  这次行动用上了的「1 次」的强化，见 statuses.js
 *   books   每个敌人这一步受到了什么，用来推进预兆，见 ../../contribution.js
 *   frames  给界面逐步播放的画面；只想知道结果时是 null
 */
import { createContribution } from '../../contribution.js';
import { createRandom } from '../../damage/simulate.js';

/** 前排四个人。 */
export const FRONT_SIZE = 4;
/** 用一次 FC 要多少槽，平常也只能攒这么多。 */
export const FULL_GAUGE = 100;

/**
 * @typedef {{side: 'ally'|'foe', index: number}} Who
 *
 * @typedef {object} Status 身上的一个状态
 * @property {string} id
 * @property {number} [value]   没有数值的状态不写
 * @property {number} level     叠了几级
 * @property {number|null} turns 还剩几回合，null 是一直持续
 * @property {number|null} uses  还能触发几次，null 是不限
 * @property {string} [element]
 * @property {string} [lane]    同名的状态里算哪一边，见 statuses.js 的 LANES
 * @property {boolean} [fixed]  不能清除、不能驱散
 * @property {boolean} [tied]   跟着持续中的预兆一起消失
 * @property {number} [fragile] 再受到几次伤害就消失
 */

/** @returns {Who} */
export const ally = (index) => ({ side: 'ally', index });
/** @returns {Who} */
export const foe = (index) => ({ side: 'foe', index });

/** 每条指令用不同的随机序列；同一个种子、同一步，结果总是一样。 */
const mix = (seed, step) => Math.imul(seed ^ Math.imul(step + 1, 0x9e3779b1), 0x85ebca6b) >>> 0;

export function openFight(setup, state, { record, stage }) {
  return {
    setup,
    state,
    random: createRandom(mix(state.seed, state.step)),
    stage,
    queue: [],
    /** @type {{unit: number, damage: number}[]} */
    charges: [],
    /** @type {Map<Status, Who>} */
    shields: new Map(),
    /** @type {Map<Status, Who>} */
    boosts: new Map(),
    books: setup.foes.map(() => createContribution()),
    frames: record ? [] : null,
  };
}

/* ---------- 找人 ---------- */

/** 会变的部分：HP、奥义槽、状态…… */
export const bodyOf = ({ state }, { side, index }) => (side === 'ally' ? state.units : state.foes)[index];
/** 不变的部分：名字、攻击力、技能…… */
export const specOf = ({ setup }, { side, index }) => (side === 'ally' ? setup.units : setup.foes)[index];

const isStanding = ({ state }, index) => index !== null && state.units[index].hp > 0;

/** 前排还站着的队员，按站位。 */
export const frontline = (fight) => fight.state.front.filter((index) => isStanding(fight, index));
/** 后备里还能上场的。 */
export const backline = (fight) => fight.state.units.flatMap((_, index) => (isStanding(fight, index) && !fight.state.front.includes(index) ? [index] : []));
export const livingFoes = ({ state }) => state.foes.flatMap(({ hp }, index) => (hp > 0 ? [index] : []));

/** 选中的敌人倒下之后，自动换成下一个。 */
export function targetFoe(fight) {
  const alive = livingFoes(fight);
  return alive.includes(fight.state.target) ? fight.state.target : (alive[0] ?? 0);
}

/** 从几个里面随机挑一个。 */
export const pick = ({ random }, items) => items[Math.floor(random() * items.length)];
export const isLucky = ({ random }, percent) => random() * 100 < percent;

/* ---------- 画面 ---------- */

/**
 * @typedef {object} Frame 一个画面：谁做了什么，各处冒出什么数字
 * @property {string} kind  skill / ca / attack / chain / summon / fatalChain / potion / passive / rule / omen / cancel / special / foeAttack / turnEnd / result
 * @property {string} title
 * @property {Who|null} by
 * @property {number} number 第几个技能、召唤石、特殊技，从 0 数；普攻是打几下，没动手是 0
 * @property {object[]} pops {on: Who, kind: 'damage'|'heal'|'status'|'charge'|'level'|'text', …}
 * @property {{units: number[][], foes: number[][], front: (number|null)[]}} bars 这个画面结束时的 HP 和奥义槽
 */

const barsOf = ({ units, foes, front }) => ({
  units: units.map(({ hp, charge }) => [hp, charge]),
  foes: foes.map(({ hp, ct }) => [hp, ct]),
  front: [...front],
});

/** 上一个画面到此为止。 */
export function sealFrame({ frames, state }) {
  const last = frames?.at(-1);
  if (last && !last.bars) last.bars = barsOf(state);
}

export function openFrame(fight, kind, title, by = null, number = 0) {
  if (!fight.frames) return;
  sealFrame(fight);
  fight.frames.push({ kind, title, by, number, pops: [], bars: null });
}

export function pop({ frames }, who, entry) {
  frames?.at(-1)?.pops.push({ on: who, ...entry });
}
