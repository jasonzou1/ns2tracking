/**
 * 编队左边的格子：队员、武器盘、召唤石。点一下选中，在右边挑东西放进来；拖到另一格就互换。
 */
import { card, h } from '../../panel/dom.js';
import { detail, segments } from '../../panel/pages/parts.js';
import { elementBadge, face, sectionList } from '../parts.js';
import { previewItem } from '../../core/practice/preview.js';
import { withTip } from '../tooltip.js';
import { LISTS } from './slots.js';

/** 正在拖的是哪一格，只能和同一种格子互换。 */
let dragged = null;

function dragging(element, list, index, ui) {
  element.draggable = true;
  element.addEventListener('dragstart', () => (dragged = { list, index }));
  element.addEventListener('dragend', () => (dragged = null));
  return element;
}

function droppable(element, list, index, ui) {
  const isAllowed = () => dragged?.list === list && dragged.index !== index && ui.canSwap(list, dragged.index, index);
  element.addEventListener('dragover', (event) => {
    if (!isAllowed()) return;
    event.preventDefault();
    element.classList.add('over');
  });
  element.addEventListener('dragleave', () => element.classList.remove('over'));
  element.addEventListener('drop', (event) => {
    event.preventDefault();
    if (isAllowed()) ui.swap(list, dragged.index, index);
  });
  return element;
}

function slot(app, ui, team, list, index) {
  const { kind, labels, sizes } = LISTS[list];
  const id = team[list][index];
  const item = app.catalog.find(kind, id);
  const isPicked = ui.slot.list === list && ui.slot.index === index;
  const label = labels[index];
  /** 写着「跟随主手武器」的，显示成现在的属性。 */
  const element = item && (item.element === 'any' ? ui.element : item.element);
  const button = h(
    'button',
    {
      type: 'button',
      className: `slot ${item ? 'filled' : 'empty'}`,
      ariaPressed: String(isPicked),
      ariaLabel: `${label}：${item?.name ?? '空着'}`,
      dataset: { focusKey: `slot:${list}:${index}` },
      onclick: () => ui.pick(list, index),
    },
    item ? face(app, app.faces().of(kind, id, sizes(index)), item.name, element) : h('span', { className: 'plus', ariaHidden: 'true' }, '＋'),
    h('span', { className: 'slot-label' }, label, item && elementBadge(element)),
    item && h('span', { className: 'slot-name' }, item.name),
    !item && id && h('span', { className: 'slot-name' }, '找不到了'),
  );
  if (item) {
    dragging(button, list, index, ui);
    withTip(button, () => [h('h3', {}, item.name), sectionList(previewItem(kind, item, { skillLevel: team.skillLevel }))]);
  }
  return droppable(button, list, index, ui);
}

const slots = (app, ui, team, list, from = 0, to = undefined) => LISTS[list].labels.slice(from, to).map((_, i) => slot(app, ui, team, list, from + i));

export const membersCard = (app, ui, team) =>
  card('members', h('h2', {}, '队员'), h('div', { className: 'front' }, slots(app, ui, team, 'members', 0, 4)), h('div', { className: 'bench' }, h('span', { className: 'muted' }, '后备'), slots(app, ui, team, 'members', 4)));

const GRIDS = [['weapons', '排武器'], ['totals', '直接填合计']];

export function weaponsCard(app, ui, team, totalsForm) {
  const isTotals = team.grid === 'totals';
  return card(
    'grid',
    h('div', { className: 'title' }, h('h2', {}, '武器盘'), segments('武器盘怎么算', 'grid', GRIDS, team.grid, (grid) => ui.edit((next) => (next.grid = grid)))),
    isTotals
      ? [h('div', { className: 'hand' }, slots(app, ui, team, 'mainHand'), detail('只用来决定主角的奥义，别的都已经算在合计里了。可以不选：不选就用实战反推的倍率，没有的话按常见的算。')), totalsForm]
      : [
          h('div', { className: 'weapons' }, slots(app, ui, team, 'weapons', 0, 10)),
          h('div', { className: 'extra' }, h('span', { className: 'muted' }, '追加'), slots(app, ui, team, 'weapons', 10)),
        ],
  );
}

export const summonsCard = (app, ui, team) => card('stones', h('h2', {}, '召唤石'), h('div', { className: 'summons' }, slots(app, ui, team, 'summons')));
