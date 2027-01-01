/**
 * 武器：正在看的武器列表里，想要的禁祸武器在第几行第几个。
 */
import { viewWeapons } from '../../core/pages/weapons.js';
import { foldable, h } from '../dom.js';
import { choose, controls, detail, field, note, titled, waiting } from './parts.js';

/** 游戏里的武器列表一行 4 个。 */
const PER_ROW = 4;

/** 照游戏里的排法画成格子，符合的写出技能，其他的变淡。 */
function grid({ total }, all, items) {
  const cells = Array.from({ length: Math.ceil(total / PER_ROW) * PER_ROW }, (_, i) => {
    const [row, column] = [Math.floor(i / PER_ROW) + 1, (i % PER_ROW) + 1];
    const at = (list) => list.find((weapon) => weapon.row === row && weapon.column === column);
    const weapon = at(all);
    const isFound = Boolean(at(items));
    if (!weapon) return h('li', { className: 'cell empty', ariaLabel: `第 ${row} 行第 ${column} 个，不是禁祸武器` });
    return h(
      'li',
      { className: isFound ? 'cell found' : 'cell faded', title: `第 ${row} 行第 ${column} 个\n${weapon.name}` },
      h('strong', {}, weapon.label),
      h('small', {}, weapon.name),
      weapon.depth > 0 && h('small', {}, `深度 ${weapon.depth}`),
    );
  });
  return h('ol', { className: 'weapon-grid' }, cells);
}

function namingFields(view, { edit }) {
  const row = (label, hint, input) => h('li', {}, h('span', {}, label, h('small', {}, hint)), input);
  return h(
    'ul',
    { className: 'rows order' },
    view.kinds.map(({ value, text }) => row('武器', value, field(`武器 ${value} 的名字`, `weapon:${value}`, text.startsWith('武器 ') ? '' : text, (name) => edit('names', 'set', { kind: 'weapon', id: value, name })))),
    view.skills.filter(({ value }) => value).map(({ value, text }) => row('技能', value, field(`技能 ${value} 的名字`, `skill:${value}`, text === value ? '' : text, (name) => edit('weapons', 'nameSkill', { skill: value, name })))),
  );
}

/** @type {import('./host.js').Page} */
export const weapons = {
  id: 'weapons',
  keys: ['weapons', 'names'],
  render({ weapons: state, names }, ui) {
    const all = viewWeapons(state, names);
    if (!all) return [waiting('禁祸武器', '在游戏里打开武器列表，这里会标出正在看的那一页里哪些是禁祸武器、带着什么技能。')];
    const { id = null, skill = null } = ui.local;
    const view = viewWeapons(state, names, { id, skill });
    const options = (title, list) => [['', title], ...list.map(({ value, text }) => [value, text])];
    return [
      titled(
        '禁祸武器',
        all.at,
        ui.now,
        detail(`这一页 ${all.total} 把武器，${all.count} 把是禁祸武器${id || skill ? `，符合的 ${view.items.length} 把` : ''}。`),
        all.count > 0 && [
          controls(choose('哪种武器', 'odiant-kind', options('全部武器', all.kinds), id ?? '', (value) => ui.set({ id: value || null, skill: null })), choose('哪种技能', 'odiant-skill', options('全部技能', view.skills), skill ?? '', (value) => ui.set({ skill: value || null }))),
          grid(all, all.items, view.items),
          foldable(ui, 'weapon-names', '给武器和技能起名字', namingFields(all, ui), note('武器列表里只有编号和图标的文件名。武器的名字在编队、抽卡、掉落里见过就认得；技能的名字要自己起，对照游戏里的图标填一次就好。')),
        ],
      ),
    ];
  },
};
