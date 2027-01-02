/**
 * 资料页共用的元素。
 */
import { formatAgo, formatDuration } from '../../core/clock.js';
import { formatCount, formatLarge } from '../../core/labels.js';
import { card, h } from '../dom.js';
import { canvasToBlob, drawCards } from '../picture.js';

/** 带标题的卡片，右边写着资料是什么时候读到的。 */
export const titled = (title, at, now, ...children) => titledAs('', title, at, now, ...children);

/** 面板拉宽时不和别的卡片并排、自己占满整个宽度的。 */
export const wide = (title, at, now, ...children) => titledAs('wide', title, at, now, ...children);

const titledAs = (className, title, at, now, ...children) =>
  card(className, h('div', { className: 'title' }, h('h2', {}, title), at && h('span', { className: 'muted age', title: '资料是这时候读到的' }, formatAgo(at, now))), ...children);

/** 还没有资料时，说明要去游戏里打开哪个页面。 */
export const waiting = (title, how) => card('quiet', h('h2', {}, title), h('p', { className: 'detail' }, how));

export const detail = (...children) => h('p', { className: 'detail' }, ...children);
export const note = (...children) => h('p', { className: 'note' }, ...children);
export const controls = (...children) => h('div', { className: 'controls' }, ...children);

/** @param {string} focusKey 重新显示之后，靠它把焦点放回来 */
export const button = (label, focusKey, onclick, props = {}) => h('button', { type: 'button', onclick, dataset: { focusKey }, ...props }, label);

/** 按下去保持的按钮。 */
export const toggle = (label, focusKey, isOn, onclick, props = {}) => button(label, focusKey, onclick, { ariaPressed: String(isOn), ...props });

/** 不能撤销的操作，要点两下。 */
export function riskyButton(label, focusKey, onclick) {
  const element = button(label, focusKey, () => {
    if (!element.classList.toggle('confirming')) return onclick();
    element.textContent = `再点一次：${label}`;
  });
  element.addEventListener('blur', () => {
    element.classList.remove('confirming');
    element.textContent = label;
  });
  return element;
}

/** 复制，按钮上说明有没有成功。 @param {() => Promise<void>} copy */
function copying(label, focusKey, copy) {
  const element = button(label, focusKey, async () => {
    const isCopied = await copy().then(() => true, () => false);
    element.textContent = isCopied ? '已复制' : '复制失败，请再试一次';
  });
  element.addEventListener('blur', () => (element.textContent = label));
  return element;
}

/** 复制文字。 */
export const copyButton = (label, focusKey, read) => copying(label, focusKey, () => navigator.clipboard.writeText(read()));

/** 点下去的时候才生成内容，这样总是最新的。 @param {() => Blob} make */
function fileLink(label, focusKey, fileName, make) {
  const link = h('a', { className: 'button', download: fileName, href: '#', dataset: { focusKey } }, label);
  link.addEventListener('click', () => {
    URL.revokeObjectURL(link.href);
    link.href = URL.createObjectURL(make());
  });
  return link;
}

/** 把文字存成文件。 */
export const downloadLink = (label, focusKey, fileName, read, type = 'application/json') => fileLink(label, focusKey, fileName, () => new Blob([read()], { type }));

/** 正在看的这一页的卡片，不算最上面切换用的。 */
const cardsOnPage = () => [...document.querySelectorAll('#page .card:not(.switch)')];

/**
 * 把这一页画成图片：复制，或者存成文件。
 * @param {string} name 文件名
 * @param {{columns?: number, pick?: () => Element[]}} [options] pick 是要画哪些卡片
 */
export function pictureButtons(name, { columns, pick = cardsOnPage } = {}) {
  const make = () => canvasToBlob(drawCards(pick(), { columns }));
  return [
    copying('复制成图片', `copy-picture:${name}`, async () => navigator.clipboard.write([new ClipboardItem({ 'image/png': make() })])),
    fileLink('存成图片', `save-picture:${name}`, `${name}.png`, make),
  ];
}

/** 选一个文件，读出里面的文字。 */
export function filePicker(label, focusKey, accept, onText) {
  const input = h('input', { type: 'file', accept, dataset: { focusKey }, onchange: async () => input.files[0] && onText(await input.files[0].text()) });
  return h('label', { className: 'button file' }, label, input);
}

/**
 * 一行一项的「现在/上限」：名称、进度条、数字。
 * @param {{label: string, count: number, limit: number, picture?: Node|null}[]} items picture 放在名称前面
 */
export function meters(items) {
  const rows = items.map(({ label, count, limit, picture }) => {
    const isFull = limit > 0 && count >= limit;
    return h(
      'tr',
      { className: isFull ? 'met' : '' },
      h('th', { scope: 'row' }, picture ? h('span', { className: 'named' }, picture, h('span', {}, label)) : label),
      h('td', { className: 'bar' }, h('progress', { value: Math.min(count, limit), max: Math.max(1, limit), ariaLabel: label })),
      h('td', {}, isFull && h('span', { className: 'good' }, '✓ '), `${formatLarge(count)}/${formatLarge(limit)}`),
    );
  });
  return h('table', { className: 'meters' }, h('tbody', {}, rows));
}

/** 名称和数字。 @param {[string, string|number][]} items */
export const facts = (items) => h('dl', { className: 'facts' }, items.flatMap(([name, value]) => [h('dt', {}, name), h('dd', {}, typeof value === 'number' ? formatCount(value) : value)]));

/** 倒计时，自己会走；重新显示之后，旧的那个就停下来。 @param {{isFine?: boolean, done?: string}} [options] isFine 精确到 0.1 秒 */
export function countdown(at, { isFine = false, done = '0:00' } = {}) {
  const element = h('span', { className: 'countdown' });
  const update = () => {
    const left = at - Date.now();
    element.textContent = left <= 0 ? done : isFine ? `${(left / 1000).toFixed(1)} 秒` : formatDuration(left);
    return left > 0;
  };
  update();
  const timer = setInterval(() => (element.isConnected && update()) || clearInterval(timer), isFine ? 100 : 1000);
  return element;
}

/** 几个里面选一个，横着排。 @param {[string, string][]} options 值和文字 */
export const segments = (label, focusKey, options, value, onchange) =>
  h('div', { className: 'segments', role: 'group', ariaLabel: label }, options.map(([key, text]) => toggle(text, `${focusKey}:${key}`, key === value, () => onchange(key))));

/**
 * 按大小比较的一组数：名称、长条、数字，说明写在下面一行。最大的那个占满。
 * @param {{label: string, value: number, note?: string, isOff?: boolean, picture?: Node|null}[]} items isOff 的变淡；picture 放在最前面，两行高
 */
export function bars(items, format) {
  const most = Math.max(1, ...items.map(({ value }) => value));
  const hasPictures = items.some(({ picture }) => picture);
  const rows = items.map(({ label, value, note: text, isOff, picture }) => {
    const className = isOff ? 'faded' : '';
    return [
      h(
        'tr',
        { className },
        hasPictures && h('td', { className: 'portrait', rowSpan: text ? 2 : 1 }, picture),
        h('th', { scope: 'row' }, label),
        h('td', { className: 'bar' }, h('progress', { value, max: most, ariaLabel: label })),
        h('td', { className: 'whole' }, format(value)),
      ),
      text && h('tr', { className: `under ${className}` }, h('td', { colSpan: 3 }, text)),
    ];
  });
  return h('table', { className: 'meters bars' }, h('tbody', {}, rows));
}

/** 选择框。 @param {[string, string][]} options 值和文字 */
export const choose = (label, focusKey, options, value, onchange) =>
  h('select', { ariaLabel: label, title: label, onchange: ({ target }) => onchange(target.value), dataset: { focusKey } }, options.map(([key, text]) => h('option', { value: key, defaultSelected: key === value }, text)));

/** 输入框，按回车或离开时才算数。 */
export const field = (label, focusKey, value, onchange, props = {}) =>
  h('input', { defaultValue: value ?? '', ariaLabel: label, placeholder: label, onchange: ({ target }) => onchange(target.value), dataset: { focusKey }, ...props });

/** 翻页。 @param {{page: number, pages: number}} state */
export function pager({ page, pages }, onChange) {
  if (pages <= 1) return null;
  return controls(
    button('上一页', 'previous', () => onChange(page - 1), { disabled: page === 0 }),
    h('span', { className: 'muted' }, `${page + 1}/${pages}`),
    button('下一页', 'next', () => onChange(page + 1), { disabled: page >= pages - 1 }),
  );
}
