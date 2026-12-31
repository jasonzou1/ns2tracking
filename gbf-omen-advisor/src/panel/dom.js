/**
 * 面板各部分共用的元素。
 */
import { LEVELS } from '../core/levels.js';

/** 创建元素。文字都作为文本节点插入，游戏文本里的标签不会被当成 HTML。 */
export function h(tag, props, ...children) {
  const { dataset, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  Object.assign(element.dataset, dataset);
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
  return element;
}

export const card = (className, ...children) => h('section', { className: `card ${className}` }, ...children);

/** 折叠区，重新显示后保持原来的展开状态。 */
export function foldable({ openSections }, id, title, ...children) {
  const ontoggle = (event) => openSections[event.target.open ? 'add' : 'delete'](id);
  return h('details', { open: openSections.has(id), ontoggle }, h('summary', { dataset: { focusKey: id } }, title), ...children);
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
