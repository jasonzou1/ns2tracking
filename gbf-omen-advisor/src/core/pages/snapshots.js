/**
 * 存下来比较用的队伍。编队页每次打开都会更新，要和更早的样子比就得先存一份。
 */
const MAX_SNAPSHOTS = 12;

export const snapshots = {
  /** 最近存的在前。 @type {{key: string, at: number, party: import('../party.js').Party}[]} */
  initial: [],
  on: {},
  actions: {
    add: (state, { before: _, ...party }, now) => [{ key: `${party.id}@${now}`, at: now, party }, ...state].slice(0, MAX_SNAPSHOTS),
    remove: (state, key) => state.filter((snapshot) => snapshot.key !== key),
  },
};
