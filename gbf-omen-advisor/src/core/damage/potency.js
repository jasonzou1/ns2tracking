/**
 * 反推的结果。一次反推要算十几毫秒，所以要用到才算，算过的记着，线索或图标的含义变了才重算。
 */
import { readEffects } from './bonuses.js';
import { infer } from './infer.js';

/**
 * @typedef {import('./infer.js').Inferred & {isRough: boolean}} Found
 *   isRough 表示当时的武器盘没有全部认出来，武器技能的加成会混进倍率里
 */

export function createInference() {
  const results = new Map();
  /**
   * @param {import('./observe.js').Evidence} evidence
   * @param {Record<string, string>} icons 图标 → 它是哪一项加成
   * @returns {(book: 'cas'|'skills', key: string) => Found|null} 没有线索时是 null
   */
  return (evidence, icons) => {
    const meaning = JSON.stringify(icons);
    /** 每一项都认得的武器盘，没写暴击就是没有；没读到或者没认全的，就当作不知道暴击率。 */
    const gridOf = (grid) => {
      const effects = evidence.grids[grid] ?? [];
      const { weapons, unknown } = readEffects(effects, icons);
      const isRough = effects.length === 0 || unknown.length > 0;
      return { weapons: isRough ? weapons : { crit: 0, ...weapons }, isRough };
    };
    return (book, key) => {
      const entry = evidence[book][key];
      if (!entry) return null;
      const name = `${book}:${key}`;
      const known = results.get(name);
      if (known?.at === entry.at && known.meaning === meaning) return known.found;
      const found = { ...infer(entry.clues, book, (grid) => gridOf(grid).weapons), isRough: entry.clues.some(({ grid }) => gridOf(grid).isRough) };
      results.set(name, { at: entry.at, meaning, found });
      return found;
    };
  };
}
