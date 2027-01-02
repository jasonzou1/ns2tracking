/**
 * 一个动画要用哪些动作图。
 */
import { sheetKey } from '../cache/image-key.js';
import { readMotion } from './read-motion.js';

/** 主角手上拿的是主手武器的图，格斗武器左右手各一张。 */
const IN_HAND = { weapon: '', weapon_l: '_1', weapon_r: '_2' };
/** 脚本是一个函数，第二个参数里放着全部动作图。 */
const PARAMETERS = /function\s*\(\s*\w+\s*,\s*(\w+)\s*,\s*\w+\s*\)/;

/**
 * 从脚本的文字里直接找，不用整个读一遍，快几百倍。和整个读出来的比过，真的文件都一样。
 * @param {string} name 动画的名字 @param {string} source 脚本
 * @returns {string[]} 动作图的名字；找不到时整个读一遍，读不懂会抛出错误
 */
export function sheetsIn(name, source) {
  const [, images] = PARAMETERS.exec(source) ?? [];
  const found = images ? [...source.matchAll(new RegExp(`\\(${images}\\.(\\w+)\\)`, 'g'))].map(([, name]) => name) : [];
  return found.length > 0 ? [...new Set(found)] : readMotion(name, source)().pictures;
}

/** 动作图在图片库里的键。手上的武器要知道是哪一把，不知道就是 null。 @param {string} sheet @param {string} [weapon] */
export function keyOfSheet(sheet, weapon) {
  if (!Object.hasOwn(IN_HAND, sheet)) return sheetKey(sheet);
  return weapon ? sheetKey(`${weapon}${IN_HAND[sheet]}`) : null;
}
