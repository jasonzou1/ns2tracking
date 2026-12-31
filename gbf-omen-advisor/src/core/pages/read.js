/**
 * 读游戏页面时共用的小工具：数字、「现在/上限」、日期。
 */
import { normalizeText } from '../text.js';
import { parseHtml } from './html.js';

/** 没有数字时是 null。`"1,234"`、`"1234枚"` 都认得。 */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const digits = normalizeText(value).match(/-?\d[\d,]*(?:\.\d+)?/);
  return digits ? Number(digits[0].replaceAll(',', '')) : null;
}

/** @typedef {{count: number, limit: number}} Quota 现在有多少、上限多少 */

/** @returns {Quota|null} 两个数都有才算 */
export function toQuota(count, limit) {
  const [now, most] = [toNumber(count), toNumber(limit)];
  return now === null || most === null ? null : { count: now, limit: most };
}

/** 页面上写成「1,200/5,000」的。 @param {string} text */
export function quotaIn(text) {
  const [count, limit] = String(text ?? '').split('/');
  return toQuota(count, limit);
}

/** 内容页的 HTML 是编过码的。 @returns {import('./html.js').Element|null} */
export function pageOf(response) {
  if (typeof response?.data !== 'string') return null;
  let html = response.data;
  try {
    html = decodeURIComponent(html);
  } catch {
    // 没有编过码，或者里面有单独的百分号，照原样读。
  }
  return parseHtml(html);
}

export const nameOf = (value) => normalizeText(typeof value === 'object' ? (value?.ja ?? value?.en) : value);

/* ---------- 时间 ---------- */

const HOUR = 3_600_000;
/** 日本时间比世界时快 9 小时。 */
const JAPAN = 9 * HOUR;
/** 游戏每天早上 5 点（日本时间）重置。 */
const RESET = 5 * HOUR;

/** 日本时间的日期和时刻，例如 `2026-01-02`、`07:30`。 */
export function japanTime(at) {
  const [date, time] = new Date(at + JAPAN).toISOString().split('T');
  return { date, time: time.slice(0, 5) };
}

/** 属于游戏里的哪一天。凌晨 5 点前算前一天。 */
export const gameDay = (at) => japanTime(at - RESET).date;

/** 某一天日本时间几点的时间戳。 @param {string} date `2026-01-02` */
export const japanClock = (date, hours) => Date.parse(`${date}T00:00:00Z`) - JAPAN + hours * HOUR;

/** 「01:23:45」还剩多少毫秒。 */
export function durationIn(text) {
  const parts = String(text ?? '').split(':').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [hours, minutes, seconds] = parts;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

/** 历史记录里的「12/31 23:59」，日本时间，没写年份。取离现在最近的过去。 */
export function pastMoment(text, now) {
  const match = String(text ?? '').match(/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const [month, day, hours, minutes] = match.slice(1).map(Number);
  const year = Number(japanTime(now).date.slice(0, 4));
  const at = (y) => Date.UTC(y, month - 1, day, hours, minutes) - JAPAN;
  return at(year) > now + 24 * HOUR ? at(year - 1) : at(year);
}

/* ---------- 一层层往里找 ---------- */

/** `dig(value, 'a', 10100, 'b')` 就是 `value.a[10100].b`，中间哪一层没有都返回 undefined。 */
export const dig = (value, ...keys) => keys.reduce((inner, key) => inner?.[key], value);

/** 列表有时写成数组，有时写成编号当键的对象；没有就是空的。 */
export const listOf = (value) => (value !== null && typeof value === 'object' ? Object.values(value) : []);

/** 服务器的布尔值有 true、1、"1" 几种写法。 */
export const isOn = (value) => value === true || Number(value) > 0;
