/**
 * 本机没有的图，在游戏的图片服务器上是哪一张。
 *
 * 这里只按编号推出图片的键，位置见 image-key.js 的 pathOf；服务器上到底有没有，要过才知道，
 * 要不到的记在 `missing` 里，下次换下一个。要不要去要由玩家决定，见 images/server.js。
 */

/** 服务器上有哪些尺寸，没指定时用第一种。没列出来的种类不去要。没有尺寸的是空字符串。 */
const SIZES = {
  npc: ['raid_normal', 's', 'm', 'f', 'quest'],
  leader: ['raid_normal', 's', 'm'],
  weapon: ['m', 's', 'ls'],
  summon: ['m', 's', 'ls', 'qm'],
  enemy: ['m', 's'],
  quest: ['lobby'],
  ability: ['m'],
  status: ['x64'],
  artifact: ['s'],
  item: ['s'],
  background: [''],
  skill: [''],
  total: [''],
  augment: [''],
  bonus: [''],
  job: [''],
};
/** 一个编号最多试这么多种尺寸，免得没有的图也要好几遍。 */
const MOST_SIZES = 2;

/** 编号来自游戏的数据，只认字母、数字和下划线，别的写法拼不进地址。 */
const SAFE = /^\w+(?:\/\w+)*$/;
/** 队员和主角的图分开放，编号的长度不一样，不拿这一种的编号去要那一种的图。 */
const SHAPES = { npc: /^(?:skin\/)?\d{10}(?!\d)/, leader: /^\d{6}(?!\d)/ };
/** 只有编号、没写哪张立绘时，用第一张。 */
const withArt = (kind, name) => (Object.hasOwn(SHAPES, kind) && /^\d+$/.test(name) ? `${name}_01` : name);

/** @param {string} kind @param {string} name @param {string[]} [sizes] 先要这几种尺寸 @returns {string[]} 图片的键 */
export function keysOnServer(kind, name, sizes = []) {
  if (!Object.hasOwn(SIZES, kind) || !SAFE.test(name) || SHAPES[kind]?.test(name) === false) return [];
  const known = SIZES[kind];
  const order = [...new Set([...sizes.filter((size) => known.includes(size)), ...known])];
  return order.slice(0, MOST_SIZES).map((size) => `${kind}/${size}/${withArt(kind, name)}`);
}

/**
 * 本机有这张就用本机的，没有就说出服务器上的那张；服务器上也没有，才用同一个人的别的立绘代替。
 * @param {ReturnType<typeof import('./image-index.js').createImageIndex>} index
 * @param {Set<string>} missing 服务器上没有的
 * @returns {import('./image-index.js').Finder}
 */
export function withServer(index, missing) {
  const ask = (kind, name, sizes) => keysOnServer(kind, name, sizes).find((key) => !missing.has(key)) ?? null;
  return {
    find(kind, names, sizes) {
      for (const name of names) {
        const key = index.find(kind, [name], sizes, true) ?? ask(kind, name, sizes);
        if (key) return key;
      }
      return index.find(kind, names, sizes);
    },
    exact: (kind, name) => index.exact(kind, name) ?? ask(kind, name),
  };
}
