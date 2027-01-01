/**
 * 沙盒的肉鸽：地图走到哪了、队伍还剩多少 HP、拿到了哪些导本、商店卖什么。
 */
import { CLEARED, CURSED, INCIDENTS, KEY_BOOKS, NODE_KINDS, SPECIAL } from '../../data/dungeon.js';
import { elementLabel } from '../elements.js';
import { characterPicture } from '../pictures.js';
import { dig, isOn, listOf, nameOf, toNumber } from './read.js';

/** 每走一步，服务器会列出发生了什么，这是里面用得到的几种。 */
const [WARP, CLEAR, FOCUS, GAIN, OFFER, LOSE] = [5, 7, 11, 400, 401, 402];
/** 结算页里表示导本的种类。 */
const BOOK_REWARD = 4;

/**
 * @typedef {object} Node
 * @property {number} id
 * @property {number} type     见 data/dungeon.js 的 NODE_KINDS
 * @property {number} x
 * @property {number} y
 * @property {number[]} next   连着哪些格子
 * @property {number|null} incident 特殊事件是哪一种
 *
 * @typedef {{name: string, rarity: number}} Book
 */

const readNode = (raw) => ({
  id: Number(raw.node_id),
  type: Number(raw.node_type),
  x: Number(raw.position_x),
  y: Number(raw.position_y),
  next: listOf(raw.adjacent_node_ids).map(Number),
  incident: toNumber(raw.special_incident_id),
});

const readParty = (list) => listOf(list).map(({ attribute, image_id: image, max_hp: hpMax, hp }) => ({ element: elementLabel(attribute), image: String(image ?? ''), hp: toNumber(hp) ?? 0, hpMax: toNumber(hpMax) ?? 0 }));

/** 名字里的 `@@` 是换行的位置。 */
const bookName = (name) => nameOf(name).replaceAll('@@', '');

const changeNodes = (state, ids, change) => (ids.length === 0 ? state : { ...state, nodes: state.nodes.map((node) => (ids.includes(node.id) ? { ...node, ...change } : node)) });

function addBooks(state, ids, count = 1) {
  const books = { ...state.books };
  for (const id of ids) books[id] = Math.max(0, (books[id] ?? 0) + count);
  return ids.length === 0 ? state : { ...state, books };
}

const learnBooks = (state, list) => ({ ...state, known: { ...state.known, ...Object.fromEntries(list.filter(({ name }) => name).map(({ status_id: id, name, rarity }) => [id, { name: bookName(name), rarity: Number(rarity) }])) } });

const bookIds = (list) => listOf(list).map(({ status_id: id }) => Number(id));

function follow(state, step) {
  const cleared = listOf(step.delete_node_ids).map(Number);
  const list = listOf(step.status_list);
  const next = step.after_party_status ? { ...state, party: readParty(step.after_party_status) } : state;
  switch (Number(step.action_type)) {
    case WARP:
      return changeNodes({ ...next, current: Number(step.warp_node_id) }, cleared, { type: CLEARED });
    case CLEAR:
      return changeNodes(next, cleared, { type: CLEARED });
    case FOCUS:
      return step.special_incident_id ? changeNodes(next, [Number(step.node_id)], { incident: Number(step.special_incident_id) }) : next;
    case GAIN:
      return addBooks(learnBooks(next, list), bookIds(list));
    case OFFER:
      return learnBooks(next, list);
    case LOSE:
      return addBooks(next, bookIds(list), -1);
    default:
      return next;
  }
}

const followAll = (state, response) => listOf(response?.action_scenario_list).reduce(follow, state);
const hasGain = (response) => listOf(response?.action_scenario_list).some(({ action_type: type }) => Number(type) === GAIN);

/** 地址的最后一段 → 怎么读。 */
const READERS = {
  start_dungeon: (state) => ({ ...dungeon.initial, known: state.known, starred: state.starred }),
  index(state, { response }) {
    const map = dig(response, 'option', 'dungeon');
    return map?.node_list ? { ...state, current: Number(map.current_node_id), nodes: listOf(map.node_list).map(readNode) } : state;
  },
  dungeon_shop_lineup: (state, { response }) => ({
    ...state,
    shop: listOf(response?.item_list).map((item) => ({ lineup: Number(item.lineup_id), book: toNumber(item.status_id), text: bookName(item.comment || item.item_comment), price: toNumber(item.price) ?? 0, isSold: !isOn(item.can_purchase) })),
  }),
  purchase_dungeon_shop_item(state, { request }) {
    const item = state.shop.find(({ lineup }) => lineup === Number(request?.lineup_id));
    if (!item) return state;
    const next = { ...state, shop: state.shop.map((other) => (other === item ? { ...other, isSold: true } : other)) };
    return item.book === null ? next : addBooks(next, [item.book]);
  },
  party_status: (state, { response }) => ({ ...state, party: readParty(response?.party ?? response) }),
  move_node: followMove,
  proceed_node_event: followMove,
  incident_choose: (state, { response }) => followAll(state, response),
  finish_node_event(state, { response }) {
    const done = isOn(response?.is_delete_node) ? changeNodes(state, [state.current], { type: CLEARED }) : state;
    const appeared = listOf(response?.special_incident_appearance_info).flatMap(({ appearance_list: list }) => listOf(list));
    return appeared.reduce((next, { node_id: id, special_incident_id: incident }) => changeNodes(next, [Number(id)], { type: SPECIAL, incident: Number(incident) }), done);
  },
  proceed_node_event_spacebook_status_add(state, { request, response }) {
    const next = followMove(state, { response });
    // 返回的步骤里已经写了「获得」的，不要再加一次。
    return hasGain(response) ? next : addBooks(next, listOf(request?.status_ids).map(Number));
  },
  proceed_node_event_spacebook_status_remove: followMove,
  spacebook_status_list(state, { response }) {
    const list = listOf(response?.status_list);
    // 没写数量的是图鉴，不是手上的。
    if (list.length === 0 || list.some(({ num }) => !num)) return learnBooks(state, list);
    return { ...learnBooks(state, list), books: Object.fromEntries(list.map(({ status_id: id, num }) => [id, Number(num)])) };
  },
};

function followMove(state, { response }) {
  const current = toNumber(response?.after_current_node_id);
  return followAll(current === null ? state : { ...state, current }, response);
}

export const dungeon = {
  initial: {
    /** @type {number|null} */
    at: null,
    /** 现在站在哪一格。 @type {number|null} */
    current: null,
    /** @type {Node[]} */
    nodes: [],
    party: [],
    /** 手上的导本：编号 → 几本。 @type {Record<string, number>} */
    books: {},
    /** 见过的导本叫什么。 @type {Record<string, Book>} */
    known: {},
    shop: [],
    /** 玩家标了星的导本。 @type {number[]} */
    starred: [],
  },
  on: {
    dungeon(state, event, { now }) {
      const name = event.path.split('/').findLast((part) => Object.hasOwn(READERS, part));
      const next = name ? READERS[name](state, event) : state;
      return next === state ? state : { ...next, at: now };
    },
    /** 打赢之后也会给导本。 */
    result(state, { response }, { now }) {
      const rewards = listOf(dig(response, 'option', 'result_data', 'arcarum3', 'reward_list')).filter(({ reward_type: type }) => Number(type) === BOOK_REWARD);
      const ids = rewards.flatMap(({ detail }) => bookIds(detail));
      return ids.length > 0 ? { ...addBooks(state, ids), at: now } : state;
    },
  },
  actions: {
    toggleStar: (state, id) => ({ ...state, starred: state.starred.includes(id) ? state.starred.filter((other) => other !== id) : [...state.starred, id] }),
    clear: (state) => ({ ...dungeon.initial, known: state.known, starred: state.starred }),
  },
};

/* ---------- 显示 ---------- */

export const nodeLabel = ({ type, incident }) => (type === SPECIAL && INCIDENTS[incident]) || NODE_KINDS[type]?.label || (type === CLEARED ? '已经走完' : `格子 ${type}`);

/** 从现在的位置走到每一格要几步。 @returns {Map<number, number>} */
export function stepsFrom(nodes, start) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const steps = new Map(byId.has(start) ? [[start, 0]] : []);
  for (const id of steps.keys()) {
    for (const next of byId.get(id).next) if (byId.has(next) && !steps.has(next)) steps.set(next, steps.get(id) + 1);
  }
  return steps;
}

/** 不在里面的排最后。 */
const rankIn = (order, value) => (order.includes(value) ? order.indexOf(value) : order.length);
/** 越要紧的越靠前。 */
const NODE_ORDER = [1, 4, 11, 3, 2, 5, 6, 7, 8, 9, SPECIAL];
const RARITY_ORDER = [3, 2, 1, CURSED];

/** 每种格子还有几个、最近的要走几步。特殊事件按是哪一种分开。 */
function summarizeNodes({ nodes, current }) {
  const steps = stepsFrom(nodes, current);
  const kinds = new Map();
  for (const node of nodes.filter(({ type }) => type !== CLEARED)) {
    const label = nodeLabel(node);
    const { count = 0, nearest = null } = kinds.get(label) ?? {};
    const distance = steps.get(node.id) ?? null;
    kinds.set(label, { label, type: node.type, count: count + 1, nearest: nearest === null || (distance !== null && distance < nearest) ? distance : nearest });
  }
  return [...kinds.values()].sort((a, b) => rankIn(NODE_ORDER, a.type) - rankIn(NODE_ORDER, b.type));
}

/** @param {typeof dungeon.initial} state */
export function viewDungeon(state) {
  if (state.at === null) return null;
  const books = Object.entries(state.books)
    .filter(([, count]) => count > 0)
    .map(([id, count]) => ({ id: Number(id), count, name: state.known[id]?.name ?? `导本 ${id}`, rarity: state.known[id]?.rarity ?? 0, isStarred: state.starred.includes(Number(id)) }))
    .sort((a, b) => Number(b.isStarred) - Number(a.isStarred) || rankIn(RARITY_ORDER, a.rarity) - rankIn(RARITY_ORDER, b.rarity) || a.id - b.id);
  return {
    at: state.at,
    party: state.party.map((member, i) => ({ ...member, picture: characterPicture(member, i === 0) })),
    nodes: state.nodes.map((node) => ({ ...node, label: nodeLabel(node), isCurrent: node.id === state.current })),
    kinds: summarizeNodes(state),
    books,
    keys: KEY_BOOKS.map(({ label, books: ids, unit }) => {
      const amount = Object.entries(ids).reduce((sum, [id, each]) => sum + (state.books[id] ?? 0) * each, 0);
      return { label, amount, text: amount > 0 && unit ? `+${amount}${unit}` : '' };
    }),
    shop: state.shop.map((item) => ({ ...item, count: item.book === null ? 0 : (state.books[item.book] ?? 0), rarity: state.known[item.book]?.rarity ?? 0 })),
  };
}
