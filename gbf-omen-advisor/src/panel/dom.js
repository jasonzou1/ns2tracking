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
    h('option', { value: '', selected: selected === '' }, automatic),
    Object.entries(LEVELS).map(([value, { label }]) => h('option', { value, selected: selected === value }, label)),
  );
}
