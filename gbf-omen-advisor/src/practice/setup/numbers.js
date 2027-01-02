/**
 * 编队左边下半部分：合计、开局设定、存下来的编队，以及不排武器时直接填的合计。
 */
import { BONUSES, GROUPS } from '../../core/damage/bonuses.js';
import { SKILL_LEVELS } from '../../core/damage/weapon-skills.js';
import { ELEMENTS, REAL_ELEMENTS } from '../../core/elements.js';
import { AUTO_LEVEL } from '../../core/practice/grid.js';
import { viewTeam } from '../../core/practice/preview.js';
import { card, foldable, h } from '../../panel/dom.js';
import { button, choose, controls, detail, field, riskyButton } from '../../panel/pages/parts.js';
import { elementBadge, numberField, row } from '../parts.js';

export const elementOptions = (others = []) => [...others, ...REAL_ELEMENTS.map((element) => [element, `${ELEMENTS[element].label}属性`])];

/* ---------- 直接填合计 ---------- */

export function totalsForm(ui, { totals }) {
  const set = (key) => (value) => ui.edit(({ totals: next }) => (next[key] = value ?? totals[key]));
  const setBonus = (key) => (value) =>
    ui.edit(({ totals: next }) => {
      if (value) next.bonuses[key] = value;
      else delete next.bonuses[key];
    });
  const fields = (group) =>
    Object.entries(BONUSES)
      .filter(([, bonus]) => bonus.group === group)
      .map(([key, { label, isFlat }]) => row(label, numberField(label, `total:${key}`, { value: totals.bonuses[key], placeholder: 0, min: -100 }, setBonus(key)), isFlat ? '' : '%'));
  return [
    detail('不排武器，直接写合计：照游戏里编队页和「スキル効果量」的数字填。用读到的编队时已经自动填好。'),
    h(
      'div',
      { className: 'fields' },
      row('主角的属性', choose('主角的属性', 'total:element', elementOptions(), totals.element, set('element'))),
      row('攻击力', numberField('攻击力', 'total:attack', { value: totals.attack, min: 1 }, set('attack'))),
      row('HP', numberField('HP', 'total:hp', { value: totals.hp, min: 1 }, set('hp'))),
    ),
    Object.entries(GROUPS).map(([group, label]) => foldable(ui, `total-${group}`, label, h('div', { className: 'fields' }, fields(group)))),
  ];
}

/* ---------- 合计 ---------- */

export function sumCard(app, ui, team) {
  const { members, bonuses } = viewTeam(team, app.catalog.forTeam(team));
  const type = (slot, key) => (value) =>
    ui.edit(({ typed }) => {
      // 自己填的 HP 就不再是战斗里看到的了。
      const { [key]: _, ...others } = typed[slot] ?? {};
      if (key === 'hp') delete others.isSeenHp;
      typed[slot] = { ...others, ...(value !== undefined && { [key]: value }) };
      if (Object.keys(typed[slot]).length === 0) delete typed[slot];
    });
  const cell = (slot, key, value, label) => h('td', {}, numberField(label, `typed:${slot}:${key}`, { value: team.typed[slot]?.[key], placeholder: value, min: 1 }, type(slot, key)));
  return card(
    'sum',
    h('h2', {}, '合计'),
    members.length === 0
      ? detail('还没有队员。')
      : h(
          'table',
          { className: 'strength' },
          h('thead', {}, h('tr', {}, ['队员', '攻击力', 'HP'].map((title) => h('th', { scope: 'col' }, title)))),
          h('tbody', {}, members.map(({ slot, name, element, attack, hp }) => h('tr', {}, h('th', { scope: 'row' }, elementBadge(element), ' ', name), cell(slot, 'attack', attack, `${name}的攻击力`), cell(slot, 'hp', hp, `${name}的 HP`)))),
        ),
    members.length > 0 && detail('灰色的是算出来的，和游戏里显示的不一样时，直接填上游戏里的数。', Object.values(team.typed).some(({ isSeenHp }) => isSeenHp) && '填好的 HP 是最近一场战斗里看到的，换了武器或者召唤石就改回算出来的。'),
    bonuses.length > 0 && [
      h('h3', {}, '主角吃到的加成'),
      h('dl', { className: 'bonuses' }, bonuses.map(({ label, text, half, late, isMax }) => h('div', {}, h('dt', {}, label), h('dd', {}, text, isMax && h('small', { title: '已经到上限' }, '满'), half && h('small', {}, `半血 ${half}`), late && h('small', { title: '打了很多回合之后' }, `后期 ${late}`))))),
    ],
  );
}

/* ---------- 开局设定 ---------- */

const LEVELS = [[AUTO_LEVEL, '每把自己的'], ...SKILL_LEVELS.map((level) => [String(level), String(level)])];

const PERCENTS = [
  ['foeHpPercent', '敌人从多少 HP 开始', { min: 1, max: 100 }],
  ['startCharge', '开场的奥义槽', { max: 200 }],
  ['othersDamage', '其他玩家每回合打掉', { max: 100 }, '敌人最大 HP 的百分之几'],
];

export function optionsCard(app, ui, team) {
  const { options } = app.settings;
  const set = (change) => (value) => value !== undefined && ui.change(() => change(value));
  return card(
    'options',
    h('h2', {}, '开局设定'),
    h(
      'div',
      { className: 'fields' },
      PERCENTS.map(([key, label, range, hint]) => row(`${label}（%）`, numberField(label, `option:${key}`, { value: options[key], ...range }, set((value) => (options[key] = value))), hint)),
      [['green', '绿药水'], ['blue', '蓝药水']].map(([kind, label]) => row(label, numberField(label, `potion:${kind}`, { value: options.potions[kind], max: 99, step: 1 }, set((value) => (options.potions[kind] = value))))),
      row('一回合当作几秒', numberField('一回合当作几秒', 'option:turnSeconds', { value: options.turnSeconds, min: 1, max: 180 }, set((value) => (options.turnSeconds = value))), '弱体按秒写的，换成回合用'),
      team.grid === 'weapons' && row('武器技能等级', choose('武器技能等级', 'skillLevel', LEVELS, String(team.skillLevel), (level) => ui.edit((next) => (next.skillLevel = level === AUTO_LEVEL ? level : Number(level)))), '带进来的照游戏里的等级，自己挑的当作练满'),
    ),
  );
}

/* ---------- 存下来的编队 ---------- */

export function teamsCard(app, ui) {
  const { teams } = app.settings;
  const parties = app.parties().filter(({ gear }) => gear);
  const name = field('编队的名字', 'team-name', '', () => {}, { placeholder: '给现在的编队起个名字' });
  const save = () => {
    const title = name.value.trim() || `编队 ${teams.length + 1}`;
    ui.change(() => (app.settings.teams = [{ name: title, team: structuredClone(app.team()) }, ...teams.filter((other) => other.name !== title)]));
  };
  const group = (title, ...children) => h('div', { className: 'group' }, h('h3', {}, title), h('div', {}, ...children));
  return card(
    'teams',
    h('h2', {}, '换一套编队'),
    parties.length > 0 && group('读到的', controls(parties.map((party, i) => button(party.name, `party:${i}`, () => ui.useTeam(app.teamFrom(party)), { title: '带进来之后就是自己的编队，不再跟着游戏里换', disabled: !app.library })))),
    group('示例', controls(REAL_ELEMENTS.map((element) => button(ELEMENTS[element].label, `sample:${element}`, () => ui.useTeam(app.sampleFor(element)), { title: `${ELEMENTS[element].label}属性的示例队伍` })))),
    group(
      '存下来的',
      teams.length > 0 && h('ul', { className: 'saved' }, teams.map((saved, i) => h('li', {}, button(saved.name, `team:${i}`, () => ui.useTeam(saved.team)), riskyButton('删除', `team-delete:${i}`, () => ui.change(() => (app.settings.teams = teams.filter((other) => other !== saved))))))),
      controls(name, button('存下现在的编队', 'team-save', save)),
    ),
  );
}
