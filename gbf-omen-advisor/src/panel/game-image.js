/**
 * 侧边栏里的游戏图片：头像、技能图标、召唤石……从玩家导入的浏览器缓存里取；缺的要不要向服务器要，看玩家的开关。
 *
 * 一张都找不到时什么也不加，版面和只有文字时一样；一组里只缺几张时用名字里的一个字占位，免得对不齐。
 */
import { pickFrom, SQUARE } from '../core/cache/image-index.js';
import { createImportCard } from '../images/import-card.js';
import { openPictures } from '../images/pictures.js';
import { card, h } from './dom.js';

/**
 * @typedef {import('../core/pictures.js').Picture} Picture
 * @typedef {{name: string, picture: Picture|null, sizes?: string[]}} Item sizes 只对这一张算数
 *
 * @typedef {object} Options
 * @property {string} [className] `face` 是方的头像，`symbol` 是小图标，`ribbon` 是写着字的长条，`art` 是横着的图
 * @property {string[]} [sizes]   先找哪几种尺寸
 * @property {boolean} [isLabel]  旁边没有写名字，停在图上和读屏的时候要说出来
 */

/** 横着的图，武器和召唤石用。 */
export const WIDE = ['m'];

/** @type {Awaited<ReturnType<typeof openPictures>>|null} */
let store = null;

const brokenCard = () => card('', h('h2', {}, '游戏的图片'), h('p', { className: 'detail' }, '打不开这台电脑上存图片的地方，所以只有文字。多半是硬盘满了，空出一些再打开面板。'));

/** 导入图片的卡片。 @type {() => HTMLElement} */
export let importCard = brokenCard;

/** 图片库平时几毫秒就打开了。万一卡住，不能让战斗建议也跟着等。 */
const PATIENCE_MS = 1000;

/** 打开图片库。打不开时面板照样能用，只是没有图；来晚了就再显示一遍。 @param {() => void} onChange 图片有变化 */
export async function loadPictures(onChange) {
  let isLate = false;
  const opening = openPictures(onChange).then(
    (opened) => {
      store = opened;
      importCard = createImportCard(opened, onChange);
      if (isLate) onChange();
    },
    () => {},
  );
  await Promise.race([opening, new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))]);
  isLate = true;
}

/** 缺的图向游戏的图片服务器要，玩家自己打开的。 */
export const isOnDemand = () => store?.isOnDemand === true;
/** 可以导入，但还一张都没有。 */
export const lacksPictures = () => store?.index.isEmpty === true && !isOnDemand();

const find = (picture, sizes = SQUARE) => (store && picture ? pickFrom(store.finder, picture, sizes) : null);

/** 「天元·六色之理」取后半截的头一个字。 */
const initialOf = (name) => [...name.split('·').at(-1)][0] ?? '?';

function draw(key, name, { className = 'face', isLabel = false }) {
  if (key) return store.show(key, h('img', { className, alt: isLabel ? name : '', draggable: false, decoding: 'sync', ...(isLabel && { title: name }) }));
  return h('span', { className: `${className} blank`, ...(isLabel ? { role: 'img', ariaLabel: name, title: name } : { ariaHidden: 'true' }) }, initialOf(name));
}

/** 一张图，没有时是 null。 @param {Picture|null|undefined} picture @param {Options} [options] */
export function gameImage(picture, name, options = {}) {
  const key = find(picture, options.sizes);
  return key && draw(key, name, options);
}

/** 排成一列或者一排的图，和传进来的一一对应；一张都没有时全是 null。 @param {Item[]} items @param {Options} [options] */
export function gameImages(items, options = {}) {
  const keys = items.map(({ picture, sizes = options.sizes }) => find(picture, sizes));
  return keys.some(Boolean) ? items.map(({ name }, i) => draw(keys[i], name, options)) : items.map(() => null);
}

/** 图后面跟着名字；没有图时只有名字。 @param {Node|null} image @param {...(Node|string)} name */
export const named = (image, ...name) => (image ? h('span', { className: 'named' }, image, h('span', {}, name)) : h('span', {}, name));

/** 名字前面带上图，和传进来的一一对应。 @param {Item[]} items @param {Options} [options] @returns {Node[]} */
export const withImages = (items, options) => gameImages(items, options).map((image, i) => named(image, items[i].name));

/** 几个人：有头像就排头像，停在上面能看到名字；没有就写名字。 @param {Item[]} people */
export function crowd(people) {
  const images = gameImages(people, { isLabel: true });
  return images.some(Boolean) ? h('span', { className: 'crowd' }, images) : people.map(({ name }) => name).join('、');
}

/**
 * 技能图标，角上的数字是第几个技能。没有图时只有一块颜色，和游戏里的四种颜色对应。
 * @param {{name: string, picture?: Picture|null, iconType: number|null, slot?: number}} skill
 */
export function skillIcon({ name, picture, iconType, slot }) {
  const image = gameImage(picture, name, { className: 'symbol' });
  return h('span', { className: image ? 'skill-icon pictured' : `skill-icon icon-${iconType}` }, image, slot && h('b', {}, String(slot)));
}
