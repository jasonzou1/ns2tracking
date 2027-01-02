/** 编队页：整理成看得懂的样子、两支队伍比较、翻打过的配置。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { effectLabel } from '../src/core/damage/icons.js';
import { emptyPages } from '../src/core/pages/index.js';
import { bestSpeed, listLoadouts } from '../src/core/pages/loadouts.js';
import { snapshots } from '../src/core/pages/snapshots.js';
import { comparables, compareParties, partyAsText, placeLabel, usualPair, viewParty } from '../src/core/party-view.js';
import { deckResponse } from './fixtures.js';
import { browse, NOON } from './page-fixtures.js';

const weapon = (id, name, more = {}) => ({ master: { id, name, attribute: '1' }, param: { image_id: id, level: '200', ...more.param }, ...more.skills });
const summon = (id, name) => ({ master: { id, name }, param: { id: Number(id), image_id: id } });
const effect = (name, value, isMax = false) => ({ icon_img: `01_icon_${name}.png`, value, is_max: isMax });
const BLADE = weapon('1040017000', '終末の剣', { param: { arousal: { form: 1, form_name: '攻撃' } }, skills: { skill3: { name: '機炎方陣・背水III', description: '背水' } } });
const AXE = weapon('1040000002', '古い斧');

/** 打开一次编队页。 */
const visit = ({ weapons = { 1: BLADE, 2: AXE, 3: AXE, 11: AXE }, effects = [effect('might_01', '300%'), effect('hp', '50%')], ...more } = {}) => ({
  endpoint: 'deck',
  response: deckResponse({
    priority: 12,
    info: { effect_value_info: effects },
    pc: { weapons, summons: { 1: summon('2040000001', '主召唤'), 2: summon('2040000002', '副召唤') }, sub_summons: { 1: summon('2040000003', '只有副加护') }, quick_user_summon_id: 2040000002, job: { master: { name: '職業' } }, set_action: [{ name: '主角技能', set_action_id: 1 }], ...more.pc },
    ...more.deck,
  }),
});

const known = { names: emptyPages().names };

describe('整理一支队伍', () => {
  const character = {
    endpoint: 'character',
    response: { id: 3040000001, master: { id: '3040000001', name: '剣士', attribute: 1 }, npc_arousal_form: 2, ability: { 1: { action_id: 1, type: 'damage', user_full_auto_setting_flag: 1 }, 2: { action_id: 2, user_full_auto_setting_flag: 0 } }, artifact: { skill1_info: { skill_id: 10015, name: '攻撃力', level: 5, effect_value: '+1200' } } },
  };
  const { parties: [party], characters } = browse([visit(), character]);
  const view = viewParty(party, { ...known, characters });

  it('队员：主角带职业和技能，点开过详细页的写出自动技能和神器', () => {
    assert.deepEqual(view.members.map(({ name, role }) => [name, role]), [['主角', 'leader'], ['剣士', 'front'], ['魔法使い', 'front'], ['射手', 'front'], ['控え', 'bench']]);
    const [leader, swordsman, mage] = view.members;
    assert.deepEqual([leader.tags, leader.details[0].items[0].name], [['職業'], '主角技能']);
    assert.deepEqual([swordsman.autos, swordsman.details[0].title, swordsman.details[0].items], [[true, false], '神器', [{ name: '攻撃力 Lv5', value: '+1200' }]]);
    assert.deepEqual([mage.autos, mage.details, mage.at], [[], [], null]);
  });

  it('武器写清楚是哪一格，追加的三格另算；自己选的技能和觉醒写在后面', () => {
    assert.deepEqual(view.weapons.map(({ label, name }) => [label, name]), [['主手', '終末の剣'], ['2', '古い斧'], ['3', '古い斧'], ['追加 1', '古い斧']]);
    assert.deepEqual(view.weapons[0].notes, ['背水', '觉醒：攻撃']);
  });

  it('召唤石：主、副、只有副加护的、好友的', () => {
    const withSupport = { ...party, support: { id: '2040000001', image: '2040000001_01' } };
    const { names } = browse([visit()]);
    const { summons } = viewParty(withSupport, { names });
    assert.deepEqual(summons.map(({ label, name, isQuick }) => [label, name, isQuick]), [
      ['主召唤', '主召唤', false],
      ['副 1', '副召唤', true],
      ['副加护 1', '只有副加护', false],
      ['好友', '主召唤', false],
    ]);
    assert.deepEqual(summons.at(-1).picture, { kind: 'summon', names: ['2040000001_01', '2040000001'] }, '先用玩家现在的立绘，再用编号');
    // 没见过名字的写编号。
    assert.equal(viewParty(withSupport, known).summons.at(-1).name, '召唤石 2040000001');
  });

  it('合计写出名字，和伤害无关的也写；玩家指定过的照玩家的', () => {
    assert.deepEqual(view.totals.map(({ label, text }) => [label, text]), [['通常攻刃', '300%'], ['HP', '50%']]);
    assert.deepEqual(['01_icon_turn_dmg.png', '01_icon_windoptimus.png', '01_icon_mystery_07.png'].map((icon) => effectLabel(icon, {})), ['回合伤害', '神石加护', 'mystery_07']);
    assert.equal(effectLabel('01_icon_mystery_07.png', { '01_icon_mystery_07.png': 'caCap' }), '奥义上限');
  });

  it('写成文字', () => {
    assert.equal(
      partyAsText(view),
      [
        '火マグナ（第 1 组第 2 队）',
        '预测伤害：对有利属性 224,717，对普通属性 165,581',
        '前排：主角（職業）、剣士（火）、魔法使い（火）、射手（火）',
        '主角的技能：主角技能',
        '后备：控え（火）',
        '武器：主手 終末の剣 Lv200（背水，觉醒：攻撃）、2 古い斧 Lv200、3 古い斧 Lv200、追加 1 古い斧 Lv200',
        '召唤石：主召唤 主召唤、副 1 副召唤、副加护 1 只有副加护',
        '合计：通常攻刃 300%、HP 50%',
      ].join('\n'),
    );
  });

  it('第几组第几队', () => assert.deepEqual(['12', '105', '3', ''].map(placeLabel), ['第 1 组第 2 队', '第 10 组第 5 队', '', '']));
});

describe('两支队伍比较', () => {
  const stronger = { ...visit({ weapons: { 1: BLADE, 2: BLADE, 3: AXE, 11: AXE }, effects: [effect('might_01', '320%', true), effect('hp', '50%'), effect('ca_cap', '10%')] }) };
  stronger.response.deck.pc.damage_info.assumed_advantage_damage = 230_000;

  it('改了武器盘，自动留着改之前的样子；只是再看一次不算', () => {
    const { parties: once } = browse([visit(), visit()]);
    assert.equal(once[0].before, null);
    const { parties: [party] } = browse([visit(), stronger, stronger]);
    assert.equal(party.before.gear.weapons[1].name, '古い斧');
    assert.equal(party.before.before, undefined, '只留一份');
    const { parties: [again] } = browse([visit(), stronger, visit()]);
    assert.equal(again.before.gear.weapons[1].name, '終末の剣');
  });

  it('列出换了什么、数值差多少，有变化的在前', () => {
    const { parties: [party] } = browse([visit(), stronger]);
    const { estimate, totals, swaps } = compareParties(party.before, party, known);
    assert.deepEqual(estimate.map(({ diff }) => diff), [5283, 0]);
    assert.deepEqual(totals.map(({ label, before, after, diff, unit, isMax }) => [label, before, after, diff, unit, isMax]), [
      ['通常攻刃', 300, 320, 20, '%', true],
      ['奥义上限', 0, 10, 10, '%', false],
      ['HP', 50, 50, 0, '%', false],
    ]);
    const namesOf = (list) => list.map(({ name, count }) => [name, count]);
    assert.deepEqual(swaps.map(({ label, removed, added }) => [label, namesOf(removed), namesOf(added)]), [['武器', [['古い斧 Lv200', 1]], [['終末の剣 Lv200（背水，觉醒：攻撃）', 1]]]]);
    assert.equal(swaps[0].added[0].picture.kind, 'weapon');
    assert.deepEqual(compareParties(party, party, known).swaps, []);
  });

  it('默认拿刚改过的和改之前比，没改过的拿最近看过的两支', () => {
    const other = visit({ deck: { combination_id: 99, name: '别的队' } });
    const { parties } = browse([other, visit(), stronger]);
    const saved = snapshots.actions.add([], parties[0], NOON);
    assert.equal(saved[0].party.before, undefined);
    const choices = comparables(parties, saved, NOON);
    assert.deepEqual(choices.map(({ key }) => key.split(':')[0]), ['now', 'before', 'now', 'saved']);
    assert.match(choices.at(-1).label, /^火マグナ（\d\d:\d\d 存的）$/);
    assert.deepEqual(usualPair(choices), [`before:${parties[0].id}`, `now:${parties[0].id}`]);
    const { parties: two } = browse([other, visit()]);
    assert.deepEqual(usualPair(comparables(two, [], NOON)), [`now:${two[1].id}`, `now:${two[0].id}`]);
    assert.equal(usualPair(comparables(two.slice(1), [], NOON)), null);
    assert.deepEqual(snapshots.actions.remove(saved, saved[0].key), []);
  });
});

describe('翻打过的配置', () => {
  const party = (element) => ({ gear: { weapons: [{ element }] } });
  const result = (speed, more = {}) => ({ speed, isSolo: false, isReloaded: false, ...more });
  const LIST = [
    { key: 'a', questId: '1', party: party('火'), results: [result(100), result(900, { isReloaded: true })] },
    { key: 'b', questId: '1', party: party('水'), results: [result(300)] },
    { key: 'c', questId: '2', party: party('水'), results: [result(500)] },
    { key: 'd', questId: '1', party: party('水'), results: [result(null, { isSolo: true })] },
  ];
  const keys = (filter) => listLoadouts({ list: LIST }, { questId: '1', ...filter }).map(({ key }) => key);

  it('按副本、属性、单人筛选，可以把打得快的排前面', () => {
    assert.deepEqual([keys({}), keys({ element: '水' }), keys({ isSolo: true }), keys({ isFastest: true })], [['a', 'b', 'd'], ['b', 'd'], ['d'], ['b', 'a', 'd']]);
  });

  it('刷新过页面的数字不准，不算最快的', () => assert.deepEqual(LIST.map(bestSpeed), [100, 300, 500, 0]));
});
