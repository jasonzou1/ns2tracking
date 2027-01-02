/**
 * 引擎给的一个画面要怎么演：谁做哪个动作、放哪种特效、打中谁、帮到谁。
 *
 * 动作的名字是游戏的动画文件里写着的。同一个意思的名字有好几个，写在前面的先用，文件里没有再用后面的。
 */

/** @typedef {import('../practice/battle/fight.js').Who} Who */

/** 连着打的第一、二、三下。 */
const SWINGS = [
  ['attack', 'short_attack'],
  ['double', 'attack'],
  ['triple', 'double', 'attack'],
];
/** 敌人的第几个特殊技，动作按字母排。 */
const LETTERS = 'ABCDEFGHIJK';

const swing = ({ number }) => ({ moves: SWINGS.slice(0, number), effect: 'hit' });

/** 画面的种类 → 动作、特效。没列出来的（奥义连锁、药水、回合结束……）没有人动，只跳数字。 */
const KINDS = {
  attack: swing,
  foeAttack: swing,
  skill: () => ({ moves: [['ab_motion', 'ability']], effect: 'skill' }),
  ca: () => ({ moves: [['mortal_A', 'mortal_B', 'attack']], effect: 'charge' }),
  special: ({ number }) => ({ moves: [[`mortal_${LETTERS[number]}`, 'mortal_A', 'attack']], effect: 'special' }),
  summon: () => ({ moves: [['summon', 'ab_motion']], effect: 'call' }),
};

export const keyOf = ({ side, index }) => `${side}:${index}`;

/** 这些字冒在谁身上，一个人只算一次。 */
const whoIn = (pops) => [...new Map(pops.filter(({ on }) => on).map(({ on }) => [keyOf(on), on])).values()];

/**
 * @typedef {object} Act
 * @property {Who|null} by
 * @property {string[][]} moves 依次做的动作
 * @property {'hit'|'skill'|'charge'|'special'|'call'|null} effect
 * @property {number} number   第几个技能、特殊技、召唤石；普攻是打几下
 * @property {Who[]} struck    受到伤害的
 * @property {Who[]} helped    没受伤害，回复了或者得到了状态的
 */

/** @param {import('../practice/battle/fight.js').Frame} frame @returns {Act} */
export function actOf({ kind, by, number, pops }) {
  const struck = whoIn(pops.filter((pop) => pop.kind === 'damage'));
  const keys = new Set(struck.map(keyOf));
  const helped = whoIn(pops.filter((pop) => ['heal', 'charge', 'status', 'level'].includes(pop.kind))).filter((who) => !keys.has(keyOf(who)));
  return { by, number, struck, helped, moves: [], effect: null, ...(by && KINDS[kind]?.({ number })) };
}

/* ---------- 站着的样子 ---------- */

const ALLY = ['stbwait', 'wait'];
const FOE = ['wait', 'stbwait'];
/** HP 剩这么多以下，队员会撑不住蹲下；和 HP 条变红是同一条线。 */
const WEAK = 25;

/**
 * 没在做动作时是什么样子。
 * @param {object} person
 * @param {'ally'|'foe'} person.side
 * @param {number} person.percent   HP 还剩百分之几
 * @param {boolean} [person.isReady] 奥义槽够放了
 * @param {'broken'|'overdrive'|null} [person.mode]
 * @param {boolean} [person.hasWon]
 * @returns {string[]}
 */
export function poseOf({ side, percent, isReady = false, mode = null, hasWon = false }) {
  if (percent <= 0) return ['dead'];
  if (side === 'foe') return [...(mode === 'broken' ? ['wait_3'] : mode === 'overdrive' ? ['wait_2', 'wait2'] : []), ...FOE];
  if (hasWon) return ['win', 'win1', 'win_1', ...ALLY];
  return [...(percent <= WEAK ? ['down'] : isReady ? ['ability'] : []), ...ALLY];
}
