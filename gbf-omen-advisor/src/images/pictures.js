/**
 * 从玩家的浏览器缓存里导入的游戏图片：存进本机的数据库，要显示时再取出来。
 * 本机没有的，玩家打开了开关才向游戏的图片服务器要，见 server.js。
 */
import { createImageIndex } from '../core/cache/image-index.js';
import { withServer } from '../core/cache/on-server.js';
import { findImages } from '../core/cache/read-cache.js';
import { CUSTOM } from '../core/practice/faces.js';
import { openDatabase } from './database.js';
import { openServer } from './server.js';

/** 一次写进去这么多张，太多会卡住页面。 */
const BATCH = 50;
/** 至少隔这么久才报告一次进度。 */
const REPORT_EVERY_MS = 150;
/** 一页里多了、少了图片，告诉别的页（侧边栏、另一个练习场）。 */
const CHANNEL = 'gbf-pictures';

/** @typedef {{blob: Blob, quality: number}} Stored */

/** @param {() => void} [onChange] 图片多了、少了，要重新显示 */
export async function openPictures(onChange = () => {}) {
  const [{ images: table }, server] = await Promise.all([openDatabase(), openServer(onChange)]);
  let index = createImageIndex(await table.keys());
  /** 图片的键 → 显示用的地址 */
  const urls = new Map();
  const channel = new BroadcastChannel(CHANNEL);
  const tellOthers = () => channel.postMessage('changed');

  function forget(key) {
    URL.revokeObjectURL(urls.get(key));
    urls.delete(key);
  }

  channel.onmessage = async () => {
    index = createImageIndex(await table.keys());
    for (const key of [...urls.keys()]) if (!index.has(key)) forget(key);
    onChange();
  };

  async function load(key) {
    const stored = await table.get(key);
    if (!stored) return null;
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(stored.blob));
    return urls.get(key);
  }

  /** 同一张图留画质最高的。 @param {import('../core/cache/read-cache.js').FoundImage[]} batch @returns {Promise<number>} 新存了几张 */
  async function keep(batch) {
    const better = new Map();
    for (const { image, blob } of batch) {
      const known = better.get(image.key) ?? (index.has(image.key) ? await table.get(image.key) : null);
      if (!known || known.quality < image.quality) better.set(image.key, { blob, quality: image.quality });
    }
    await table.put([...better]);
    for (const key of better.keys()) {
      index.add(key);
      forget(key);
    }
    return better.size;
  }

  return {
    /** 导入过的。 */
    get index() {
      return index;
    },
    /** 找一张图用它：缺的图会不会向服务器要，看开关。 @returns {import('../core/cache/image-index.js').Finder} */
    get finder() {
      return server.isOn ? withServer(index, server.missing) : index;
    },
    /** 缺的图向服务器要。 */
    get isOnDemand() {
      return server.isOn;
    },
    turnOnDemand: server.turn,
    /** 已经取出来过的马上就有地址，不会闪一下。 @param {string} key @param {HTMLImageElement} image */
    show(key, image) {
      const known = urls.get(key);
      if (known) image.src = known;
      else if (index.has(key)) load(key).then((url) => url && (image.src = url));
      else server.show(key, image);
      return image;
    },
    /**
     * 从选中的文件里找出游戏的图片存起来。
     * @param {import('../core/cache/read-cache.js').CacheFile[]} files
     * @param {(progress: {seen: number, found: number, broken: number, saved: number}) => void} onProgress
     */
    async importFrom(files, onProgress) {
      let progress = { seen: 0, found: 0, broken: 0 };
      let [saved, reported] = [0, 0];
      const report = () => onProgress({ ...progress, saved });
      let batch = [];
      const images = findImages(files, (latest) => {
        progress = latest;
        if (performance.now() - reported < REPORT_EVERY_MS) return;
        reported = performance.now();
        report();
      });
      for await (const image of images) {
        batch.push(image);
        if (batch.length < BATCH) continue;
        saved += await keep(batch);
        batch = [];
      }
      saved += await keep(batch);
      report();
      if (saved > 0) tellOthers();
    },
    /** 玩家自己的一张图片。 @param {Blob} file @returns {Promise<string>} 图片的键 */
    async addOwn(file) {
      const key = `${CUSTOM}//${crypto.randomUUID()}`;
      await table.put([[key, { blob: new Blob([file], { type: file.type }), quality: 0 }]]);
      index.add(key);
      tellOthers();
      return key;
    },
    /** @param {string} key */
    async remove(key) {
      await table.remove(key);
      index.remove(key);
      forget(key);
      tellOthers();
    },
    async clear() {
      await table.clear();
      index = createImageIndex();
      for (const key of [...urls.keys()]) forget(key);
      tellOthers();
    },
  };
}
