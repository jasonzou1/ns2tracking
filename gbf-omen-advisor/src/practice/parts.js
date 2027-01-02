/**
 * 练习场各处共用的元素。
 */
import { ELEMENTS } from '../core/elements.js';
import { h } from '../panel/dom.js';
import { withTip } from './tooltip.js';

/** 属性的标记。 */
export const elementBadge = (element) => h('span', { className: 'element', dataset: { element }, title: `${ELEMENTS[element]?.label ?? '不限'}属性` }, ELEMENTS[element]?.label ?? '全');

/** 没有图片时用名字里的头一个字代替；「示例·主角」取后半截。 */
export const initialOf = (name) => [...name.split('·').at(-1)][0] ?? '?';

/**
 * 一张图，没有时用一个字代替。
 * @param {object} app 见 store.js
 * @param {string|null} key 图片的键
 */
export const face = (app, key, name, element, className = '') =>
  key
    ? app.pictures.show(key, h('img', { className: `face ${className}`, alt: '', draggable: false }))
    : h('span', { className: `face blank ${className}`, dataset: { element }, ariaHidden: 'true' }, initialOf(name));

/**
 * 会动的长条：HP、奥义槽。
 * @param {(value: number) => string} format 右边写的数字
 * @param {Node[]} [ticks] 长条上的刻度
 * @returns {{element: HTMLElement, set: (value: number) => void}}
 */
export function gauge(className, label, max, format, ticks = []) {
  const bar = h('progress', { max, ariaLabel: label });
  const number = h('span', { className: 'number' });
  const element = h('div', { className: `gauge ${className}` }, h('div', { className: 'track' }, bar, ticks), number);
  return {
    element,
    set(value) {
      bar.value = value;
      number.textContent = format(value);
      // 快没有了、满了的时候换颜色。
      element.dataset.level = value <= max / 4 ? 'low' : value >= 100 && value >= max / 2 ? 'high' : '';
    },
  };
}

/**
 * 身上的状态，一个一个小标签：有游戏图标的显示图标，没有的写名字。太多时只显示前面几个，停在上面能看到全部。
 * @param {ReturnType<typeof import('../core/practice/faces.js').createFaces>} faces
 * @param {ReturnType<typeof import('../core/practice/view.js').viewStatus>[]} statuses
 */
export function statusChips(app, faces, statuses, most = Infinity) {
  if (statuses.length === 0) return false;
  const shown = statuses.map((status) => ({ ...status, icon: faces.status(status.id, status.element) }));
  const picture = ({ icon, name }, props = {}) => icon && app.pictures.show(icon, h('img', { className: 'status-icon', alt: name, draggable: false, ...props }));
  const chip = (status) => {
    const { icon, name, side, amount, turns } = status;
    return h('li', { className: icon ? 'pictured' : '', dataset: { side } }, picture(status) || [name, amount].filter(Boolean).join(' '), turns !== null && h('b', {}, turns));
  };
  const more = statuses.length - most;
  const list = h('ul', { className: 'chips' }, shown.slice(0, most).map(chip), more > 0 && h('li', {}, `+${more}`));
  return withTip(list, () => shown.map((status) => h('p', { dataset: { side: status.side } }, picture(status, { alt: '' }), status.detail)));
}

/** 一段说明：会发生什么、补充说明、没有模拟的部分。 @param {import('../core/practice/contents.js').Content} content */
export const contentLines = ({ lines, remarks, unknown }) => [
  lines.map((line) => h('p', {}, line)),
  remarks.map((line) => h('p', { className: 'muted' }, line)),
  unknown.length > 0 && h('p', { className: 'unknown' }, `没模拟：${unknown.join('；')}`),
];

/** 一件东西的介绍，见 core/practice/preview.js。 @param {import('../core/practice/preview.js').Section[]} sections */
export const sectionList = (sections) =>
  h(
    'dl',
    { className: 'sections' },
    sections.map(({ label, name, note, type = '', ...content }) =>
      h('div', { dataset: { type } }, h('dt', {}, h('span', { className: 'label' }, label), name && h('strong', {}, name), note && h('small', {}, note)), h('dd', {}, contentLines(content))),
    ),
  );

/** 数字输入框，空着就是用自动的。 @param {(value: number|undefined) => void} onchange */
export function numberField(label, focusKey, { value, placeholder = '', min = 0, max, step = 'any' }, onchange) {
  const read = ({ target }) => {
    if (target.value === '') return onchange(undefined);
    if (target.checkValidity()) return onchange(target.valueAsNumber);
    return target.reportValidity();
  };
  return h('input', { type: 'number', value: value ?? '', placeholder: String(placeholder), min, ...(max !== undefined && { max }), step, ariaLabel: label, title: label, onchange: read, dataset: { focusKey } });
}

/** 名称在左、控件在右的一行。 */
export const row = (label, control, hint) => h('label', { className: 'row' }, h('span', {}, label, hint && h('small', {}, hint)), control);
