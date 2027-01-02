/**
 * 战斗页的上半部分：左边是画面（见 screen.js），右边是 Boss 的 HP、CT、状态和正在准备的预兆。
 */
import { formatCount, formatLarge } from '../../core/labels.js';
import { LEVELS } from '../../core/levels.js';
import { thresholdsOf } from '../../core/practice/view.js';
import { h, levelTag, withOriginal } from '../../panel/dom.js';
import { button } from '../../panel/pages/parts.js';
import { elementBadge, gauge, statusChips } from '../parts.js';
import { withTip } from '../tooltip.js';

/** CT 有几格、攒了几格。 */
const ctPips = ({ ct, ctMax }) =>
  ctMax !== null &&
  h('span', { className: 'ct', role: 'img', ariaLabel: `CT ${ct} / ${ctMax}`, title: 'CT 满了会出特殊技' }, 'CT', Array.from({ length: ctMax }, (_, i) => h('i', { className: i < ct ? 'on' : '' })));

/** HP 条上的刻度：降到这里会发生什么。 */
function ticks(spec) {
  return thresholdsOf(spec).map(({ percent, text }) => {
    const tick = h('i', { className: 'tick' });
    tick.style.left = `${percent}%`;
    return withTip(tick, () => [text]);
  });
}

function omenBox({ name, original, level, why, isCancelled, isCancellable, conditions, turnsLeft, outcome, unknown }, isLegacy) {
  const deadline = isCancelled ? '已解除' : turnsLeft > 1 ? `还有 ${turnsLeft} 回合` : '这回合发动';
  return h(
    'div',
    { className: `omen ${isCancelled ? 'cancelled' : ''}` },
    h('div', { className: 'title' }, h('strong', {}, isLegacy ? '下一招：' : '', withOriginal(name, original)), level && levelTag({ value: level, label: LEVELS[level].label }), h('span', { className: 'deadline' }, deadline)),
    !isCancelled &&
      conditions.map(({ text, ratio, progress, isMet }) =>
        h('div', { className: `need ${isMet ? 'met' : ''}` }, h('span', {}, isMet && '✓ ', text), h('progress', { value: ratio, ariaLabel: text }), h('span', { className: 'number' }, progress)),
      ),
    !isCancelled && !isCancellable && h('p', { className: 'muted' }, '这招不能解除。'),
    !isCancelled && outcome.length > 0 && h('p', {}, h('span', { className: 'muted' }, isCancellable ? '不解：' : '效果：'), outcome.join('；')),
    !isCancelled && why && h('p', { className: 'muted' }, why),
    !isCancelled && unknown.length > 0 && h('p', { className: 'unknown' }, `没模拟：${unknown.join('；')}`),
  );
}

/** 打完之后盖在画面上。 */
const result = (ui, { phase, turn }) =>
  h(
    'div',
    { className: `result ${phase}`, role: 'status' },
    h('strong', {}, phase === 'won' ? '胜利' : '全灭'),
    h('p', {}, `第 ${turn} 回合`),
    h(
      'div',
      { className: 'controls' },
      phase === 'lost' && button('全员复活继续', 'revive', () => ui.run({ type: 'revive' }), { className: 'strong' }),
      button('撤销', 'result-undo', ui.undo),
      button('再来一局', 'result-again', ui.restart, { className: phase === 'won' ? 'strong' : '' }),
      button('回去改编队', 'result-leave', ui.leave),
    ),
  );

/**
 * @param {ReturnType<typeof import('../../core/practice/view.js').viewBattle>} view
 * @param {import('./playback.js').Parts} parts 播放时要动的元素，登记在这里
 * @param {HTMLElement} screen 画面，一直是同一个
 */
export function stage(app, ui, view, parts, screen) {
  const [foe] = view.foes;
  const [spec] = ui.setup.foes;
  const faces = app.faces();
  const background = faces.background(foe.id);
  const hp = gauge('hp', 'Boss 的 HP', foe.hpMax, (value) => `${Math.ceil((value / foe.hpMax) * 100)}%　${formatCount(value)} / ${formatLarge(foe.hpMax)}`, ticks(spec));
  hp.set(foe.hp);
  const pops = h('div', { className: 'pops' });
  const root = h(
    'section',
    { className: 'stage', dataset: { element: foe.element } },
    h('div', { className: 'view' }, background && app.pictures.show(background, h('img', { className: 'scenery', alt: '' })), screen, pops, parts.caption),
    h(
      'div',
      { className: 'about' },
      h(
        'div',
        { className: 'info' },
        h('div', { className: 'title' }, h('h2', {}, foe.name, ' ', elementBadge(foe.element)), ctPips(foe)),
        hp.element,
        foe.marks.length > 0 && h('ul', { className: 'chips marks' }, foe.marks.map(({ name, text, detail }) => withTip(h('li', {}, text), () => [h('h3', {}, name), detail.map((line) => h('p', {}, line))]))),
        statusChips(app, faces, foe.statuses),
      ),
      foe.forced && h('p', { className: 'forced' }, `下回合会出「${foe.forced}」`, button('不要了', 'call-off', () => ui.run({ type: 'call', foe: foe.index, move: null }))),
      foe.omen && omenBox(foe.omen, spec.legacy),
    ),
    view.phase !== 'command' && result(ui, view),
  );
  parts.foes.set(foe.index, { name: foe.name, root, pops, hp });
  return root;
}
