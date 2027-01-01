/**
 * Boss 的资料：每个特殊技什么时候来、怎么解、不解会怎样，以及计数、规则和要点。编队和战斗时都能看。
 */
import { LEVELS } from '../core/levels.js';
import { viewMoves, viewTraits } from '../core/practice/view.js';
import { h, levelTag, withOriginal } from '../panel/dom.js';
import { note } from '../panel/pages/parts.js';

const line = (label, texts) => texts.length > 0 && h('div', {}, h('dt', {}, label), h('dd', {}, texts.map((text) => h('p', {}, text))));

function moveItem({ name, original, level, why, when, cancel, outcome, unknown, seen, isPossible }, action) {
  return h(
    'li',
    { className: isPossible ? 'possible' : '' },
    h('div', { className: 'title' }, h('strong', {}, withOriginal(name, original)), level && levelTag({ value: level, label: LEVELS[level].label }), action),
    (seen > 0 || isPossible) && h('p', { className: 'muted' }, [seen > 0 && `出现过 ${seen} 次`, isPossible && '现在的 HP 会出'].filter(Boolean).join('，')),
    h('dl', { className: 'move' }, line('时机', when), line('解除', cancel.length > 0 ? cancel : ['不能解除']), line('不解', outcome.length > 0 ? outcome : ['没有写会怎样']), why && line('取舍', [why]), unknown.length > 0 && line('没模拟', unknown)),
  );
}

/**
 * @param {import('../core/practice/foes.js').Foe} foe
 * @param {object} [body] 战斗中的敌人
 * @param {(move: ReturnType<typeof viewMoves>[number]) => Node|false} [action] 每个特殊技后面的按钮
 */
export const foeMoves = (foe, statuses, body = null, action = () => false) => h('ul', { className: 'moves' }, viewMoves(foe, statuses, body).map((move) => moveItem(move, action(move))));

const group = (title, texts) => texts.length > 0 && [h('h3', {}, title), h('ul', { className: 'plain' }, texts.map((text) => h('li', {}, text)))];

export function foeTraits(foe, statuses) {
  const { marks, rules, tips, notes, assumed } = viewTraits(foe, statuses);
  return h(
    'div',
    { className: 'traits' },
    marks.length > 0 && [h('h3', {}, '计数'), h('ul', { className: 'plain' }, marks.map(({ name, lines }) => h('li', {}, h('strong', {}, name), lines.map((text) => h('p', {}, text)))))],
    group('机制', rules),
    group('打法要点', tips),
    group('和游戏里不一样的地方', notes),
    assumed.length > 0 && note(`资料里没写、先按常见的算：${assumed.join('、')}。知道准确数值的话可以改。`),
    marks.length + rules.length + tips.length + notes.length + assumed.length === 0 && note('没有特别的机制。'),
  );
}
