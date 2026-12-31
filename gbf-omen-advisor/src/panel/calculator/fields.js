/**
 * 计算器的输入控件。
 *
 * 结果一变就要重新显示，但输入框不能跟着重建，不然打字打到一半会丢掉焦点。
 * 所以每个控件登记一个 sync：数据变了只更新它显示的内容，正在输入的那个不动。
 */
import { h } from '../dom.js';

/**
 * @typedef {ReturnType<typeof import('./store.js').derive>} Current
 *
 * @typedef {object} Ui 控件和计算器之间的约定
 * @property {(sync: (current: Current) => void) => void} track 登记 sync，登记时会先执行一次
 * @property {(change: (model: object, current: Current) => void) => void} update  改数值，只更新结果
 * @property {(change: (model: object, current: Current) => void) => void} rebuild 改了会影响有哪些控件的东西，整个重新显示
 * @property {Set<string>} openSections
 * @property {(id: string) => void} onToggle
 */

/** 显示时最多两位小数。 */
const toText = (value) => (value ? String(Math.round(value * 100) / 100) : '');

/**
 * 数字输入框。
 * @param {object} field
 * @param {(current: Current) => number|undefined|null} field.read 显示什么
 * @param {(model: object, value: number|undefined, current: Current) => void} field.write 清空时 value 是 undefined
 * @param {(current: Current) => string} [field.hint] 空着时显示的提示
 * @param {number} [field.max]
 * @param {Ui} ui
 */
export function numberInput({ read, write, hint = () => '0', max, ...props }, ui) {
  const oninput = ({ target: { value } }) => {
    const typed = value === '' ? undefined : Math.max(0, Math.min(Number(value), max ?? Infinity));
    ui.update((model, current) => write(model, typed, current));
  };
  const input = h('input', { type: 'number', min: 0, max: max ?? '', step: 'any', inputMode: 'decimal', oninput, ...props });
  const sync = (current) => {
    input.placeholder = hint(current);
    if (document.activeElement !== input) input.value = toText(read(current));
  };
  let latest;
  ui.track((current) => sync((latest = current)));
  // 输入时不改写内容，离开之后再换成实际采用的数值。
  input.onblur = () => sync(latest);
  return input;
}

/** 带文字说明的控件。 */
export const labeled = (text, control, { hint, className = '' } = {}) =>
  h('label', { className, title: hint ?? '' }, h('span', {}, text), control);

/**
 * 选择框。
 * @param {{value: string, label: string}[]} options
 */
export function select(options, { value, onchange, focusKey, ...props }) {
  return h(
    'select',
    { onchange: ({ target }) => onchange(target.value), dataset: { focusKey }, ...props },
    options.map((option) => h('option', { value: option.value, selected: option.value === value }, option.label)),
  );
}
