/**
 * 编队右边：看选中那一格里的东西，再从自己的、资料库、资料包里挑一个放进去。
 */
import { baseName, japaneseName } from '../../core/library/match.js';
import { ABSENT, entryIn, listedId, optionsIn, plainId, withOptions } from '../../core/library/listed.js';
import { RACES, WEAPON_KINDS } from '../../core/practice/effects.js';
import { describeMeasures, previewItem } from '../../core/practice/preview.js';
import { card, foldable, h } from '../../panel/dom.js';
import { button, choose, controls, detail, note } from '../../panel/pages/parts.js';
import { elementBadge, face, sectionList } from '../parts.js';
import { withTip } from '../tooltip.js';
import { imagePicker } from './images.js';
import { elementOptions } from './numbers.js';
import { LISTS } from './slots.js';

const MOST = 60;
const STYLES = { attack: '攻击型', defense: '防御型', special: '特殊型', heal: '回复型', balance: '平衡型' };

/* ---------- 现在放着的 ---------- */

/** 同一件东西有几种样子可以选的，每项一个选择框。 */
function optionPickers(app, ui, { list, index }, id) {
  const { kind } = LISTS[list];
  const options = app.catalog.optionsOf(kind, id);
  const chosen = optionsIn(id);
  const pick = (at) => (value) => {
    const next = options.map((_, i) => (i === at ? Number(value) : (chosen[i] ?? 0)));
    // 换了形态，奥义的版本要重新排，回到默认的。
    if (kind === 'characters' && at === 0) next[1] = 0;
    ui.edit((team) => (team[list][index] = withOptions(id, next)));
  };
  return options.flatMap(({ label, choices }, i) => {
    const at = chosen[i] ?? 0;
    // 带进来的武器，有的技能还没解锁。
    const all = [...(at === ABSENT ? [[String(ABSENT), '还没有这个技能']] : []), ...choices.map((text, j) => [String(j), text || '默认'])];
    return all.length > 1 ? h('label', { className: 'option' }, h('span', {}, label), choose(label, `option:${i}`, all, String(at), pick(i))) : [];
  });
}

function currentCard(app, ui, team) {
  const { list, index } = ui.slot;
  const { kind, labels, sizes } = LISTS[list];
  const id = team[list][index];
  const item = app.catalog.find(kind, id);
  const set = (value) => ui.edit((next) => (next[list][index] = value));
  const free = team[list].findIndex((other, i) => other === null && ui.fits(list, i, id));
  const measures = id ? describeMeasures(kind, id) : '';
  return card(
    'current',
    h('div', { className: 'title' }, h('h2', {}, labels[index]), id && controls(free >= 0 && list !== 'members' && button('复制到空格子', 'copy', () => ui.edit((next) => (next[list][free] = id))), button('拿掉', 'remove', () => set(null)))),
    !id && detail(`空着。从下面挑一${list === 'members' ? '个' : list === 'weapons' ? '把' : '个'}放进来。`),
    id && !item && detail('这件东西在资料里找不到了，可能是资料包被删掉了。'),
    item && [
      h('div', { className: 'who' }, face(app, app.faces().of(kind, id, sizes(index)), item.name, item.element), h('div', {}, h('strong', {}, item.name), elementBadge(item.element === 'any' ? ui.element : item.element), h('p', { className: 'muted' }, englishOf(app, kind, id, item.name)), measures && h('p', { className: 'muted' }, `自己的：${measures}`))),
      optionPickers(app, ui, ui.slot, id),
      foldable(ui, 'current-detail', '能做什么', sectionList(previewItem(kind, item, { skillLevel: team.skillLevel }))),
      foldable(ui, 'current-image', '换图片', ui.openSections.has('current-image') && imagePicker(app, ui, kind, id)),
    ],
  );
}

/** 资料库里的英文名，和显示的一样时不用写。 */
function englishOf(app, kind, id, shown) {
  const entry = entryIn(id);
  const name = entry && app.library?.find(kind, entry)?.name;
  return name && name !== shown ? name : '';
}

/* ---------- 挑 ---------- */

const raceLabel = (race = '') => race.split(/\s*\/\s*/).map((each) => RACES[each.toLowerCase()] ?? each).join('、');

/** 每一行小字写什么。 */
const SUBTITLES = {
  characters: ({ name, race, style, kinds = [] }) => [name, STYLES[style], raceLabel(race), kinds.map((kind) => WEAPON_KINDS[kind]).join('、')],
  weapons: ({ kind, skills = [] }) => [WEAPON_KINDS[kind], skills.map(({ name }) => name).filter(Boolean).join(' / ')],
  summons: ({ aura }) => [typeof aura === 'string' ? aura.split('\n')[0].slice(0, 90) : ''],
};
const subtitle = (kind, entry) => SUBTITLES[kind](entry).filter(Boolean).join(' · ');

/** 自己的武器写着种类，角色擅长什么看资料库。 */
const handles = (app, kind, item, weapon) => !weapon || item.kind === weapon || Boolean(app.library?.find(kind, entryIn(item.id))?.kinds?.includes(weapon));

/** 能放进这一格的东西：自己的、资料包里的、资料库里的。 */
function candidates(app, ui, { kind, isLeader }) {
  const { text, element, weapon } = ui.filter(kind);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item) => (!element || item.element === element || item.element === 'any') && words.every((word) => item.name.toLowerCase().includes(word));
  const isLeaderItem = (id) => Boolean(app.catalog.find(kind, id)?.leader);
  const fits = (id) => kind !== 'characters' || isLeaderItem(id) === isLeader;
  const own = (app.own[kind] ?? []).filter((item) => matches(item) && fits(item.id) && handles(app, kind, item, weapon)).map((item) => ({ id: item.id, name: item.name, element: item.element, sub: ['自己的', item.note].filter(Boolean).join(' · ') }));
  const ownIds = new Set(own.map(({ id }) => id));
  const written = app.catalog.written(kind).filter((item) => !ownIds.has(item.id) && !item.id.startsWith('own:') && matches(item) && fits(item.id) && !weapon).map((item) => ({ id: item.id, name: item.name, element: item.element, sub: '' }));
  if (isLeader || !app.library) return { items: [...own, ...written], more: 0, isLoading: !isLeader };
  const { total, entries } = app.library.search(kind, text, { element, weapon, limit: MOST });
  const listed = entries.map((entry) => ({ id: listedId(entry.id), name: kind === 'characters' ? japaneseName(entry.name) : entry.name, element: entry.element, sub: subtitle(kind, kind === 'characters' && baseName(entry.name) === entry.name && japaneseName(entry.name) === entry.name ? { ...entry, name: '' } : entry) }));
  // 有搜索词时，示例放在最后，免得挡住要找的。
  const items = [...own, ...(text ? [...listed, ...written] : [...written, ...listed])];
  return { items, more: total - entries.length, isLoading: false };
}

/** 放着的是不是它。资料库里的只有一行，选了哪种形态都算。 */
const isSame = (id, current) => Boolean(current) && (id === listedId(entryIn(id) ?? '') ? entryIn(id) === entryIn(current) : plainId(id) === plainId(current));

function itemRow(app, ui, kind, { id, name, element, sub }, current) {
  const element_ = element === 'any' ? ui.element : element;
  const button_ = h(
    'button',
    { type: 'button', className: 'item', ariaPressed: String(isSame(id, current)), onclick: () => ui.place(id), dataset: { focusKey: `item:${id}` } },
    face(app, app.faces().of(kind, id), name, element_),
    h('span', { className: 'text' }, h('strong', {}, name), sub && h('small', {}, sub)),
    elementBadge(element_),
  );
  return h('li', {}, withTip(button_, () => [h('h3', {}, name), sectionList(previewItem(kind, app.catalog.find(kind, id), { skillLevel: app.team().skillLevel }))]));
}

const HINTS = { characters: '英文名或日文名', weapons: '英文名，自己的也可以用日文名', summons: '英文名，自己的也可以用日文名' };

function pickerCard(app, ui, team) {
  const { list, index } = ui.slot;
  const { kind, labels, what } = LISTS[list];
  const isLeader = list === 'members' && index === 0;
  const filter = ui.filter(kind);
  const results = h('div', { className: 'results' });
  /** 打字时只更新下面的结果，不动输入框。 */
  const showResults = () => {
    const { items, more, isLoading } = candidates(app, ui, { kind, isLeader });
    results.replaceChildren(
      ...[
        isLoading && note('资料库正在读取……'),
        items.length > 0 ? h('ul', { className: 'items' }, items.map((item) => itemRow(app, ui, kind, item, team[list][index]))) : !isLoading && note('没有找到。换个写法，或者去掉筛选。'),
        more > 0 && note(`还有 ${more} 个，输入名字或者选属性缩小范围。`),
      ].filter(Boolean),
    );
  };
  const search = h('input', { type: 'search', value: filter.text, placeholder: `${what}的名字（${HINTS[kind]}）`, ariaLabel: `搜索${what}`, oninput: ({ target }) => ((filter.text = target.value), showResults()), dataset: { focusKey: 'search' } });
  const select = (key) => (value) => ((filter[key] = value), showResults());
  showResults();
  return card(
    'picker',
    h('h2', {}, `挑${what}放进「${labels[index]}」`),
    isLeader && detail('主角只能选主角：自己的主角（打开一次编队页就有），或者示例、资料包里的。'),
    !isLeader &&
      h(
        'div',
        { className: 'filters' },
        search,
        choose('属性', 'filter:element', elementOptions([['', '全部属性']]), filter.element, select('element')),
        kind !== 'summons' && choose(kind === 'weapons' ? '武器种类' : '擅长的武器', 'filter:weapon', [['', kind === 'weapons' ? '全部武器' : '擅长不限'], ...Object.entries(WEAPON_KINDS)], filter.weapon, select('weapon')),
      ),
    results,
  );
}

export const itemBrowser = (app, ui, team) => [currentCard(app, ui, team), pickerCard(app, ui, team)];
