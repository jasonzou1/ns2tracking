/**
 * 从玩家的浏览器缓存里导入的战斗动画，存的是脚本的原文，要放的时候才去读，见 core/motion。
 */
import { readMotion } from '../core/motion/read-motion.js';
import { ScriptError } from '../core/motion/script.js';

/** @typedef {{source: string, version: number}} Stored */

/** @param {Awaited<ReturnType<typeof import('./database.js').openDatabase>>['motions']} table */
export async function openMotions(table) {
  let names = new Set(await table.keys());
  /** 名字 → 读好了的 @type {Map<string, ReturnType<typeof load>>} */
  const opened = new Map();
  /** 读不懂的和原因。 @type {Map<string, string>} */
  const problems = new Map();

  async function load(name) {
    const stored = await table.get(name);
    try {
      return stored ? readMotion(name, stored.source) : null;
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      problems.set(name, error.message);
      return null;
    }
  }

  return {
    /** 有哪些动画。 */
    get names() {
      return names;
    },
    problems,
    /** 读一个动画，没有或者读不懂是 null。 @param {string} name */
    open(name) {
      if (!names.has(name)) return Promise.resolve(null);
      if (!opened.has(name)) opened.set(name, load(name));
      return opened.get(name);
    },
    /** 同一个动画留最新的版本。 @param {import('../core/cache/read-cache.js').FoundMotion[]} batch @returns {Promise<number>} 新存了几个 */
    async keep(batch) {
      const better = new Map();
      for (const { motion, source } of batch) {
        const known = better.get(motion.name) ?? (names.has(motion.name) ? await table.get(motion.name) : null);
        if (!known || (known.version <= motion.version && known.source !== source)) better.set(motion.name, { source, version: motion.version });
      }
      await table.put([...better]);
      for (const name of better.keys()) {
        names.add(name);
        opened.delete(name);
        problems.delete(name);
      }
      return better.size;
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
