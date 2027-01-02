/**
 * 真正打过的 Boss 和带过的召唤石长什么样。练习场用它找图片、补上攻略没写的数值，也能把自己的召唤石带进去。
 */
import { readBosses, readSummons } from '../battle-state.js';
import { imageKeyOf } from '../cache/image-key.js';
import { elementOf, elementLabel } from '../elements.js';
import { findBoss } from '../guide.js';

const MAX_SUMMONS = 200;

/**
 * @typedef {object} SeenBoss
 * @property {string[]} images    立绘可能用的编号
 * @property {string} background  背景图的名字
 * @property {string} quest       副本的编号，没有立绘时用副本列表里的图
 * @property {string} element
 * @property {number} hp          最大 HP；和攻略里的难度对不上时是 0
 * @property {number|null} ct     CT 一共几格，没有 CT 是 null
 * @property {number} at
 *
 * @typedef {object} SeenSummon
 * @property {string} name
 * @property {string} image
 * @property {string} element
 * @property {string} text        召唤效果的说明
 * @property {number|null} recast 用过之后要等几回合，不能再次召唤的是 null
 * @property {number} opening     开场要等几回合
 * @property {number} at
 */

const elementFrom = (id) => elementOf(elementLabel(id));

/** @returns {Record<string, SeenBoss>} 策略库里有的才记 */
function bossesIn(response, at) {
  const background = imageKeyOf(response.background ?? '')?.name ?? '';
  const seen = {};
  for (const boss of readBosses(response)) {
    const found = findBoss(boss);
    if (!found || seen[found.guide.id]) continue;
    seen[found.guide.id] = { images: boss.images, background, quest: String(response.quest_id ?? ''), element: elementFrom(boss.element), hp: found.sameDifficulty ? boss.hpMax : 0, ct: boss.ctMax, at };
  }
  return seen;
}

/** 中途刷新时不知道开场要等几回合，照以前记的。 @returns {Record<string, SeenSummon>} */
function summonsIn(response, known, at) {
  const isOpening = Number(response.turn) === 1;
  return Object.fromEntries(
    readSummons(response).map(({ id, name, image, element, text, recast, recastMax }) => [
      id,
      { name, image: image || id, element: elementFrom(element), text, recast: recastMax, opening: isOpening ? (recast ?? 0) : (known[id]?.opening ?? 0), at },
    ]),
  );
}

/** 太多时丢掉最久没见的。 */
const keepRecent = (book, most) =>
  Object.fromEntries(
    Object.entries(book)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, most),
  );

/**
 * 最近打过的那个。一场里有好几个时，取 HP 最多的。
 * @template {{id: string}} T
 * @param {{bosses: Record<string, SeenBoss>}} seen
 * @param {T[]} foes 能选的 Boss
 * @returns {(T & {at: number})|null}
 */
export const latestBoss = ({ bosses }, foes) =>
  foes
    .flatMap((foe) => (bosses[foe.id] ? { ...foe, at: bosses[foe.id].at } : []))
    .sort((a, b) => b.at - a.at || bosses[b.id].hp - bosses[a.id].hp)[0] ?? null;

export const encounters = {
  /** @type {{bosses: Record<string, SeenBoss>, summons: Record<string, SeenSummon>}} */
  initial: { bosses: {}, summons: {} },
  on: {
    start(state, { response }, { now }) {
      if (!response?.boss) return state;
      return {
        bosses: { ...state.bosses, ...bossesIn(response, now) },
        summons: keepRecent({ ...state.summons, ...summonsIn(response, state.summons, now) }, MAX_SUMMONS),
      };
    },
  },
};
