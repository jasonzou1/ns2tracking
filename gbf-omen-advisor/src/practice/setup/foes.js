/**
 * 对手：左边的横幅，和右边的资料、数值、Boss 列表。
 */
import { ELEMENTS } from '../../core/elements.js';
import { formatLarge } from '../../core/labels.js';
import { STATUS_BOOK } from '../../core/practice/status-book.js';
import { SOURCES, TUNABLE } from '../../core/practice/tune.js';
import { LIBRARY } from '../../data/library.js';
import { card, h } from '../../panel/dom.js';
import { button, choose, controls, note, segments } from '../../panel/pages/parts.js';
import { foeMoves, foeTraits } from '../foe-info.js';
import { elementBadge, face, numberField, row } from '../parts.js';
import { imagePicker } from './images.js';
import { elementOptions } from './numbers.js';

const faceOf = (app, { id, name, element }) => face(app, app.faces().of('bosses', id), name, element);

/* ---------- 左边 ---------- */

export function foeCard(app, ui, foe) {
  const background = app.faces().background(foe.id);
  const backdrop = h('div', { className: 'backdrop', ariaHidden: 'true' });
  if (background) backdrop.append(app.pictures.show(background, h('img', { alt: '' })));
  return h(
    'section',
    { className: `card foe ${ui.slot.list === 'bosses' ? 'picked' : ''}`, dataset: { element: foe.element } },
    backdrop,
    faceOf(app, foe),
    h('div', { className: 'about' }, h('h2', {}, foe.name, ' ', elementBadge(foe.element)), h('p', { className: 'muted', lang: 'ja' }, foe.original), h('p', {}, `HP ${formatLarge(foe.hp)}，${foe.moves.length} 种特殊技${foe.legacy ? '，旧战斗系统（没有预兆）' : ''}`)),
    controls(button('换对手、看资料', 'foe', () => ui.pick('bosses', 0), { className: 'strong', ariaPressed: String(ui.slot.list === 'bosses') })),
  );
}

/* ---------- 右边 ---------- */

function numbersOf(app, ui, foe, sources) {
  const edits = (app.settings.tune[foe.id] ??= {});
  const set = (key) => (value) =>
    ui.change(() => {
      if (value === undefined || value === '') delete edits[key];
      else edits[key] = value;
    });
  const pick = (key, label, options, now) => choose(label, `tune:${key}`, [['', edits[key] === undefined ? `自动（${now}）` : '自动'], ...options], edits[key] ?? '', set(key));
  const control = (key, { label, options, min, max }) => {
    if (key === 'element') return pick(key, label, elementOptions([['none', '无属性']]), ELEMENTS[foe.element].label);
    if (options) return pick(key, label, Object.entries(options), options[foe[key]]);
    return numberField(label, `tune:${key}`, { value: edits[key], placeholder: foe[key] ?? '没有', min, max }, set(key));
  };
  return [
    h('div', { className: 'fields' }, Object.entries(TUNABLE).map(([key, item]) => row(item.label, control(key, item), [SOURCES[sources[key]], item.hint].filter(Boolean).join('。')))),
    Object.keys(edits).length > 0 && controls(button('全部恢复自动', 'tune-reset', () => ui.change(() => delete app.settings.tune[foe.id]))),
  ];
}

const guideOf = (id) => LIBRARY.find((guide) => guide.id === id);

function foeList(app, ui) {
  const filter = ui.filter('bosses');
  const list = h('ul', { className: 'items' });
  const showList = () => {
    const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
    const found = app.foes
      .map((foe) => ({ ...foe, names: guideOf(foe.id)?.names ?? [] }))
      .filter(({ name, names }) => words.every((word) => [name, ...names].join(' ').toLowerCase().includes(word)))
      // 资料包里的和打过的排在前面，其余照策略库的顺序。
      .sort((a, b) => Number(Boolean(b.isOwn || b.isMet)) - Number(Boolean(a.isOwn || a.isMet)));
    list.replaceChildren(
      ...found.map(({ id, name, names, isMet, isOwn }) => {
        const guide = guideOf(id);
        const isNow = id === app.foe().foe.id;
        return h(
          'li',
          {},
          h(
            'button',
            { type: 'button', className: 'item', ariaPressed: String(isNow), onclick: () => ui.change(() => (app.settings.boss = id)), dataset: { focusKey: `boss:${id}` } },
            face(app, app.faces().of('bosses', id), name, 'none'),
            h('span', { className: 'text' }, h('strong', {}, name), h('small', {}, [names[0], guide && `HP ${formatLarge(guide.hp.at(-1))}`, guide && `${guide.omens.length} 种特殊技`].filter(Boolean).join(' · '))),
            (isMet || isOwn) && h('span', { className: 'tag' }, isOwn ? '资料包' : '打过'),
          ),
        );
      }),
    );
    if (found.length === 0) list.append(h('li', {}, note('没有找到。')));
  };
  showList();
  return [h('div', { className: 'filters' }, h('input', { type: 'search', value: filter.text, placeholder: 'Boss 的中文名、日文名或英文名', ariaLabel: '搜索 Boss', oninput: ({ target }) => ((filter.text = target.value), showList()), dataset: { focusKey: 'search' } })), list];
}

const TABS = [['list', '换对手'], ['moves', '特殊技'], ['traits', '机制'], ['numbers', '数值'], ['image', '图片']];

const PAGES = {
  list: (app, ui) => foeList(app, ui),
  moves: (app, ui, { foe }) => foeMoves(foe, STATUS_BOOK),
  traits: (app, ui, { foe }) => foeTraits(foe, STATUS_BOOK),
  numbers: (app, ui, { foe, sources }) => numbersOf(app, ui, foe, sources),
  image: (app, ui, { foe }) => imagePicker(app, ui, 'bosses', foe.id),
};

export const foeBrowser = (app, ui, tuned) =>
  card(
    'picker',
    h('h2', {}, tuned.foe.name, ' ', elementBadge(tuned.foe.element)),
    h('div', { className: 'tabs' }, segments('看什么', 'foe-tab', TABS, ui.foeTab, (tab) => ui.change(() => (ui.foeTab = tab)))),
    PAGES[ui.foeTab](app, ui, tuned),
  );
