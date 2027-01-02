/**
 * 同时开着的几场战斗。很多人会开两个窗口：一边放着动画，一边在另一场出手。
 * 每个标签页各打各的。换到哪一场，就把那一场的战斗状态、房间、队友的数据都换上来，别的先放在一边；
 * 放在一边的照样听推送，所以一直知道它打到哪里了。
 */
import { ACTIONS, endBattle, updateBosses } from '../battle-state.js';
import { raidIdIn, raidIdOf } from '../pages/quests.js';
import { act, hear, openLive } from './live.js';

/** 放在一边的最多留几场。 */
const MAX_PARKED = 5;
/** 打完了的，过这么久就收掉。 */
const KEEP_OVER_MS = 5 * 60_000;
/** 不知道时限的，这么久没动静就收掉。 */
const KEEP_QUIET_MS = 2 * 3_600_000;
/** 同一场开了两个标签页，两边会听到一样的推送，只听一边的；那一边这么久没声音，就换另一边。 */
const TAKE_OVER_MS = 5000;

/**
 * @typedef {object} Seat 这一场在哪里打
 * @property {number|null} tab    标签页；它已经去打别的了是 null
 * @property {number|null} window 窗口
 * @property {number} at          最近一次自己动手
 *
 * @typedef {object} Fight
 * @property {object|null} state 战斗状态，见 battle-state.js
 * @property {import('../record/room.js').Room|null} room
 * @property {import('./live.js').Live|null} live
 * @property {object|null} view  算好的建议
 * @property {Seat|null} seat
 * @property {{tab: number, at: number}|null} ear 在听哪个标签页的推送
 */

/** 现在这一场的数据。切换时一起换。 */
const FIGHT_KEYS = ['state', 'room', 'live', 'view', 'seat', 'ear'];

/** 和几场战斗有关、关掉浏览器就清空的。`room` 存在别处，见 record/room.js。 */
export const emptyFights = () => ({ state: null, live: null, view: null, seat: null, ear: null, /** @type {Record<string, Fight>} */ parked: {}, /** 标签页 → 在打哪一场 @type {Record<string, string>} */ tabs: {} });

/** 这些接口说的是正在打的某一场。 */
const IN_BATTLE = new Set(['start', ...Object.keys(ACTIONS), 'guard_setting', 'special_skill_setting', 'get_select_if', 'get_hiddenweapon', 'assist_check']);

/** @param {Record<string, any>} data @returns {Fight} */
export const frontOf = (data) => Object.fromEntries(FIGHT_KEYS.map((key) => [key, data[key] ?? null]));
export const raidIn = ({ state, room }) => state?.raidId ?? (room?.raidId || null);
/** @returns {Fight} 现在这一场，或者放在一边的 */
export const fightIn = (data, raidId) => (raidId === raidIn(data) ? frontOf(data) : data.parked[raidId]);

/**
 * 这个事件说的是哪一场。开战时的数据里写着；之后就看是从哪个标签页来的，看不出来才用请求里写的。
 * @param {Record<string, any>} data
 * @param {import('../pages/index.js').PageEvent} event
 * @param {number|null} tab
 * @returns {string|null} 和战斗没关系的、说不出是哪一场的是 null
 */
export function raidFor(data, event, tab) {
  if (!IN_BATTLE.has(event.endpoint)) return null;
  const written = raidIdOf(event);
  if (event.endpoint === 'start') return event.response?.boss ? written : null;
  return data.tabs[tab] ?? (Object.hasOwn(data.parked, written) ? written : raidIn(data));
}

/** 看的是不是现在这一场的结算。两个窗口时，可能是放在一边的那一场打完了。 */
export function isFrontResult(data, { path }, tab) {
  const raidId = raidIdIn(path);
  const front = raidIn(data);
  return raidId === front || (!Object.hasOwn(data.parked, raidId) && (data.tabs[tab] ?? front) === front);
}

/* ---------- 切换 ---------- */

/** 值不值得放在一边等着：还有标签页在打它，或者是没打完的多人战。 */
const isWorthKeeping = ({ state, room, live }, raidId, tabs) => Boolean(state) && (Object.values(tabs).includes(raidId) || (!state.ended && ((room?.limit ?? 1) > 1 || (live?.members.length ?? 0) > 1)));

/** 收掉打完了的、时间到了的、很久没动静的；太多时收掉最早的。 */
export function tidy(parked, now) {
  const lastSeen = ({ live, seat }) => Math.max(live?.heardAt ?? 0, seat?.at ?? 0);
  const isFresh = (fight) => {
    const quiet = now - lastSeen(fight);
    if (fight.state.ended) return quiet < KEEP_OVER_MS;
    return fight.room?.endsAt ? fight.room.endsAt > now : quiet < KEEP_QUIET_MS;
  };
  const kept = Object.entries(parked).filter(([, fight]) => isFresh(fight)).sort(([, a], [, b]) => lastSeen(b) - lastSeen(a)).slice(0, MAX_PARKED);
  return kept.length === Object.keys(parked).length ? parked : Object.fromEntries(kept);
}

/** 这个标签页去打别的了，它原来那一场没有人在看。 */
const leave = (fight, tab) => (tab !== null && fight.seat?.tab === tab ? { ...fight, seat: { ...fight.seat, tab: null } } : fight);

/**
 * 把某一场换上来，现在这一场放到一边。本来就是它时，只更新在哪里打。
 * @param {Record<string, any>} data
 * @param {string} raidId
 * @param {{tab: number|null, window: number|null}} from 事件是从哪个标签页来的
 * @returns {Record<string, any>} 变了的部分
 */
export function bringUp(data, raidId, { tab, window }, now) {
  const tabs = tab === null ? data.tabs : { ...data.tabs, [tab]: raidId };
  const seat = { tab, window, at: now };
  const front = raidIn(data);
  if (front === raidId) return { tabs, seat };
  const { [raidId]: next, ...others } = data.parked;
  const left = frontOf(data);
  const waiting = front !== null && isWorthKeeping(left, front, tabs) ? { ...others, [front]: left } : others;
  const parked = Object.fromEntries(Object.entries(waiting).map(([id, fight]) => [id, leave(fight, tab)]));
  return { ...frontOf({}), ...next, seat, tabs, parked: tidy(parked, now) };
}

/** 看过结算的，不用再放着。 @returns {Record<string, any>} 变了的部分 */
export function putAway(data, raidId) {
  if (!Object.hasOwn(data.parked, raidId)) return {};
  const { [raidId]: _, ...parked } = data.parked;
  return { parked };
}

/**
 * 面板上看哪一场：自己这个窗口里在打的；这个窗口里没有，就看最近出手的那一场。
 * @param {Record<string, any>} data
 * @param {number|null} window 面板在哪个窗口里，单独开着的是 null
 * @param {{raidId: string, instead: string}} [pick] 玩家点了要看的那一场；换了一场打之后就不算数了
 * @returns {{shown: string|null, own: string|null, others: string[]}} own 是没有点过时该看的
 */
export function raidsOn(data, window, pick) {
  const front = raidIn(data);
  const all = [...(front === null ? [] : [front]), ...Object.keys(data.parked)];
  const seatOf = (raidId) => fightIn(data, raidId).seat;
  const here = all.filter((raidId) => window !== null && seatOf(raidId)?.window === window && seatOf(raidId).tab !== null);
  const own = here.sort((a, b) => seatOf(b).at - seatOf(a).at)[0] ?? front;
  const shown = pick?.instead === own && all.includes(pick.raidId) ? pick.raidId : own;
  return { shown, own, others: all.filter((raidId) => raidId !== shown) };
}

/* ---------- 队友的数据 ---------- */

/**
 * 自己的接口返回之后，更新这一场的实时数据。
 * @param {import('./live.js').Live|null} live
 * @param {import('../pages/index.js').PageEvent} event
 * @param {{before: object|null, after: object|null, honor: number}} change honor 是这一场自己一共有多少贡献
 */
export function follow(live, { endpoint, response }, { before, after, honor }, names, now) {
  if (!after || !response) return live;
  if (endpoint === 'start') return response.boss ? openLive(live, response, after, honor, now) : live;
  return live && before && Object.hasOwn(ACTIONS, endpoint) ? act(live, { before, after, honor, response }, names, now) : live;
}

/** 这条推送是哪一场的。同一场开着两个标签页时，只听一边的。 @returns {string|null} 不用听的是 null */
export function raidHeardBy(data, tab, at) {
  const raidId = data.tabs[tab];
  const fight = raidId === undefined ? null : raidId === raidIn(data) ? data : data.parked[raidId];
  if (!fight?.state || !fight.live) return null;
  const isListening = !fight.ear || fight.ear.tab === tab || at - fight.ear.at > TAKE_OVER_MS;
  return isListening ? raidId : null;
}

/**
 * 一条推送之后，这一场变成什么样。
 * @param {Fight} fight
 * @param {import('./push.js').Push} push
 * @param {number} tab
 * @returns {Fight}
 */
export function hearIn(fight, push, names, tab, at) {
  const { state, room, live } = fight;
  const moved = push.bosses.length > 0 ? updateBosses(state, push.bosses) : state;
  const after = push.finished ? endBattle(moved) : moved;
  const heard = hear(live, push, { before: state, after }, names, at);
  const isCrowded = push.joined && heard.members.length > live.members.length;
  const news = {
    ...(isCrowded && { count: room && Math.min(room.limit, room.count + 1) }),
    ...(push.gauge?.value != null && { gauge: { endsAt: null, ...room?.gauge, value: push.gauge.value } }),
  };
  const isRoomChanged = room && Object.keys(news).length > 0;
  return { ...fight, state: after, room: isRoomChanged ? { ...room, ...news } : room, live: heard, ear: { tab, at } };
}
