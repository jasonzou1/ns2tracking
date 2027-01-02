/**
 * 从玩家的浏览器缓存里导入的战斗动画，存的是脚本的原文，要放的时候才去读，见 core/motion。
 */
import { saveEach } from '../core/cache/save.js';
import { readMotion } from '../core/motion/read-motion.js';

/**
 * @typedef {{source: string, version: number}} Stored
 *
 * @typedef {object} OpenedMotion
 * @property {ReturnType<typeof readMotion>} create 造一个新的来放
 * @property {string[]} pictures 用到哪些动作图
 */

/** @param {Awaited<ReturnType<typeof import('./database.js').openDatabase>>['motions']} table */
export async function openMotions(table) {
  let names = new Set(await table.keys());
  /** 名字 → 读好了的 @type {Map<string, Promise<OpenedMotion|null>>} */
  const opened = new Map();
  /** 读不懂的、放到一半出错的，和原因。 @type {Map<string, string>} */
  const problems = new Map();

  async function load(name) {
    const stored = await table.get(name);
    if (!stored) return null;
    try {
      const create = readMotion(name, stored.source);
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
    /** 同一个动画留最新的版本。 @param {import('../core/cache/read-cache.js').FoundMotion[]} batch @returns {Promise<{saved: number, unsaved: number}>} */
    async keep(batch) {
      const better = new Map();
      for (const { motion, source } of batch) {
        const known = better.get(motion.name) ?? (names.has(motion.name) ? await table.get(motion.name) : null);
        if (!known || (known.version <= motion.version && known.source !== source)) better.set(motion.name, { source, version: motion.version });
      }
      const failed = await saveEach([...better], table.put);
      for (const name of better.keys()) {
        if (failed.has(name)) continue;
        names.add(name);
        opened.delete(name);
        problems.delete(name);
      }
      return { saved: better.size - failed.size, unsaved: failed.size };
    },
    /** 别的页改过以后重新看有哪些。 */
    async refresh() {
      names = new Set(await table.keys());
      opened.clear();
      problems.clear();
    },
    async clear() {
      await table.clear();
      names = new Set();
      opened.clear();
      problems.clear();
    },
  };
}
