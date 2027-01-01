/**
 * 随时间变化的折线图：一条纵轴，鼠标移上去或用方向键看每一刻的数字。
 */
import { h, svg } from '../dom.js';

const SIZE = { width: 360, height: 200 };
/** 左边给刻度的数字、右边给线的名字、下面给时间留的地方。 */
const MARGIN = { top: 12, right: 40, bottom: 22, left: 44 };
const PLOT = { width: SIZE.width - MARGIN.left - MARGIN.right, height: SIZE.height - MARGIN.top - MARGIN.bottom };
const GRID_LINES = 4;
/** 两个名字离得太近会叠在一起。 */
const LABEL_GAP = 13;

/** 刻度取整：1、2、2.5、5 乘以 10 的几次方。 */
export function niceStep(max, count = GRID_LINES) {
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((step) => step >= rough);
}

/** 名字贴着线的末端，太近时往上下推开。 */
function spreadLabels(labels) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i += 1) sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + LABEL_GAP);
  const overflow = sorted.length > 0 ? sorted.at(-1).y - (MARGIN.top + PLOT.height) : 0;
  return overflow > 0 ? sorted.map((label) => ({ ...label, y: label.y - overflow })) : sorted;
}

/**
 * @param {object} options
 * @param {{name: string, values: number[], final?: number}[]} options.series 最多 3 条；final 是预测的结束时的数值，画成虚线
 * @param {number[]} options.times  每个数值是什么时候的
 * @param {number} options.from
 * @param {number} options.to
 * @param {{at: number, label: string}[]} options.ticks 横轴写哪些时间
 * @param {(value: number) => string} options.format
 * @param {(at: number) => string} options.formatTime
 * @param {string} options.label 这张图画的是什么
 */
export function lineChart({ series, times, from, to, ticks, format, formatTime, label }) {
  const step = niceStep(Math.max(1, ...series.flatMap(({ values, final = 0 }) => [...values, final])));
  const top = step * Math.ceil(Math.max(1, ...series.flatMap(({ values, final = 0 }) => [...values, final])) / step);
  const x = (at) => MARGIN.left + ((at - from) / (to - from)) * PLOT.width;
  const y = (value) => MARGIN.top + (1 - value / top) * PLOT.height;
  const point = (at, value) => `${x(at).toFixed(1)},${y(value).toFixed(1)}`;

  const grid = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((value) => [
    svg('line', { class: 'grid', x1: MARGIN.left, x2: MARGIN.left + PLOT.width, y1: y(value), y2: y(value) }),
    svg('text', { class: 'y-label', x: MARGIN.left - 6, y: y(value), dy: '0.35em' }, value === 0 ? '0' : format(value)),
  ]);
  const axis = ticks.map(({ at, label: text }) => svg('text', { class: 'x-label', x: x(at), y: SIZE.height - 6 }, text));
  const lines = series.map(({ values, final }, i) => [
    final !== undefined && svg('polyline', { class: `line series-${i + 1} projected`, points: [point(times.at(-1), values.at(-1)), point(to, final)].join(' ') }),
    svg('polyline', { class: `line series-${i + 1}`, points: values.map((value, at) => point(times[at], value)).join(' ') }),
  ]);
  const names = spreadLabels(series.map(({ name, values, final }) => ({ name, y: y(final ?? values.at(-1)), x: x(final === undefined ? times.at(-1) : to) + 5 }))).map(({ name, x: left, y: middle }) => svg('text', { class: 'name', x: left, y: middle, dy: '0.35em' }, name));

  /* ---------- 看某一刻 ---------- */

  const crosshair = svg('line', { class: 'crosshair', y1: MARGIN.top, y2: MARGIN.top + PLOT.height });
  const dots = series.map((_, i) => svg('circle', { class: `dot series-${i + 1}`, r: 4 }));
  const focus = svg('g', { class: 'focus' }, crosshair, dots);
  const tooltip = h('div', { className: 'tooltip', hidden: true, role: 'status' });
  const surface = svg('svg', { viewBox: `0 0 ${SIZE.width} ${SIZE.height}`, role: 'img', 'aria-label': `${label}。用左右方向键看每一刻的数字，下面有表格。`, tabindex: 0 }, grid, axis, lines, names, focus);
  focus.style.display = 'none';
  let shown = null;

  function show(index) {
    shown = Math.min(times.length - 1, Math.max(0, index));
    const at = times[shown];
    crosshair.setAttribute('x1', x(at));
    crosshair.setAttribute('x2', x(at));
    dots.forEach((dot, i) => {
      dot.setAttribute('cx', x(at));
      dot.setAttribute('cy', y(series[i].values[shown]));
    });
    focus.style.display = '';
    tooltip.replaceChildren(h('p', { className: 'muted' }, formatTime(at)), ...series.map(({ name, values }, i) => h('p', {}, h('i', { className: `key series-${i + 1}` }), h('strong', {}, format(values[shown])), ` ${name}`)));
    tooltip.hidden = false;
    // 提示放在线的另一边，不挡住正在看的地方。
    const isRight = x(at) > SIZE.width / 2;
    tooltip.style.left = isRight ? '' : `${((x(at) + 10) / SIZE.width) * 100}%`;
    tooltip.style.right = isRight ? `${((SIZE.width - x(at) + 10) / SIZE.width) * 100}%` : '';
  }

  function hide() {
    shown = null;
    tooltip.hidden = true;
    focus.style.display = 'none';
  }

  surface.addEventListener('pointermove', ({ clientX }) => {
    const box = surface.getBoundingClientRect();
    const at = from + ((((clientX - box.left) / box.width) * SIZE.width - MARGIN.left) / PLOT.width) * (to - from);
    show(times.reduce((best, time, i) => (Math.abs(time - at) < Math.abs(times[best] - at) ? i : best), 0));
  });
  surface.addEventListener('pointerleave', hide);
  surface.addEventListener('focus', () => shown ?? show(times.length - 1));
  surface.addEventListener('blur', hide);
  surface.addEventListener('keydown', (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    show((shown ?? times.length) + by);
  });

  const legend = series.length > 1 && h('ul', { className: 'legend' }, series.map(({ name }, i) => h('li', {}, h('i', { className: `key series-${i + 1}` }), name)), series.some(({ final }) => final !== undefined) && h('li', {}, h('i', { className: 'key projected' }), '照现在的速度'));
  return h('figure', { className: 'chart' }, legend, h('div', { className: 'plot' }, surface, tooltip));
}
