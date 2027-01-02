/**
 * 在导入的图片里找一张：知道编号，挑出立绘和尺寸最合适的。
 *
 * 图片的编号是「种类/尺寸/名字」，见 image-key.js。同一个角色的名字后面带着立绘，
 * 例如 `3040036000_01`、`3040036000_02`、`3040036000_02_1`；想要的那张没有时，用同一个角色的别的立绘。
 */
import { splitKey, withoutSkin } from './image-key.js';

/** 每种图最合适的尺寸排前面，没列出来的排最后。 */
const SIZES = {
  npc: ['raid_normal', 'quest', 'f', 'ds', 's', 'm', 'b', 'zoom'],
  leader: ['raid_normal', 'quest', 'f', 'ds', 's', 'm', 'b', 'zoom'],
  weapon: ['m', 's', 'ls', 'b'],
  summon: ['m', 's', 'ls', 'b'],
  enemy: ['m', 's', 'b'],
  quest: ['lobby'],
};
/** 主手武器、主召唤用竖着的大图。 */
export const TALL = ['ls'];
/** 列表里的小头像用方的。 */
export const SQUARE = ['s'];

/** 这些图的编号是层数、级别、文件名，不一样就是另一种东西，要一模一样才能用。 */
const EXACT = new Set(['status', 'skill', 'total', 'augment', 'bonus', 'job', 'item', 'artifact', 'background']);

/**
 * 照 pictures.js 说的去找。
 * @param {Finder} finder
 * @param {import('../pictures.js').Picture} picture
 * @param {string[]} [sizes] 先找这几种尺寸
 * @returns {string|null} 图片的键
 *
 * @typedef {object} Finder
 * @property {(kind: string, names: string[], sizes?: string[]) => string|null} find
 * @property {(kind: string, name: string) => string|null} exact
 */
export function pickFrom(finder, { kind, names, or }, sizes = []) {
  if (!EXACT.has(kind)) return finder.find(kind, names, sizes) ?? (or ? pickFrom(finder, or, sizes) : null);
  for (const name of names) {
    const key = finder.exact(kind, name);
    if (key) return key;
  }
  return or ? pickFrom(finder, or, sizes) : null;
}

/** 「3040036000_02」→「3040036000」 */
const baseOf = (name) => name.split('_')[0];

/** 名字对得有多准：0 完全一样，1 是同一张立绘的别的版本，2 是别的立绘。 */
const OTHER_ART = 2;
const distance = (name, wanted) => (name === wanted ? 0 : name.startsWith(`${wanted}_`) || wanted.startsWith(`${name}_`) ? 1 : OTHER_ART);

/** @param {Iterable<string>} [keys] */
export function createImageIndex(keys = []) {
  /** 种类 → 编号 → 图片 */
  const books = new Map();
  const sizeRank = (kind, size, first) => {
    const order = [...first, ...(SIZES[kind] ?? [])];
    return order.includes(size) ? order.indexOf(size) : order.length;
  };
  const index = {
    /** @param {string} key */
    add(key) {
      const image = splitKey(key);
      if (!books.has(image.kind)) books.set(image.kind, new Map());
      const book = books.get(image.kind);
      const base = baseOf(image.name);
      if (!book.has(base)) book.set(base, new Map());
      book.get(base).set(key, image);
    },
    /** @param {string} key */
    remove(key) {
      const { kind, name } = splitKey(key);
      books.get(kind)?.get(baseOf(name))?.delete(key);
    },
    /** @param {string} key */
    has(key) {
      const { kind, name } = splitKey(key);
      return books.get(kind)?.get(baseOf(name))?.has(key) ?? false;
    },
    /**
     * @param {string} kind
     * @param {string[]} names 可能的编号，前面的优先
     * @param {string[]} [sizes] 先找这几种尺寸
     * @param {boolean} [isStrict] 不用别的立绘代替
     * @returns {string|null} 图片的键
     */
    find(kind, names, sizes = [], isStrict = false) {
      for (const wanted of names.map(withoutSkin)) {
        const images = [...(books.get(kind)?.get(baseOf(wanted))?.values() ?? [])].filter(({ name }) => !isStrict || distance(name, wanted) < OTHER_ART);
        if (images.length === 0) continue;
        const rank = ({ name, size }) => [distance(name, wanted), sizeRank(kind, size, sizes)];
        images.sort((a, b) => {
          const [x, y] = [rank(a), rank(b)];
          return x[0] - y[0] || x[1] - y[1] || (a.name < b.name ? -1 : 1);
        });
        return images[0].key;
      }
      return null;
    },
    /** 编号要一模一样。状态图标后面的数字是层数、属性，换成别的就错了。 @param {string} kind @param {string} name @returns {string|null} */
    exact(kind, name) {
      const images = [...(books.get(kind)?.get(baseOf(name))?.values() ?? [])].filter((image) => image.name === name);
      images.sort((a, b) => sizeRank(kind, a.size, []) - sizeRank(kind, b.size, []));
      return images[0]?.key ?? null;
    },
    /** 一种图的全部，同一张立绘只留尺寸最合适的。自己选图片时用。 @returns {string[]} */
    list(kind) {
      const best = new Map();
      for (const image of [...(books.get(kind)?.values() ?? [])].flatMap((images) => [...images.values()])) {
        const known = best.get(image.name);
        if (!known || sizeRank(kind, image.size, []) < sizeRank(kind, known.size, [])) best.set(image.name, image);
      }
      return [...best.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map(({ key }) => key);
    },
    /** 一张都没有。 */
    get isEmpty() {
      return ![...books.values()].some((book) => [...book.values()].some((images) => images.size > 0));
    },
    /** 每种图有几张。 @returns {Record<string, number>} */
    counts: () => Object.fromEntries([...books].map(([kind, book]) => [kind, [...book.values()].reduce((sum, images) => sum + images.size, 0)])),
  };
  for (const key of keys) index.add(key);
  return index;
}
