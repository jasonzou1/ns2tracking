/**
 * 小型 HTML 读取。
 *
 * 游戏的页面是「一段 HTML + 一份数据」，有些数字只写在 HTML 里。扩展后台没有现成的 HTML 解析，
 * 这里只把文字读成一棵树来查，不会显示或执行里面的任何东西。
 */

/** @typedef {{tag: string, attributes: Record<string, string>, children: (Element|string)[]}} Element */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** 里面的内容照原样当作文字，直到结束标签。游戏把弹窗的模板放在 `<script type="text/template">` 里。 */
const RAW = new Set(['script', 'style', 'textarea', 'title']);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<(\/?)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|[^<]+|</gi;
const ATTRIBUTE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;

function readAttributes(text) {
  const attributes = {};
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) attributes[name.toLowerCase()] ??= decodeEntities(double ?? single ?? bare ?? '');
  return attributes;
}

/** @param {string} source @returns {Element} 最外面套了一层，没有标签名 */
export function parseHtml(source) {
  const root = { tag: '', attributes: {}, children: [] };
  const open = [root];
  TOKEN.lastIndex = 0;
  for (let token = TOKEN.exec(source); token; token = TOKEN.exec(source)) {
    const [text, slash, name, attributes] = token;
    if (name === undefined) {
      if (!text.startsWith('<!')) open.at(-1).children.push(decodeEntities(text));
      continue;
    }
    const tag = name.toLowerCase();
    if (slash) {
      // 多出来的结束标签不管；少写的，跟着外层一起结束。
      const at = open.findLastIndex((element) => element.tag === tag);
      if (at > 0) open.length = at;
      continue;
    }
    const element = { tag, attributes: readAttributes(attributes), children: [] };
    open.at(-1).children.push(element);
    if (RAW.has(tag)) {
      const start = TOKEN.lastIndex;
      const end = source.toLowerCase().indexOf(`</${tag}`, start);
      element.children.push(source.slice(start, end === -1 ? undefined : end));
      TOKEN.lastIndex = end === -1 ? source.length : end;
      if (end === -1) break;
    }
    if (!VOID.has(tag) && !attributes.endsWith('/')) open.push(element);
  }
  return root;
}

const classesOf = ({ attributes }) => (attributes.class ?? '').split(/\s+/).filter(Boolean);

/** 只认一层的写法：`标签#编号.类名[属性]`。 */
function readSelector(selector) {
  const tests = [];
  for (const [, kind, name] of selector.matchAll(/([#.[]?)([\w:-]+)\]?/g)) {
    if (kind === '#') tests.push(({ attributes }) => attributes.id === name);
    else if (kind === '.') tests.push((element) => classesOf(element).includes(name));
    else if (kind === '[') tests.push(({ attributes }) => Object.hasOwn(attributes, name));
    else tests.push(({ tag }) => tag === name);
  }
  return (element) => tests.every((test) => test(element));
}

function* descendants(element) {
  for (const child of element.children) {
    if (typeof child === 'string') continue;
    yield child;
    yield* descendants(child);
  }
}

/** 里面所有符合的元素，按出现顺序。 @param {Element} element @param {string} selector 例如 `div.cnt-zenith.npc` */
export const findAll = (element, selector) => [...descendants(element)].filter(readSelector(selector));

/** 第一个符合的，没有就是 null。 */
export function find(element, selector) {
  const test = readSelector(selector);
  for (const candidate of descendants(element)) if (test(candidate)) return candidate;
  return null;
}

/** 直接的下一层。 */
export const childrenOf = (element) => element.children.filter((child) => typeof child !== 'string');

const rawText = (element) => element.children.map((child) => (typeof child === 'string' ? child : child.tag === 'br' ? '\n' : rawText(child))).join('');

/** 里面的文字，空白合并成一个空格。没有这个元素时是空的。 @param {Element|null} element */
export const textOf = (element) => (element ? rawText(element).replace(/\s+/g, ' ').trim() : '');

/** 放在 `<script type="text/template">` 里的弹窗模板，再读一次。 */
export const parseTemplate = (element) => parseHtml(element ? rawText(element) : '');

/** 有这个类名吗。 */
export const hasClass = (element, name) => classesOf(element).includes(name);
