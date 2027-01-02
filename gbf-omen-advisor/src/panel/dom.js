/**
 * 面板各部分共用的元素。
 */
import { LEVELS } from '../core/levels.js';

/** SVG 的命名空间，只是一个名字，不会去访问。 */
const SVG = 'http://www.w3.org/2000/svg';

function put(element, children) {
  element.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
  return element;
}

/** 创建元素。文字都作为文本节点插入，游戏文本里的标签不会被当成 HTML。 */
export function h(tag, props, ...children) {
  const { dataset, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  Object.assign(element.dataset, dataset);
  return put(element, children);
}

/** 创建 SVG 里的元素，第二个参数是属性。 */
export function svg(tag, attributes, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return put(element, children);
}

export const card = (className, ...children) => h('section', { className: `card ${className}` }, ...children);

/** 重新显示会换掉所有元素，用键盘操作时把焦点放回同一个控件上。 @param {() => void} change 换掉里面的东西 */
export function keepFocus(container, change) {
  const { focusKey } = container.contains(document.activeElement) ? document.activeElement.dataset : {};
  change();
  if (focusKey) container.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
}

export const replaceContent = (container, ...nodes) => keepFocus(container, () => container.replaceChildren(...nodes));

/** 只用来装别的东西的元素，里面的可以一样一样地换。 */
const SHELLS = new Set(['DIV', 'SECTION', 'HEADER', 'UL', 'OL', 'LI', 'DL', 'P', 'TABLE', 'TBODY', 'TR', 'DETAILS']);

const isSameShell = (known, next) => SHELLS.has(known.nodeName) && known.cloneNode().isEqualNode(next.cloneNode());

const keyOf = (node) => node?.dataset?.key;

/** 让 `old` 变成 `next` 的样子。 @returns {Node} 留在页面上的那个 */
function settle(old, next) {
  if (old.isEqualNode(next)) return old;
  if (!isSameShell(old, next)) {
    old.replaceWith(next);
    return next;
  }
  update(old, [...next.childNodes]);
  return old;
}

function update(container, nodes) {
  const keyed = new Map([...container.childNodes].filter(keyOf).map((node) => [keyOf(node), node]));
  let at = container.firstChild;
  for (const next of nodes) {
    const key = keyOf(next);
    // 没有编号的按先后对，有编号的找同一个编号的，挪到现在的位置上。
    const old = key ? keyed.get(key) : keyOf(at) ? null : at;
    if (!old) {
      container.insertBefore(next, at);
      continue;
    }
    if (old !== at) container.insertBefore(old, at);
    at = settle(old, next).nextSibling;
  }
  while (at) {
    const rest = at.nextSibling;
    at.remove();
    at = rest;
  }
}

/**
 * 和 replaceContent 一样，但没变的部分留着原来的元素：正停在上面看的说明不会消失，选了一半的表单也还在。给一秒更新好几次的页面用。
 *
 * 比的是标签、属性和文字，所以有两条规矩：
 * 一、按钮、输入框管的是哪一项，要写在 `data-*` 里，不然换了一项还留着原来的；
 * 二、输入框现在的值用 `defaultValue`、`defaultChecked`、`defaultSelected` 写，这样才比得出来。
 * 会从中间插进来、会换位置的，写上 `data-key`（同一层里不能重复），按它对上号。
 */
export const updateContent = (container, ...nodes) => keepFocus(container, () => update(container, nodes));

/** 折叠区，重新显示后保持原来的展开状态。玩家展开或收起时会调用 `onToggle`。 */
export function foldable({ openSections, onToggle }, id, title, ...children) {
  const ontoggle = ({ target: { open } }) => {
    // 创建时就是展开的也会触发这个事件，那不是玩家点的。
    if (open === openSections.has(id)) return;
    openSections[open ? 'add' : 'delete'](id);
    onToggle?.(id);
  };
  return h('details', { open: openSections.has(id), ontoggle }, h('summary', { dataset: { focusKey: id } }, title), ...children);
}

/** 表格，每行第一格是标题。 */
export function table(titles, rows, props = {}) {
  const line = (cells, tag, scope) => h('tr', {}, cells.map((cell, i) => h(i === 0 ? 'th' : tag, i === 0 || scope ? { scope: scope ?? 'row' } : {}, cell)));
  return h('table', props, h('thead', {}, line(titles, 'th', 'col')), h('tbody', {}, rows.map((cells) => line(cells, 'td'))));
}

/** 译名后面跟着游戏里显示的原名，方便对上号。中间用空格隔开，换行时不会留下缩进。 */
export const withOriginal = (name, original) =>
  original && original !== name ? [name, ' ', h('span', { className: 'original', lang: 'ja' }, original)] : [name];

/** 重要程度的标签。 */
export const levelTag = ({ value, label }) => h('span', { className: `level ${value}` }, label);

/** 重要程度的选择框：显示现在是什么、依据是什么，也可以改成自己想要的。`id` 用来区分同一个预兆在不同地方的选择框。 */
export function levelPicker(level, name, id, { send }) {
  const automatic = level.isManual ? '恢复自动判断' : `${level.label}（${level.reason}）`;
  const onchange = (event) => send({ type: 'setPriority', key: level.key, value: event.target.value || null });
  const selected = level.isManual ? level.value : '';
  return h(
    'select',
    { className: `level ${level.value}`, ariaLabel: `「${name}」的重要程度`, dataset: { focusKey: `level:${id}:${level.key}` }, onchange },
    h('option', { value: '', defaultSelected: selected === '' }, automatic),
    Object.entries(LEVELS).map(([value, { label }]) => h('option', { value, defaultSelected: selected === value }, label)),
  );
}
