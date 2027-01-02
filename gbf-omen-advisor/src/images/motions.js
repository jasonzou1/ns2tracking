/**
 * 存在本机的战斗动画：从玩家的浏览器缓存里导入的，和从服务器下载的。存的是脚本的原文，要放的时候才去读，见 core/motion。
 */
import { saveEach } from '../core/cache/save.js';
import { unpackText } from '../core/cache/unpack.js';
import { readMotion } from '../core/motion/read-motion.js';
import { sheetsIn } from '../core/motion/sheets.js';

/**
 * @typedef {object} Stored
 * @property {number} version
 * @property {Uint8Array} [packed] 压缩过的脚本
 * @property {string} [source]     0.9.1 以前存的没有压缩
 *
 * @typedef {object} OpenedMotion
 * @property {ReturnType<typeof readMotion>} create 造一个新的来放
 * @property {string[]} pictures 用到哪些动作图
 */

/** 脚本有几百 KB，压缩以后只有七分之一。 @param {string} source */
const pack = async (source) => new Uint8Array(await new Response(new Blob([source]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
/** @param {Stored} stored */
const sourceOf = ({ source, packed }) => source ?? unpackText(new Blob([packed]));

/** 读不懂的当作一张都不用。 */
function sheetsFrom(name, source) {
  try {
    return sheetsIn(name, source);
  } catch {
    return [];
  }
}

/** @param {{motions: import('./database.js').Table, sheets: import('./database.js').Table}} tables sheets 记着每个动画用哪些动作图，不用把脚本全读一遍才知道 */
export async function openMotions({ motions: table, sheets: sheetTable }) {
  let names = new Set(await table.keys());
  /** 名字 → 读好了的 @type {Map<string, Promise<OpenedMotion|null>>} */
  const opened = new Map();
  /** 读不懂的、放到一半出错的，和原因。 @type {Map<string, string>} */
  const problems = new Map();
  /** 名字 → 动作图，要下载时才读出来。 @type {Map<string, string[]>|null} */
  let sheets = null;

  async function load(name) {
    const stored = await table.get(name);
    if (!stored) return null;
    try {
      const create = readMotion(name, await sourceOf(stored));
      return { create, pictures: create().pictures };
    } catch (error) {
      giveUp(name, error);
      return null;
    }
  }
  /** 以后都当作没有这个动画。 @param {string} name @param {Error} error */
  function giveUp(name, error) {
    problems.set(name, error.message);
    opened.set(name, Promise.resolve(null));
  }
  const loadSheets = async () => void (sheets = new Map(await sheetTable.entries()));
  async function rememberSheets(entries) {
    await sheetTable.put(entries);
    for (const [name, list] of entries) sheets?.set(name, list);
  }

  return {
    /** 有哪些动画。 */
    get names() {
      return names;
    },
    problems,
    giveUp,
    /** 读一个动画，没有或者读不懂是 null。 @param {string} name @returns {Promise<OpenedMotion|null>} */
    open(name) {
      if (!names.has(name)) return Promise.resolve(null);
      if (!opened.has(name)) opened.set(name, load(name));
      return opened.get(name);
    },
    /** 用 sheetsOf 之前要先读出来。 */
    loadSheets,
    /** 一个动画用哪些动作图，还没看过是 null。 @param {string} name @returns {string[]|null} */
    sheetsOf: (name) => sheets?.get(name) ?? null,
    /** 看一遍用哪些动作图，记下来。 @param {string} name @returns {Promise<string[]>} */
    async readSheets(name) {
      const stored = await table.get(name);
      const list = stored ? sheetsFrom(name, await sourceOf(stored)) : [];
      await rememberSheets([[name, list]]);
      return list;
    },
    /** 同一个动画留最新的版本。 @param {import('../core/cache/read-cache.js').FoundMotion[]} batch @returns {Promise<{saved: number, unsaved: number}>} */
    async keep(batch) {
      /** @type {Map<string, {source: string, version: number}>} */
      const better = new Map();
      for (const { motion, source } of batch) {
        const stored = !better.has(motion.name) && names.has(motion.name) ? await table.get(motion.name) : null;
        const known = better.get(motion.name) ?? (stored && { source: await sourceOf(stored), version: stored.version });
        if (!known || (known.version <= motion.version && known.source !== source)) better.set(motion.name, { source, version: motion.version });
      }
      const packed = await Promise.all([...better].map(async ([name, { source, version }]) => [name, { packed: await pack(source), version }]));
      const failed = await saveEach(packed, table.put);
      const saved = [...better].filter(([name]) => !failed.has(name));
      if (saved.length > 0) await rememberSheets(saved.map(([name, { source }]) => [name, sheetsFrom(name, source)]));
      for (const [name] of saved) {
        names.add(name);
        opened.delete(name);
        problems.delete(name);
      }
      return { saved: saved.length, unsaved: failed.size };
    },
    /** 别的页改过以后重新看有哪些。 */
    async refresh() {
      names = new Set(await table.keys());
      if (sheets) await loadSheets();
      opened.clear();
      problems.clear();
    },
    async clear() {
      await Promise.all([table.clear(), sheetTable.clear()]);
      names = new Set();
      sheets?.clear();
      opened.clear();
      problems.clear();
    },
  };
}
