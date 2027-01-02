/** 编队、角色、神器、禁祸武器，和打过的副本用的什么队伍。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { artifacts, readRules, rulesAsText, viewArtifacts } from '../src/core/pages/artifacts.js';
import { emptyPages } from '../src/core/pages/index.js';
import { viewLoadouts } from '../src/core/pages/loadouts.js';
import { lookupName, names } from '../src/core/pages/names.js';
import { viewWeapons, weapons } from '../src/core/pages/weapons.js';
import { createRecorder } from './battle-fixtures.js';
import { deckResponse } from './fixtures.js';
import { browse, contentPage, missingIn, NOON, raidResult } from './page-fixtures.js';

/* ---------- 编队 ---------- */

const skill = (name, text = '') => ({ name, description: text, image: 'ws_skill' });
const weapon = (id, name, more = {}) => ({ master: { id, name, attribute: '1', ...more.master }, param: { image_id: `${id}_03`, level: '250', arousal: { form: 1 }, odiant: { is_odiant_weapon: false }, ...more.param }, ...more.skills });
const summon = (id, name, own, more = {}) => ({ master: { id, name }, param: { id: own, image_id: `${id}_04`, ...more } });
/** 终末武器，第三格自己选。 */
const OPUS = '1040017000';

const GEAR = {
  weapons: {
    // 数字有时是字符串；没解锁的第二格是空的。
    1: weapon(OPUS, '終末の剣', { param: { skill_level: '18', attack: '3120', hp: 280, arousal: { form: 1, level: 4 } }, skills: { skill1: skill('紅蓮の神威'), skill2: [], skill3: skill('機炎方陣・背水III', 'キャラのHPが少ないほど攻撃力が上昇(大)') } }),
    2: weapon('1040000002', '禁禍の斧', { param: { odiant: { is_odiant_weapon: true }, augment_skill_icon_image: ['ex_skill_1'], augment_skill_info: [[{ show_value: '+5%' }]] } }),
    3: {},
  },
  summons: { 1: summon('2040000001', '主召唤', 11, { evolution: '6', level: '230', attack: 3_000, hp: 900 }), 2: summon('2040000002', '副召唤', 12), 3: {} },
  sub_summons: { 1: summon('2040000003', '只有副加护', 13) },
  quick_user_summon_id: 12,
  set_action: [{ name: 'ウェポンバースト', set_action_id: '900' }, { name: '', set_action_id: '' }],
  job: { master: { id: '100401', name: '職業' }, param: { id: 1 }, ability: { 1: { action_id: 1, name: '職業の技' } } },
  param: { image: '100401_sw_0_01' },
};
const deck = (more = {}) => ({ endpoint: 'deck', path: '/party/deck/1/2', response: deckResponse({ priority: 12, pc: GEAR, ...more }) });

describe('编队', () => {
  it('武器、召唤石、主角的技能都按格子记，空着的是 null', () => {
    const [{ gear }] = browse([deck()]).parties;
    const [main, odiant, empty] = gear.weapons;
    assert.deepEqual([main.name, main.element, main.level, main.key, main.awakening, main.awakeningLevel], ['終末の剣', '火', 250, '背水', 1, 4]);
    assert.deepEqual(main.skills.map(({ slot, name }) => [slot, name]), [[1, '紅蓮の神威'], [3, '機炎方陣・背水III']]);
    assert.deepEqual([odiant.odiant, odiant.key, empty], ['ex_skill_1', '', null]);
    assert.deepEqual(gear.summons.map((item) => item && [item.name, item.isQuick]), [['主召唤', false], ['副召唤', true], null, null, null]);
    assert.deepEqual(gear.subSummons.map((item) => item?.name), ['只有副加护', undefined]);
    assert.deepEqual(gear.leader, { job: '職業', image: '100401_sw_0_01', jobSkill: '職業の技', skills: [{ id: '900', name: 'ウェポンバースト' }] });
  });

  it('实际练到什么程度也记下来，没写的是 null', () => {
    const [{ gear, members }] = browse([deck()]).parties;
    const levels = ({ skillLevel, attack, hp, hasExtra }) => [skillLevel, attack, hp, hasExtra];
    assert.deepEqual(gear.weapons.slice(0, 2).map(levels), [[18, 3_120, 280, false], [null, null, null, true]]);
    const strength = ({ stars, level, attack, hp }) => [stars, level, attack, hp];
    assert.deepEqual(gear.summons.slice(0, 2).map(strength), [[6, 230, 3_000, 900], [null, null, null, null]]);
    assert.deepEqual([members[1].stars, members[1].level], [null, null]);
  });

  it('一件都没读到的项目记成没读全，诊断文件里会附上数据长什么样', () => {
    assert.deepEqual(missingIn(browse([deck()])), {});
    const bare = (items) => Object.fromEntries(Object.entries(items).map(([slot, { master }]) => [slot, master ? { master } : {}]));
    const data = browse([deck({ pc: { ...GEAR, weapons: bare(GEAR.weapons), summons: bare(GEAR.summons), param: {}, job: {} } })]);
    assert.deepEqual(missingIn(data).deck, ['武器的攻击力', '武器技能的等级', '武器的技能', '召唤石的攻击力', '召唤石突破到几星', '主角的立绘', '主角职业自带的技能']);
    assert.deepEqual(Object.keys(data.pageReports.deck.shape.deck.pc.weapons['#']), ['master']);
    // 空着的武器盘不算没读全。
    assert.deepEqual(missingIn(browse([deck({ pc: { ...GEAR, weapons: {}, summons: {} } })])), {});
  });

  it('好友召唤石在试算设置和选召唤石的页面上，重新看编队时还记得', () => {
    const opened = { endpoint: 'deckSetting', path: '/party/calculate_setting/1/2', response: { summon_id: 2040000009, image_id: '2040000009_01' } };
    const saved = { endpoint: 'deckSetting', path: '/party/save_calculate_setting', request: { group_priority: 1, priority: 2, summon_id: 2040000008, image_id: '2040000008_01' }, response: [] };
    const used = { endpoint: 'supporter', path: '/quest/content/supporter/300001/1', response: { option: { auto_select: { decks_info: { last_used_group_priority: 1, last_used_deck_priority: 2, supporter: { summon_id: 7, summon_image_id: '7_01' } } } } } };
    const supportAfter = (...events) => browse([deck(), ...events]).parties[0].support;
    assert.equal(supportAfter(), null);
    assert.deepEqual(supportAfter(opened, deck({ name: '改名' })), { id: '2040000009', image: '2040000009_01' });
    assert.deepEqual(supportAfter(opened, saved), { id: '2040000008', image: '2040000008_01' });
    assert.deepEqual(supportAfter(used), { id: '7', image: '7_01' });
    // 取消了好友召唤石。
    assert.equal(supportAfter(opened, { ...opened, response: { summon_id: null, image_id: null } }), null);
    // 别的队伍。
    assert.equal(supportAfter({ ...opened, path: '/party/calculate_setting/3/4' }), null);
  });

  it('看过编队之后，别的页面只有编号也认得出名字', () => {
    const book = browse([deck()]).names;
    assert.deepEqual([lookupName(book, 'weapon', OPUS), lookupName(book, 'summon', '2040000003_04'), lookupName(book, 'npc', '3040000001'), lookupName(book, 'weapon', '1')], ['終末の剣', '只有副加护', '剣士', '']);
    assert.equal(names.actions.set(book, { kind: 'weapon', id: '1', name: '我起的' }).weapon['1'], '我起的');
    assert.equal(names.actions.set(book, { kind: 'weapon', id: '1040000001', name: '' }).weapon['1040000001'], undefined);
  });

  it('不是编队的数据记成没读全，不会冲掉以前的', () => {
    const data = browse([deck(), { endpoint: 'deck', path: '/party/deck/1/2', response: {} }]);
    assert.deepEqual([data.parties.length, missingIn(data).deck], [1, ['编队']]);
  });
});

/* ---------- 角色 ---------- */

/** 技能的倍率在游戏数据里的写法：两下 400%，另外还有一种不打伤害的作用。 */
const DAMAGE_FIELDS = {
  type: 'loop_damage,loss',
  attribute: '11,',
  param_min: '400,10',
  param_max: '400,10',
  param_free2: '',
  frequency: '',
  ...Object.fromEntries([[300_000, 50], [400_000, 30], [500_000, 5], [1_000_000, 1]].flatMap(([line, keep], i) => [[`damage_limit${i + 1}`, `${line},`], [`damage_deduction${i + 1}`, `${keep},`]])),
};

describe('自己的角色', () => {
  const visit = (more = {}) => ({
    endpoint: 'character',
    path: '/npc/npc/77',
    response: {
      id: 77,
      master: { id: '3040000001', name: '剣士', attribute: 1 },
      param: { level: '100', evolution: 5, attack: '12345', hp: '1500' },
      npc_arousal_form: 2,
      has_npcaugment_constant: true,
      ability: {
        1: { action_id: 990011, name: '一閃', comment: '敵に火属性ダメージ', icon_type: '1', class_name: '12_1', recast: 7, user_full_auto_setting_flag: 1, ...DAMAGE_FIELDS },
        2: { action_id: 990021, name: '構え', comment: '自分の攻撃UP', icon_type: '3', class_name: '34_3', recast: 5, user_full_auto_setting_flag: 0, type: 'attack_up', param_min: '30' },
      },
      artifact: { skill1_info: { skill_id: 10015, name: '攻撃力', level: 5, effect_value: '+1200' }, skill2_info: null },
      ...more,
    },
  });
  const bonusPage = {
    endpoint: 'characterBonus',
    path: '/npczenith/content/index/77',
    response: contentPage(`<div class="cnt-zenith npc" data-user-npc-id="77"><div id="prt-extra-lb-list">
      <div class="prt-extra-lb-title">EXリミットボーナス</div>
      <div class="prt-extra-lb-info">
        <div class="prt-bonus-detail"><i class="prt-bonus-icon atk"></i><span class="txt-bonus-name">攻撃力</span><span class="txt-current-bonus">+1500</span></div>
        <div class="prt-bonus-detail is-master"><span class="txt-bonus-name">不算</span></div>
      </div>
      <div class="prt-extra-lb-title">エーテリアルプラス</div><div class="prt-extra-lb-info"></div>
    </div></div>`),
  };

  it('觉醒、戒指、自动技能、神器和 EX 强化合在一起', () => {
    const { characters } = browse([visit(), bonusPage]);
    const { at, ...character } = characters['77'];
    assert.equal(at, NOON + 1000);
    assert.deepEqual(character, {
      id: '3040000001',
      name: '剣士',
      element: '火',
      awakening: '攻击',
      hasRing: true,
      level: 100,
      stars: 5,
      attack: 12_345,
      hp: 1_500,
      skills: [{ isAuto: true }, { isAuto: false }],
      artifact: [{ name: '攻撃力', level: 5, value: '+1200' }],
      bonuses: [{ title: 'EXリミットボーナス', items: [{ name: '攻撃力', value: '+1500' }] }],
    });
  });

  it('再看一次详细页，EX 强化还在；开关自动技能马上更新', () => {
    const auto = { endpoint: 'characterAuto', path: '/npc/full_auto_ability_setting', request: { user_npc_id: 77, ability_num: 2, auto_execute_flag: 1 } };
    const { characters } = browse([visit(), bonusPage, visit({ npc_arousal_form: 1 }), auto]);
    assert.deepEqual([characters['77'].bonuses.length, characters['77'].awakening, characters['77'].skills[1].isAuto], [1, '平衡', true]);
    assert.deepEqual(browse([auto]).characters, {});
  });

  it('主角的强化页没有角色编号，不算没读全', () => {
    const data = browse([{ ...bonusPage, response: contentPage('<div class="cnt-zenith pc"></div>') }]);
    assert.deepEqual([data.characters, missingIn(data)], [{}, {}]);
  });
});

/* ---------- 神器 ---------- */

describe('神器', () => {
  const info = (group, quality = 3) => ({ skill_id: group * 10 + quality, skill_quality: quality, level: 1, name: '', effect_value: '+1%', is_max_quality: false });
  const artifact = (id, groups, more = {}) => ({ id, name: { ja: '神器' }, attribute: '3', kind: '2', is_locked: false, is_unnecessary: false, is_quirk: false, ...Object.fromEntries(groups.map((group, i) => [`skill${i + 1}_info`, info(group)])), ...more });
  const page = (list, number = 2) => ({ endpoint: 'artifacts', path: `/rest/artifact/list/${number}`, response: { list } });
  const [CRIT, HP, CAP, DROP, ATTACK] = [3001, 2001, 3015, 3031, 1001];
  const LIST = [artifact(1, [CRIT, HP, CAP, DROP]), artifact(2, [ATTACK, HP, CAP, DROP]), artifact(3, [], { is_quirk: true }), artifact(4, [CRIT, ATTACK, CAP, 5020]), artifact(5, [CRIT, CRIT, CAP, 5020]), artifact(6, [HP, HP, CAP, DROP])];
  const rule = (state, group, verdict) => artifacts.actions.setRule(state, { group, verdict });

  it('位置照游戏里的排法，一行 5 个；怪异神器没有技能', () => {
    const { page: number, items } = viewArtifacts(browse([page(LIST)]).artifacts);
    assert.equal(number, 2);
    assert.deepEqual(items.map(({ row, column }) => `${row}-${column}`), ['1-1', '1-2', '1-3', '1-4', '1-5', '2-1']);
    assert.deepEqual([items[2].skills, items[0].element, items[0].weapon], [[], '土', '短剑']);
    const [crit, , , drop] = items[0].skills;
    // 第四格没有品质。
    assert.deepEqual([crit.zh, crit.name, crit.quality, drop.zh, drop.quality], ['暴击率', 'クリティカル確率', 3, '道具掉率', null]);
  });

  it('神器、技能、装着它的角色都带着图的编号', () => {
    const worn = artifact(1, [], { artifact_id: 301010101, equip_npc_info: { image: '3040036000_01' }, skill1_info: { ...info(CRIT), icon_image: 'bonus_14' } });
    const [item] = viewArtifacts(browse([page([worn])]).artifacts).items;
    assert.deepEqual([item.picture, item.ownerPicture], [{ kind: 'artifact', names: ['301010101'] }, { kind: 'npc', names: ['3040036000_01'] }]);
    assert.deepEqual(item.skills[0].picture, { kind: 'bonus', names: ['bonus_14'] });
    const [plain] = viewArtifacts(browse([page(LIST)]).artifacts).items;
    assert.deepEqual([plain.picture, plain.ownerPicture, plain.skills[0].picture], [null, null, null], '没写就没有');
  });

  it('没用的技能够多就可以清理，有一个必留的就不清理', () => {
    let { artifacts: state } = browse([page(LIST)]);
    for (const group of [HP, CAP, DROP]) state = rule(state, group, 'bad');
    const verdicts = (change) => viewArtifacts(change).items.map(({ verdict }) => verdict);
    assert.deepEqual(verdicts(state), ['bad', 'bad', null, null, null, 'bad']);
    assert.deepEqual(verdicts(rule(state, CRIT, 'keep')), ['keep', 'bad', null, 'keep', 'keep', 'bad']);
    assert.deepEqual(verdicts(artifacts.actions.setLimit(state, 4)), [null, null, null, null, null, 'bad']);
    assert.equal(rule(state, HP, null).rules[HP], undefined);
    assert.deepEqual([viewArtifacts(state).bad, viewArtifacts(state, { isBadOnly: true }).items.length], [3, 3]);
  });

  it('按想要的技能找：有一个就行，或者全部都有', () => {
    const { artifacts: state } = browse([page(LIST)]);
    const found = (filter) => viewArtifacts(state, filter).items.map(({ id }) => id);
    assert.deepEqual(found({ groups: [ATTACK, DROP] }), ['1', '2', '4', '6']);
    assert.deepEqual(found({ groups: [ATTACK, DROP], isAll: true }), ['2']);
  });

  it('在游戏里锁定、标记之后马上更新', () => {
    const lock = { endpoint: 'artifactMark', path: '/rest/artifact/set_locked', request: { user_artifact_id: 1, is_locked: true } };
    const useless = { endpoint: 'artifactMark', path: '/rest/artifact/set_unnecessary', request: { user_artifact_id: 2, is_unnecessary: 1 } };
    const [first, second] = browse([page(LIST), lock, useless]).artifacts.list;
    assert.deepEqual([first.isLocked, first.isUnneeded, second.isLocked, second.isUnneeded], [true, false, false, true]);
  });

  it('游戏给的使用率：标出别的玩家常用的技能', () => {
    const usage = { endpoint: 'artifactUsage', path: '/rest/artifact/npc_artifact_skill_usage_analytics/1', response: { filter_group_list: { 1: { 1: { filter_id: 3 }, 2: { filter_id: 1 } }, 2: { 1: { filter_id: 17 } }, 3: { 1: { filter_id: 61 } } } } };
    const { artifacts: state } = browse([page(LIST), usage]);
    assert.deepEqual(state.popular, [CRIT, ATTACK, CAP, DROP]);
    assert.deepEqual(viewArtifacts(state).items[0].skills.map(({ isPopular }) => isPopular), [true, false, true, true]);
    assert.equal(artifacts.actions.forgetPopular(state).popular, null);
  });

  it('规则能复制出去再贴回来，也认得别的插件的写法', () => {
    const state = { rules: { [HP]: 'bad', [CRIT]: 'keep' }, limit: 2 };
    assert.deepEqual(readRules(rulesAsText(state)), state);
    // 那边的 limit 是「多于几个」。
    assert.deepEqual(readRules(JSON.stringify({ [HP]: 0, [CRIT]: 2, [CAP]: 1, limit: 3 })), { rules: { [HP]: 'bad', [CRIT]: 'keep', [CAP]: 'good' }, limit: 4 });
    for (const text of ['', '{', '[]', 'null', '{"1":2}', '{"2001":"别的"}']) assert.equal(readRules(text), null);
  });
});

/* ---------- 禁祸武器 ---------- */

describe('禁祸武器', () => {
  const item = (id, icon, { isOdiant = true, depth = 1, value = '' } = {}) => ({ master: { id }, param: { odiant: { is_odiant_weapon: isOdiant }, augment_skill_info: icon ? [[{ skill_id: 1, depth, show_value: value }]] : [], augment_image: [icon] } });
  const LIST = [item('1040000002', 'ex_skill_a', { depth: 3 }), item('1040000005', '', { isOdiant: false }), item('1040000002', 'ex_skill_b', { value: '+5%' }), item('1040000003', 'ex_skill_a'), item('1040000003', '')];
  const page = { endpoint: 'weapons', path: '/weapon/list/1', response: { list: LIST } };

  it('只列禁祸武器，位置照整页算；名字在编队页见过就认得', () => {
    const { weapons: state, names: book } = browse([deck(), page]);
    const view = viewWeapons(state, book);
    assert.deepEqual([view.total, view.count], [5, 4]);
    assert.deepEqual(view.items.map(({ name, label, depth, row, column }) => [name, label, depth, row, column]), [
      ['禁禍の斧', 'ex_skill_a', 3, 1, 1],
      ['禁禍の斧', '+5%', 1, 1, 3],
      ['武器 1040000003', 'ex_skill_a', 1, 1, 4],
      ['武器 1040000003', '没有技能', 0, 2, 1],
    ]);
    assert.deepEqual([view.items[0].picture, view.items[0].icon], [{ kind: 'weapon', names: ['1040000002'] }, { kind: 'augment', names: ['ex_skill_a'] }]);
    assert.equal(view.items[3].icon, null);
  });

  it('按武器和技能找；选了武器，只列它有的技能；技能可以自己起名字', () => {
    const { weapons: read, names: book } = browse([deck(), page]);
    const state = weapons.actions.nameSkill(read, { skill: 'ex_skill_a', name: '防御' });
    const view = viewWeapons(state, book, { id: '1040000002', skill: 'ex_skill_a' });
    assert.deepEqual([view.items.length, view.items[0].label], [1, '防御']);
    assert.deepEqual(view.skills.map(({ text }) => text), ['防御', '+5%']);
    assert.deepEqual(view.kinds.map(({ value }) => value), ['1040000002', '1040000003']);
    assert.deepEqual(weapons.actions.nameSkill(state, { skill: 'ex_skill_a', name: '' }).skills, {});
  });
});

/* ---------- 打过的配置 ---------- */

describe('打过的副本用的什么队伍', () => {
  /** 打一场、看结算。前排的编号要和编队对得上。 */
  function fight(from, raidId = 90001) {
    const battle = createRecorder({ from: { ...emptyPages(), ...from } });
    battle.start({ raid_id: raidId });
    battle.attack([]);
    return browse([raidResult({ raidId })], { from: battle.data });
  }
  const partyOf = ({ battles: [{ fighters }] }) => ({ npc: Object.fromEntries(fighters.slice(1, 4).map(({ id, name }, i) => [i + 1, { master: { id, name, attribute: 1 }, param: { id: i } }])) });

  it('看过结算才记；同一套队伍合在一起，再打开结算不重复算', () => {
    const matching = deck(partyOf(fight({})));
    const seen = browse([matching]);
    const once = fight(seen);
    assert.equal(once.loadouts.list.length, 1);
    const [{ party, runs, results, questId }] = once.loadouts.list;
    assert.deepEqual([party.name, runs, results.length, questId], ['火マグナ', 1, 1, once.battles[0].questId]);
    assert.deepEqual(browse([raidResult({ raidId: 90001 })], { from: once }).loadouts, once.loadouts);
    const twice = fight(once, 90002);
    assert.deepEqual([twice.loadouts.list.length, twice.loadouts.list[0].runs, twice.loadouts.list[0].results.length], [1, 2, 2]);
    // 换了一把武器就是另一套。
    const changed = fight(browse([deck({ ...partyOf(once), pc: { ...GEAR, weapons: { 1: GEAR.weapons[2] } } })], { from: twice }), 90003);
    assert.deepEqual(changed.loadouts.list.map(({ runs: count }) => count), [1, 2]);
  });

  it('没看过编队页、或者对不上号时不记', () => {
    assert.deepEqual(fight({}).loadouts.list, []);
    assert.deepEqual(fight(browse([deck()])).loadouts.list, []);
  });

  it('正要进的副本排在最前面', () => {
    const list = [{ questId: 'a', name: '甲' }, { questId: 'b', name: '乙' }, { questId: 'a', name: '甲' }];
    assert.deepEqual(viewLoadouts({ questId: 'b', list }), { current: 'b', quests: [{ id: 'b', name: '乙', count: 1 }, { id: 'a', name: '甲', count: 2 }] });
    assert.equal(viewLoadouts({ questId: 'x', list }).current, null);
    const opened = [{ endpoint: 'supporter', path: '/quest/content/supporter/300001/1', response: {} }, { endpoint: 'questCheck', request: { quest_id: 300002 } }];
    assert.equal(browse(opened.slice(0, 1)).loadouts.questId, '300001');
    assert.equal(browse(opened).loadouts.questId, '300002');
  });
});
