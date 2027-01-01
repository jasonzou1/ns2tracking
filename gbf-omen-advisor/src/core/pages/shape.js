/**
 * 一份数据长什么样：只有字段名和类型，没有内容。
 * 页面的格式和预想的不一样时附在诊断文件里，照着它才能改对。
 */
import { find, findAll, parseTemplate, textOf } from './html.js';
import { pageOf } from './read.js';

const MAX_DEPTH = 7;
const MAX_KEYS = 60;
const MAX_ELEMENTS = 300;
/** 编号当键的，例如 `{"10_6": …}`，只看其中一个。编号可能是账号，不写出来。 */
const isId = (key) => /^\d+(?:_\d+)*$/.test(key);

function shapeOf(value, depth) {
  if (value === null || typeof value !== 'object') return value === null ? 'null' : typeof value;
  if (depth === 0) return '…';
  if (Array.isArray(value)) return value.length === 0 ? [] : [shapeOf(value[0], depth - 1)];
  const entries = Object.entries(value);
  const named = entries.filter(([key]) => !isId(key)).slice(0, MAX_KEYS);
  const byId = entries.find(([key]) => isId(key));
  return Object.fromEntries([...named, ...(byId ? [['#', byId[1]]] : [])].map(([key, item]) => [key, shapeOf(item, depth - 1)]));
}

/** 页面里有哪些元素，写成 `div#编号.类名[data-属性]`，重复的只写一次。 */
function elementsOf(page) {
  const names = findAll(page, '').map(({ tag, attributes: { id, class: classes = '', ...rest } }) => {
    const data = Object.keys(rest).filter((key) => key.startsWith('data-'));
    return [tag, id && `#${id}`, ...classes.split(/\s+/).filter(Boolean).map((name) => `.${name}`), ...data.map((key) => `[${key}]`)].filter(Boolean).join('');
  });
  return [...new Set(names.map((name) => name.replace(/\d{3,}/g, '#')))].slice(0, MAX_ELEMENTS);
}

/** 模板里面：有哪些元素，填的是哪些变量。没有这个模板时是 null。 */
function insideOf(template) {
  if (!template) return null;
  const variables = [...textOf(template).matchAll(/<%[-=]?\s*(.*?)\s*%>/g)].map(([, code]) => `<%${code.replace(/\d{3,}/g, '#')}%>`);
  return [...elementsOf(parseTemplate(template)), ...new Set(variables)].slice(0, MAX_ELEMENTS);
}

/**
 * @param {object|null} response 服务器返回的数据
 * @param {string[]} [templates] 还要看里面写了什么的模板
 */
export function outline(response, templates = []) {
  const page = pageOf(response);
  if (!page) return shapeOf(response, MAX_DEPTH);
  const { data, ...rest } = response;
  const inside = Object.fromEntries(templates.map((id) => [id, insideOf(find(page, id))]));
  return { ...shapeOf(rest, MAX_DEPTH), data: elementsOf(page), ...(templates.length > 0 && { templates: inside }) };
}
