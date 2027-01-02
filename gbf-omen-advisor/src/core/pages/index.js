/**
 * 从游戏页面读到的资料。每个文件管一块，互不影响：其中一块读错了，其他的照常更新。
 */
import { battles } from '../record/battles.js';
import { room } from '../record/room.js';
import { abilities } from './abilities.js';
import { artifacts } from './artifacts.js';
import { characters } from './characters.js';
import { current } from './current.js';
import { daily } from './daily.js';
import { display } from './display.js';
import { drops } from './drops.js';
import { dungeon } from './dungeon.js';
import { elixirs } from './elixirs.js';
import { encounters } from './encounters.js';
import { events } from './events.js';
import { expedition } from './expedition.js';
import { gacha } from './gacha.js';
import { goals } from './goals.js';
import { layout } from './layout.js';
import { loadouts } from './loadouts.js';
import { names } from './names.js';
import { notices } from './notices.js';
import { PAGE_NAMES } from './page-names.js';
import { parties } from './parties.js';
import { pins } from './pins.js';
import { players } from './players.js';
import { points } from './points.js';
import { profile } from './profile.js';
import { quests } from './quests.js';
import { raids, skips } from './raids.js';
import { outline } from './shape.js';
import { snapshots } from './snapshots.js';
import { wallet } from './wallet.js';
import { war } from './war.js';
import { weapons } from './weapons.js';

/**
 * @typedef {object} PageEvent
 * @property {string} endpoint 接口的名字，见 content/page-hook.js
 * @property {string} path     地址，没有网址和问号后面的部分
 * @property {object|null} request
 * @property {object|null} response
 *
 * @typedef {object} Context
 * @property {number} now
 * @property {Record<string, any>} data 所有资料，只能看
 * @property {(what: string, template?: string) => void} miss 应该有却没找到的内容，记下来给玩家看。
 *   本来应该在弹窗模板里的，写上是哪个模板，诊断时看看里面
 *
 * @typedef {object} Store
 * @property {any} initial 还没读到时的样子
 * @property {Record<string, (state: any, event: PageEvent, context: Context) => any>} on
 *   接口名 → 新的内容。不能改传进来的，没有变化就原样返回
 * @property {Record<string, (state: any, payload: any, now: number) => any>} [actions] 玩家在面板上的操作
 */

/** @type {Record<string, Store>} */
export const STORES = {
  // 主页、抽卡、活动
  wallet, points, goals, daily, raids, skips, expedition, elixirs, events, war, gacha, profile,
  // 编队、神器、武器、肉鸽
  parties, current, snapshots, characters, abilities, loadouts, artifacts, weapons, dungeon,
  // 战斗
  room, battles, drops, players, pins, encounters,
  // 别的页面要用来对上号的
  quests, names,
  // 面板自己的
  notices, layout, display,
};

/** 每个页面最近一次读得怎么样。 */
export const REPORTS_KEY = 'pageReports';
/** 一直读得没问题的页面，隔这么久才更新一次时间。战斗中每次行动都会来，不用次次都记。 */
const REPORT_EVERY = 60_000;

/** 还没读到任何东西时的资料。 */
export const emptyPages = () => ({ [REPORTS_KEY]: {}, ...Object.fromEntries(Object.entries(STORES).map(([key, { initial }]) => [key, initial])) });

/** 更新扩展以后可能多出新的项目，补上。 */
export const completePages = (saved) =>
  Object.fromEntries(
    Object.entries(emptyPages()).map(([key, initial]) => {
      const isRecord = initial !== null && typeof initial === 'object' && !Array.isArray(initial);
      return [key, isRecord ? { ...initial, ...saved[key] } : (saved[key] ?? initial)];
    }),
  );

/** 有没有哪一块要看这个接口。 */
export const isPage = (endpoint) => Object.values(STORES).some(({ on }) => Object.hasOwn(on, endpoint));

/**
 * 读一次页面。
 * @param {Record<string, any>} data
 * @param {PageEvent} event
 * @returns {Record<string, any>} 变了的部分
 */
export function readPage(data, event, now) {
  const changes = {};
  const missing = [];
  const templates = new Set();
  const miss = (what, template) => {
    missing.push(what);
    if (template) templates.add(template);
  };
  for (const [key, { on }] of Object.entries(STORES)) {
    if (!Object.hasOwn(on, event.endpoint)) continue;
    try {
      const next = on[event.endpoint](data[key], event, { now, data, miss });
      if (next !== data[key]) changes[key] = next;
    } catch (error) {
      missing.push(`${key}：${error?.message ?? error}`);
    }
  }
  const known = data[REPORTS_KEY][event.endpoint];
  const isKnown = missing.length === 0 && known?.missing.length === 0 && now - known.at < REPORT_EVERY;
  return isKnown ? changes : { ...changes, [REPORTS_KEY]: { ...data[REPORTS_KEY], [event.endpoint]: reportOn(event, { missing, templates: [...templates] }, now) } };
}

function reportOn({ path, response }, { missing, templates }, at) {
  if (missing.length === 0) return { at, missing };
  return { at, missing: [...new Set(missing)], path: path.replace(/\d{5,}/g, '#'), shape: outline(response, templates) };
}

/** 格式和预想的不一样的页面，最近的在前。 @param {Record<string, {at: number, missing: string[]}>} reports */
export const describeReports = (reports) =>
  Object.entries(reports)
    .filter(([, { missing }]) => missing.length > 0)
    .map(([endpoint, report]) => ({ endpoint, label: PAGE_NAMES[endpoint] ?? endpoint, ...report }))
    .sort((a, b) => b.at - a.at);

/** 玩家在面板上改了什么。 @returns {Record<string, any>} 变了的部分 */
export function editPages(data, { store, action, payload }, now) {
  const next = STORES[store].actions[action](data[store], payload, now);
  return next === data[store] ? {} : { [store]: next };
}
