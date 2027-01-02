/**
 * 推送和没见过的接口长什么样。队友放的技能写在哪条消息里还不知道，要靠真正打一场时记下的格式才能接着做。
 * 只记字段名、类型，和一看就是编号、代号的短值；名字、账号、聊天内容一概不记。只存在本机，导出诊断文件时才会带上。
 */

/** 说的是谁、写了什么，只记类型。 */
const PERSONAL = /user|viewer|nick|player|member|guild|friend|comment|text|content|message|stamp|token|session|image|url|raid_id|battle_id|battle_key|twitter/i;
/** 名字里只有技能、状态这些的可以记。 */
const NAMED = /name/i;
const HARMLESS_NAME = /abilit|skill|summon|status|effect|boss|monster|enemy/i;
/** 小写的代号，例如 `boss_gauge`。 */
const IS_CODE = /^[a-z][a-z\d_-]{0,30}$/;
/** 短的编号，例如 `1032_43`。长的可能是账号。 */
const IS_SHORT_ID = /^-?\d{1,5}(?:_\d{1,5}){0,3}$/;
/** 编号当键的，编号可能是账号，不写出来，只看其中一个。 */
const IS_ID_KEY = /^\d+(?:_\d+)*$/;

const MAX_DEPTH = 6;
const MAX_KEYS = 40;
const MAX_CHARS = 6000;
/** 每种消息留几个不一样的样子。 */
const MAX_SHAPES = 4;
const MAX_KINDS = 40;

/**
 * @typedef {object} Heard
 * @property {number} count
 * @property {number} at 最近一次
 * @property {any[]} shapes 见过的几种样子
 *
 * @typedef {object} Probe
 * @property {{isFound: boolean, client: string, modules: number, names: string[], at: number}|null} link 页面脚本找没找到连接，见 content/page-hook.js
 * @property {Record<string, number>} names   消息外面那层的名字 → 听到几次
 * @property {Record<string, Heard>} kinds    消息里面的每一样
 * @property {Record<string, Heard>} strangers 没见过的战斗接口
 * @property {{text: string, at: number}|null} error 最近一次读不懂时出的错
 */

/** @type {Probe} */
export const emptyProbe = () => ({ link: null, names: {}, kinds: {}, strangers: {}, error: null });

function plain(value, key) {
  const type = typeof value;
  if (PERSONAL.test(key) || (NAMED.test(key) && !HARMLESS_NAME.test(key))) return type;
  if (type === 'boolean') return value;
  if (type === 'number') return Math.abs(value) < 100_000 ? value : type;
  if (type !== 'string') return type;
  return value === '' || IS_CODE.test(value) || IS_SHORT_ID.test(value) || (NAMED.test(key) && value.length <= 40) ? value : type;
}

/** @param {string} key 放在哪个字段里，列表里的跟着列表走 */
function sketch(value, key, depth = MAX_DEPTH) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return plain(value, key);
  if (depth === 0) return '…';
  if (Array.isArray(value)) return value.slice(0, 2).map((item) => sketch(item, key, depth - 1));
  const entries = Object.entries(value);
  const named = entries.filter(([name]) => !IS_ID_KEY.test(name)).slice(0, MAX_KEYS);
  const byId = entries.find(([name]) => IS_ID_KEY.test(name));
  return Object.fromEntries([...named, ...(byId ? [['#', byId[1]]] : [])].map(([name, item]) => [name, sketch(item, name === '#' ? key : name, depth - 1)]));
}

/** 只看有哪些字段、是什么类型，里面的值不一样不算新的。 */
function formOf(value) {
  if (Array.isArray(value)) return value.length > 0 ? [formOf(value[0])] : [];
  return value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, formOf(item)])) : '';
}
const sameForm = (a, b) => JSON.stringify(formOf(a)) === JSON.stringify(formOf(b));

/** @returns {{book: Record<string, Heard>, isNews: boolean}} isNews 是说见到了没见过的样子 */
function add(book, name, value, key, at) {
  const known = book[name];
  if (!known && Object.keys(book).length >= MAX_KINDS) return { book, isNews: false };
  const { count = 0, shapes = [] } = known ?? {};
  const shape = sketch(value, key);
  const isNews = !known || (shapes.length < MAX_SHAPES && !shapes.some((other) => sameForm(other, shape)));
  const isSmall = isNews && JSON.stringify(shape).length <= MAX_CHARS;
  return { book: { ...book, [name]: { count: count + 1, at, shapes: isNews ? [...shapes, isSmall ? shape : formOf(shape)] : shapes } }, isNews };
}

/** 听到一条消息。 @returns {{probe: Probe, isNews: boolean}} */
export function noteMessage(probe, name, body, at) {
  const label = name.slice(0, 40);
  const parts = body !== null && typeof body === 'object' && !Array.isArray(body) ? Object.entries(body) : [[`(${Array.isArray(body) ? 'list' : typeof body})`, body]];
  let { kinds } = probe;
  let isNews = !Object.hasOwn(probe.names, label);
  for (const [kind, value] of parts) {
    const added = add(kinds, IS_ID_KEY.test(kind) ? '#' : kind, value, kind, at);
    kinds = added.book;
    isNews ||= added.isNews;
  }
  const names = isNews && Object.keys(probe.names).length >= MAX_KINDS ? probe.names : { ...probe.names, [label]: (probe.names[label] ?? 0) + 1 };
  return { probe: { ...probe, names, kinds }, isNews };
}

/** 页面脚本说找没找到连接。 @returns {{probe: Probe, isNews: boolean}} */
export const noteLink = (probe, { isFound, client, modules, names }, at) => ({
  probe: { ...probe, link: { isFound: isFound === true, client: String(client), modules: Number(modules) || 0, names: (Array.isArray(names) ? names : []).map(String).slice(0, 40), at } },
  isNews: true,
});

/** 没见过的战斗接口。 @returns {{probe: Probe, isNews: boolean}} */
export function noteStranger(probe, { path, request, response }, at) {
  const name = path.split('/').filter((part) => part && !/^\d+$/.test(part)).slice(-2).join('/');
  const { book, isNews } = add(probe.strangers, name, { request, response }, '', at);
  return { probe: { ...probe, strangers: book }, isNews };
}

/** 读推送时出了错：只记错在哪一行代码，不记消息本身。 @returns {{probe: Probe, isNews: boolean}} */
export const noteError = (probe, error, at) => ({ probe: { ...probe, error: { text: String(error?.stack ?? error).slice(0, 600), at } }, isNews: true });
