/**
 * 主页上有哪些卡片、怎么排，由玩家决定。
 */

/** 卡片的名字，和要打开游戏的哪个页面才有资料。 */
export const HOME_CARDS = {
  raids: { label: '参加中的副本', source: '多人战列表 → 参加中' },
  expedition: { label: '探险队', source: '首页 → 碧的探险队' },
  daily: { label: '今天打了什么', source: '打一场副本' },
  events: { label: '活动', source: '各个活动的首页' },
  wallet: { label: '抽卡资源', source: '抽卡页' },
  points: { label: '点数', source: '首页' },
  goals: { label: '素材目标', source: '首页（先在游戏里登记想要的道具）' },
  skips: { label: '扫荡', source: '副本 → 扫荡列表' },
  elixirs: { label: '回复道具', source: '道具 → 回复道具' },
};
const DEFAULT_ORDER = Object.keys(HOME_CARDS);

/** 按玩家排的顺序，新增加的卡片排在最后。 */
export function orderCards({ order, hidden }) {
  const known = order.filter((id) => id in HOME_CARDS);
  return [...known, ...DEFAULT_ORDER.filter((id) => !known.includes(id))].map((id) => ({ id, label: HOME_CARDS[id].label, isHidden: hidden.includes(id) }));
}

export const layout = {
  /** @type {{order: string[], hidden: string[]}} */
  initial: { order: DEFAULT_ORDER, hidden: [] },
  on: {},
  actions: {
    /** 往前或往后挪一格。 @param {{id: string, by: -1|1}} payload */
    move(state, { id, by }) {
      const order = orderCards(state).map((item) => item.id);
      const from = order.indexOf(id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= order.length) return state;
      [order[from], order[to]] = [order[to], order[from]];
      return { ...state, order };
    },
    toggle: ({ order, hidden }, id) => ({ order, hidden: hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id] }),
  },
};
