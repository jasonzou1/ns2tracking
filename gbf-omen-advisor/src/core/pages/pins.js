/**
 * 战斗页上特别留意的状态：有的话排在最前面，没有的话提醒少了。
 */
export const pins = {
  /** @type {{boss: {id: string, name: string}[], ally: {id: string, name: string}[]}} */
  initial: { boss: [], ally: [] },
  on: {},
  actions: {
    /** @param {{side: 'boss'|'ally', id: string, name: string}} payload */
    toggle(state, { side, id, name }) {
      const known = state[side];
      return { ...state, [side]: known.some((pin) => pin.id === id) ? known.filter((pin) => pin.id !== id) : [...known, { id, name }] };
    },
  },
};

/** 编号里下划线后面是层数、属性等，留意的是同一种状态，不分层数。 */
const kindOf = (id) => id.split('_', 1)[0];

/**
 * 把一个人（或敌人）身上的状态分成留意的、其他的、说不出名字的。
 * 排好的每一项里，`id` 是哪一种，`status` 是连着层数的原编号，找图标要用它。
 * @param {{id: string, name: string, detail: string, count: number}[]} statuses 见 status-names.js 的 statusesOf
 * @param {{id: string, name: string}[]} pinned
 */
export function sortStatuses(statuses, pinned) {
  const isPinned = ({ id }) => pinned.some((pin) => pin.id === kindOf(id));
  const all = statuses.map((status) => ({ ...status, status: status.id, id: kindOf(status.id), isPinned: isPinned(status) }));
  const named = all.filter(({ name }) => name);
  return {
    named: [...named.filter((status) => status.isPinned), ...named.filter((status) => !status.isPinned)],
    missing: pinned.filter(({ id }) => !statuses.some((status) => kindOf(status.id) === id)),
    unknown: all.filter(({ name }) => !name),
  };
}
