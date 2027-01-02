/**
 * 从玩家自己选的文件夹里找出游戏的图片和战斗动画。
 *
 * 浏览器按网站隔离缓存，扩展的页面不能直接用游戏那边缓存好的图，再引用一次就会重新下载。
 * 所以改成读磁盘上的缓存文件：全程在本机进行，不发请求，也不碰游戏页面。
 * 认得 Chrome 的三种缓存格式，也认得普通的文件夹。别的网站的缓存只看一眼地址就跳过。
 */
import { BLOCK_FILE, readBlockCache } from './block-cache.js';
import { imageKeyOf, imageTypeOf } from './image-key.js';
import { motionOf } from './motion-key.js';
import { readSimpleCache, SIMPLE_FILE } from './simple-cache.js';
import { readSqlCache, SQL_FILE } from './sql-cache.js';
import { Packed, unpackText } from './unpack.js';

/**
 * @typedef {object} CacheEntry
 * @property {string} url
 * @property {() => Promise<Blob|null>} body 要用时才去读内容
 *
 * @typedef {{path: string, blob: Blob}} CacheFile path 是相对于所选文件夹的路径
 *
 * @typedef {object} FoundImage
 * @property {import('./image-key.js').ImageKey} image
 * @property {Blob} blob
 *
 * @typedef {object} FoundMotion
 * @property {{name: string, version: number}} motion
 * @property {string} source
 *
 * @typedef {object} Progress
 * @property {number} seen    看过几项
 * @property {number} found   找到几张图
 * @property {number} motions 找到几个动画
 * @property {number} broken  几处读不出来
 * @property {string[]} packed 有的动画用这几种方式压缩，还解不开
 */

/** 普通的文件，路径就当作地址。 */
async function* readPlainFiles(files) {
  for (const { path, blob } of files) yield { url: path, body: async () => blob };
}

const FORMATS = [
  { pattern: SIMPLE_FILE, read: readSimpleCache },
  { pattern: BLOCK_FILE, read: readBlockCache },
  { pattern: SQL_FILE, read: readSqlCache },
  { pattern: /\.(?:jpe?g|png|webp|gif|js)$/i, read: readPlainFiles },
];

const SIGNATURE_LENGTH = 12;

/** 一个文件夹里可能有好几份缓存（不同的浏览器用户），分开读。 */
function* groups(files) {
  for (const { pattern, read } of FORMATS) {
    const folders = new Map();
    for (const file of files) {
      const cut = file.path.lastIndexOf('/') + 1;
      if (!pattern.test(file.path.slice(cut))) continue;
      const folder = file.path.slice(0, cut);
      if (!folders.has(folder)) folders.set(folder, []);
      folders.get(folder).push(file);
    }
    for (const group of folders.values()) yield read(group);
  }
}

/** 读出图片内容，类型按内容判断；不是图片就是 null。 */
async function loadImage(body) {
  const content = await body();
  const type = content && imageTypeOf(new Uint8Array(await content.slice(0, SIGNATURE_LENGTH).arrayBuffer()));
  return type ? new Blob([content], { type }) : null;
}

/** 读出动画的脚本。名字一样但不是动画的（例如找不到文件时的网页）就是 null。 */
async function loadScript(body) {
  const content = await body();
  const source = content && (await unpackText(content));
  return source && /\bcreatejs\b/.test(source) ? source : null;
}

/**
 * @param {CacheFile[]} files
 * @param {(progress: Progress) => void} [onProgress] 每看过一项调用一次
 * @returns {AsyncGenerator<FoundImage|FoundMotion>}
 */
export async function* findGameFiles(files, onProgress = () => {}) {
  const progress = { seen: 0, found: 0, motions: 0, broken: 0 };
  /** @type {Set<string>} */
  const packed = new Set();
  /** 缓存文件随时可能被浏览器改写，读坏一处不影响其他的。 */
  const attempt = async (read) => {
    try {
      return await read();
    } catch (error) {
      if (error instanceof Packed) packed.add(error.format);
      else progress.broken += 1;
      return null;
    }
  };
  for (const entries of groups(files)) {
    for (let next = await attempt(() => entries.next()); next && !next.done; next = await attempt(() => entries.next())) {
      const { url, body } = next.value;
      progress.seen += 1;
      const motion = motionOf(url);
      const source = motion && (await attempt(() => loadScript(body)));
      const image = motion ? null : imageKeyOf(url);
      const blob = image && (await attempt(() => loadImage(body)));
      if (source) {
        progress.motions += 1;
        yield { motion, source };
      }
      if (blob) {
        progress.found += 1;
        yield { image, blob };
      }
      onProgress({ ...progress, packed: [...packed] });
    }
  }
}
