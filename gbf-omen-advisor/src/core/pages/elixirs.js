/**
 * 回复道具：每天第一次打开道具页时记一笔，看看每天用掉多少。
 */
import { gameDay, listOf, toNumber } from './read.js';

export const ELIXIRS = { full: { id: 1, label: '大红' }, half: { id: 2, label: '小红' }, balm: { id: 3, label: '粉盒' }, berry: { id: 5, label: '豆子' } };
const MAX_DAYS = 400;

export const elixirs = {
  /** 从旧到新，一天一笔。 @type {{day: string, at: number, full: number, half: number, balm: number, berry: number}[]} */
  initial: [],
  on: {
    recoveryItems(state, { response }, { now, miss }) {
      const items = listOf(listOf(response)[0]);
      if (items.length === 0) {
        miss('回复道具的数量');
        return state;
      }
      const day = gameDay(now);
      const amounts = Object.entries(ELIXIRS).map(([key, { id }]) => [key, toNumber(items.find((item) => Number(item.item_id) === id)?.number) ?? 0]);
      // 同一天再打开，更新成最新的数量，这样差别都算在对的那天。
      return [...state.filter((entry) => entry.day !== day), { day, at: now, ...Object.fromEntries(amounts) }].slice(-MAX_DAYS);
    },
  },
  actions: {
    remove: (state, day) => state.filter((entry) => entry.day !== day),
  },
};

/** 从新到旧，带上和前一笔的差别。 */
export function viewElixirs(entries) {
  if (entries.length === 0) return null;
  const rows = entries.map((entry, i) => {
    const previous = entries[i - 1];
    const amounts = Object.keys(ELIXIRS).map((key) => ({ key, count: entry[key], change: previous ? entry[key] - previous[key] : null }));
    return { day: entry.day, at: entry.at, amounts };
  });
  return { at: entries.at(-1).at, latest: rows.at(-1), rows: rows.reverse() };
}

/** 复制到表格软件里用，一行一天。 */
export const elixirsAsText = (entries) =>
  [['日期', ...Object.values(ELIXIRS).map(({ label }) => label)], ...entries.map((entry) => [entry.day, ...Object.keys(ELIXIRS).map((key) => entry[key])])].map((cells) => cells.join('\t')).join('\n');
