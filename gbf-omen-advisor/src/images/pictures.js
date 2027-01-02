/**
 * 存在本机的游戏图片和战斗动画：从玩家的浏览器缓存里导入，或者从游戏的文件服务器下载，要显示时再取出来。
 * 联网的事都要玩家自己打开、自己点，见 server.js。
 */
import { fetchAll } from '../core/cache/fetch-all.js';
import { createImageIndex } from '../core/cache/image-index.js';
import { withServer } from '../core/cache/on-server.js';
import { findGameFiles } from '../core/cache/read-cache.js';
import { saveEach } from '../core/cache/save.js';
import { CUSTOM } from '../core/practice/faces.js';
import { openDatabase } from './database.js';
import { openDepot } from './depot.js';
import { openMotions } from './motions.js';
import { openServer } from './server.js';

/** 一次写进去这么多，太多会卡住页面。 */
const BATCH = 50;
/** 至少隔这么久才报告一次进度。 */
const REPORT_EVERY_MS = 150;
/** 一页里多了、少了图片，告诉别的页（侧边栏、另一个练习场）。 */
const CHANNEL = 'gbf-pictures';
/** 同一时间只让一页下载。 */
const DOWNLOADING = 'gbf-download';
/** 下载的时候每秒有好多个，隔一会儿才重新显示一次、告诉别的页一次。 */
const [SHOW_EVERY_MS, TELL_EVERY_MS] = [1_500, 10_000];
/** 下得越久，重新显示得越少：隔的时间是已经下了多久的几分之一，最长半分钟。 */
const [SHOW_SHARE, SHOW_AT_LEAST_MS] = [0.1, 30_000];
/** 从服务器下载的就是画质最高的。 */
const BEST = 2;

/** @typedef {{blob: Blob, quality: number}} Stored */

/** @param {() => void} [onChange] 图片多了、少了，要重新显示 */
export async function openPictures(onChange = () => {}) {
  const [tables, server] = await Promise.all([openDatabase(), openServer(onChange)]);
  const { images: table, absent } = tables;
  const motions = await openMotions(tables);
  let index = createImageIndex(await table.keys());
  /** 图片的键 → 显示用的地址 */
  const urls = new Map();
  const channel = new BroadcastChannel(CHANNEL);
  const tellOthers = () => channel.postMessage('changed');

  function forget(key) {
    URL.revokeObjectURL(urls.get(key));
    urls.delete(key);
  }

  /** 本地缓存库里有什么，要下载时才看。 @type {ReturnType<typeof openDepot>|null} */
  let depot = null;
  const library = () => (depot ??= openDepot({ images: { has: (key) => index.has(key), put: putImage }, motions, absent }));

  channel.onmessage = async () => {
    index = createImageIndex(await table.keys());
    await motions.refresh();
    depot = null;
    for (const key of [...urls.keys()]) if (!index.has(key)) forget(key);
    onChange();
  };

  async function urlOf(key) {
    const stored = await table.get(key);
    if (!stored) return null;
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(stored.blob));
    return urls.get(key);
  }

  async function putImage(key, blob) {
    await table.put([[key, { blob, quality: BEST }]]);
    index.add(key);
    forget(key);
  }

  /** 同一张图留画质最高的。 @param {import('../core/cache/read-cache.js').FoundImage[]} batch @returns {Promise<{saved: number, unsaved: number}>} */
  async function keepImages(batch) {
    const better = new Map();
    for (const { image, blob } of batch) {
      const known = better.get(image.key) ?? (index.has(image.key) ? await table.get(image.key) : null);
      if (!known || known.quality < image.quality) better.set(image.key, { blob, quality: image.quality });
    }
    const failed = await saveEach([...better], table.put);
    for (const key of better.keys()) {
      if (failed.has(key)) continue;
      index.add(key);
      forget(key);
    }
    return { saved: better.size - failed.size, unsaved: failed.size };
  }

  return {
    /** 战斗动画。 */
    motions,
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
      else if (index.has(key)) urlOf(key).then((url) => url && (image.src = url));
      else server.show(key, image);
      return image;
    },
    /** 画在画布上用的图，等它读好；没有就是 null。 @param {string} key @returns {Promise<HTMLImageElement|null>} */
    async load(key) {
      const isOwn = index.has(key);
      const url = isOwn ? await urlOf(key) : server.addressOf(key);
      if (!url) return null;
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        return image;
      } catch {
        if (!isOwn) server.missing.add(key);
        return null;
      }
    },
    /**
     * 从选中的文件里找出游戏的图片和动画存起来。
     * @param {import('../core/cache/read-cache.js').CacheFile[]} files
     * @param {(progress: import('../core/cache/guide.js').Imported) => void} onProgress
     */
    async importFrom(files, onProgress) {
      let progress = { seen: 0, found: 0, motions: 0, broken: 0 };
      let [saved, savedMotions, unsaved, reported] = [0, 0, 0, 0];
      const report = () => onProgress({ ...progress, saved, savedMotions, unsaved });
      let batch = [];
      const keep = async () => {
        const [images, scripts] = [batch.filter(({ image }) => image), batch.filter(({ motion }) => motion)];
        batch = [];
        const pictures = await keepImages(images);
        saved += pictures.saved;
        const films = await motions.keep(scripts);
        savedMotions += films.saved;
        unsaved += pictures.unsaved + films.unsaved;
      };
      const found = findGameFiles(files, (latest) => {
        progress = latest;
        if (performance.now() - reported < REPORT_EVERY_MS) return;
        reported = performance.now();
        report();
      });
      try {
        for await (const file of found) {
          batch.push(file);
          if (batch.length >= BATCH) await keep();
        }
        await keep();
      } finally {
        // 中途停下来的话，前面存好的也算数。
        report();
        if (saved + savedMotions > 0) tellOthers();
      }
    },
    /** 本机有哪些、服务器上没有哪些。 @returns {Promise<import('../core/cache/fetch-all.js').Depot>} */
    library,
    /**
     * 从服务器下载，要先允许过，见 server.js 的 askPermission。
     * @param {import('../core/cache/wants.js').Want[]} wants
     * @param {{signal: AbortSignal, onProgress: (progress: import('../core/cache/fetch-all.js').Progress) => void}} options
     * @returns {Promise<import('../core/cache/fetch-all.js').Result|null>} 别的页正在下载时是 null
     */
    download: (wants, options) =>
      navigator.locks.request(DOWNLOADING, { ifAvailable: true }, async (lock) => {
        if (!lock) return null;
        const store = await library();
        const startedAt = performance.now();
        let [shownAt, toldAt] = [startedAt, startedAt];
        async function keep(type, name, content) {
          await store.keep(type, name, content);
          const now = performance.now();
          if (now - shownAt >= Math.min(SHOW_AT_LEAST_MS, Math.max(SHOW_EVERY_MS, (now - startedAt) * SHOW_SHARE))) {
            shownAt = now;
            onChange();
          }
          if (now - toldAt >= TELL_EVERY_MS) {
            toldAt = now;
            tellOthers();
          }
        }
        const result = await fetchAll(wants, { ...store, keep }, options);
        if (result.files > 0) {
          onChange();
          tellOthers();
        }
        return result;
      }),
    /** 玩家自己的一张图片。 @param {Blob} file @returns {Promise<string>} 图片的键 */
    async addOwn(file) {
      const key = `${CUSTOM}//${crypto.randomUUID()}`;
      await table.put([[key, { blob: new Blob([await file.arrayBuffer()], { type: file.type }), quality: 0 }]]);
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
      await Promise.all([table.clear(), motions.clear(), absent.clear()]);
      index = createImageIndex();
      depot = null;
      for (const key of [...urls.keys()]) forget(key);
      tellOthers();
    },
  };
}
