/** 游戏里的编队搬进练习场，和写明哪些没照实算的那几句话。编号是真的，队伍是编的。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entryIn, measuresIn, optionsIn } from '../src/core/library/listed.js';
import { createSource } from '../src/core/library/source.js';
import { LEADER, readParty } from '../src/core/party.js';
import { bringIn, forgetSeen } from '../src/core/practice/bring-in.js';
import { createCatalog } from '../src/core/practice/catalog.js';
import { ownId } from '../src/core/practice/gear-ids.js';
import { belongingsOf, dressLeader, TYPICAL_LEADER } from '../src/core/practice/own.js';
import { readPack } from '../src/core/practice/pack.js';
import { describeMeasures } from '../src/core/practice/preview.js';
import { completeTeam } from '../src/core/practice/settings.js';
import { composeTeam, SUPPORT, swapSlots } from '../src/core/practice/setup.js';
import { SAMPLE_LEADER, SAMPLE_PACK } from '../src/data/practice-samples.js';
import { openLibrary } from '../src/panel/library.js';
import { deckResponse } from './fixtures.js';

const { library } = await openLibrary();
const { pack: samples } = readPack(SAMPLE_PACK);

/* ---------- 一支编出来的火队 ---------- */

const weapon = (id, name, { attribute = '1', level = '150', skillLevel = '15', attack = 2_500, hp = 300, skills = [], ...param } = {}) => ({
  master: { id, name, attribute },
  param: { id: 1, image_id: id, level, skill_level: skillLevel, attack: String(attack), hp: String(hp), ...param },
  ...Object.fromEntries(skills.map(([title, description], i) => [`skill${i + 1}`, title ? { name: title, description } : null])),
});
const stone = (id, name, { evolution = '5', level = '200', attack = 1_500, hp = 500 } = {}) => ({ master: { id, name, attribute: '1' }, param: { id: 1, image_id: id, evolution, level, attack, hp } });
const person = (id, name, { evolution = '4', level = '80' } = {}) => ({ master: { id, name, attribute: '1' }, param: { id: 1, image_id_3: `${id}_01`, evolution, level } });
const numbered = (items) => Object.fromEntries(items.map((item, i) => [i + 1, item]));

const SCYTHE = weapon('1040310700', '絶対否定の大鎌', { attack: 3_000, hp: 200, skillLevel: '20', skills: [['機炎方陣・神威III', '火属性キャラの攻撃力と最大HP上昇(大)'], ['ガンマ・リベレイション', ''], ['機炎方陣・渾身III', '火属性キャラのHPが多いほど攻撃力が上昇(大)']] });
const CANE = weapon('1040401500', 'コロッサスケーン・マグナ', { skills: [['機炎方陣・攻刃III', '火属性キャラの攻撃力上昇(特大)']] });
const WEAPONS = [SCYTHE, CANE, CANE];
const COLOSSUS = stone('2040034000', 'コロッサス・マグナ');
const AGNI = stone('2040094000', 'アグニス', { evolution: '3', level: '100', attack: 1_000, hp: 200 });
const PEOPLE = [person('3040440000', 'ミカエル'), person('3040050000', 'パーシヴァル', { evolution: '5', level: '100' }), person('3040999000', 'ダレカ'), person('3040425000', 'パーシヴァル')];
const JOB = { master: { id: '310601', name: '職業' }, ability: { 1: { name: '一の技' } } };

const deck = ({ weapons = WEAPONS, summons = [COLOSSUS, AGNI], sub = [], people = PEOPLE, pc = {}, info = {} } = {}) =>
  readParty(
    deckResponse({
      name: '虚构的火队',
      info: { weapon_skill_enhance_param: {}, assumed_normal_damage: 0, assumed_advantage_damage: 0, ...info },
      npc: numbered(people),
      pc: { weapons: numbered(weapons), summons: numbered(summons), sub_summons: numbered(sub), param: { image: '310601_sw_1_01' }, job: JOB, set_action: [{ set_action_id: 1, name: '二の技' }], ...pc },
    }),
    100,
  );

const skill = (name) => ({ id: `9:${name}`, name, text: '味方全体の攻撃力UP', iconType: 3, recastMax: 5 });
const WORN = [skill('一の技'), skill('二の技')];
const LEADER_SEEN = { [LEADER]: { name: '主角', pid: null, skills: [], pages: WORN, at: 1 } };
const NOW = { attack: null, weapons: { magna: 200 }, members: [] };

function bring(party, { from = 'page', isStale, support, details = {}, roster = LEADER_SEEN, summons = {}, setups = {}, books = library } = {}) {
  const own = belongingsOf({ roster, summons, parties: [party], details, library: books, source: books && createSource(books) });
  const catalogOf = (team) => createCatalog({ packs: [samples, dressLeader(own, team.leader).pack], library: books, own });
  const compose = (team) => composeTeam(team, catalogOf(team).forTeam(team)).units;
  const { team, notes } = bringIn({ party, from, isStale, support }, { now: NOW, guessed: null, unknown: [], ...setups }, { own, library: books, summons, leader: roster[LEADER], base: completeTeam({ members: [SAMPLE_LEADER] }), compose });
  return { own, team, notes: notes.join('\n'), catalog: catalogOf(team), units: compose(team) };
}

/* ---------- 搬进来 ---------- */

describe('编队页上的编队搬进练习场', () => {
  const party = deck();
  const { team, units, catalog } = bring(party, { support: { id: '2040094000', image: '2040094000_02' } });

  it('武器一把一把照搬，自己选的技能、实际的等级和数值也照搬', () => {
    assert.equal(team.grid, 'weapons');
    assert.deepEqual(team.weapons.map((id) => id && entryIn(id)), ['Scythe_of_Renunciation', 'Colossus_Cane_Omega', 'Colossus_Cane_Omega', ...Array(10).fill(null)]);
    assert.deepEqual(measuresIn('weapons', team.weapons[0]), { level: 150, skillLevel: 20, attack: 3_000, hp: 200 });
    assert.deepEqual(catalog.find('weapons', team.weapons[0]).skills.map(({ name }) => name).map((name) => name.replace(/ .*/, '')), ["Ironflame's", 'γ', "Ironflame's"]);
    assert.match(catalog.find('weapons', team.weapons[0]).skills[2].name, /Stamina/);
    assert.equal(describeMeasures('weapons', team.weapons[1]), '150 级，技能 15 级，攻击力 2,500，HP 300');
    assert.equal(catalog.find('weapons', team.weapons[1]).name, 'コロッサスケーン・マグナ', '显示游戏里的名字');
    assert.deepEqual([catalog.find('summons', team.summons[0]).name, catalog.find('summons', team.summons[0]).call.name], ['コロッサス・マグナ', 'コロッサス・マグナ']);
  });

  it('召唤石照突破的阶段，好友的放在好友那格，只有副加护的排在最后', () => {
    const { team: full } = bring(deck({ sub: [stone('2040185000', 'シヴァ'), stone('2040347000', 'ベリアル')] }), { support: { id: '2040094000', image: '' } });
    assert.deepEqual(full.summons.map((id) => id && entryIn(id)), ['Colossus_Omega', 'Agni', null, null, null, 'Agni', 'Shiva_(Summon)', 'Belial']);
    assert.deepEqual([full.summons[1], full.summons[SUPPORT]], ['lib:Agni@3.1000.200', 'lib:Agni'], '好友的不知道突破到几星');
    assert.equal(describeMeasures('summons', full.summons[1]), '3★，攻击力 1,000，HP 200');
  });

  it('没带进过战斗的人也在，后备不会跑到前排', () => {
    assert.deepEqual(team.members.map((id) => id && (entryIn(id) ?? id)), [ownId(LEADER), 'Michael', 'Percival', ownId('3040999000'), 'Percival_(Grand)', null]);
    const short = bring(deck({ people: [PEOPLE[0], null, null, PEOPLE[3]] })).team;
    assert.deepEqual(short.members.map((id) => id && (entryIn(id) ?? id)), [ownId(LEADER), 'Michael', null, null, 'Percival_(Grand)', null]);
  });

  it('资料库里没有日文名的角色，显示游戏里的名字和是哪个版本', () => {
    const summer = bring(deck({ people: [person('3040601000', 'アトゥム'), PEOPLE[3]] }));
    assert.deepEqual(summer.units.slice(1, 3).map(({ name }) => name), ['アトゥム (Summer)', 'パーシヴァル (Grand)']);
  });

  it('攻击力是自己的、每把武器的、自己的召唤石的加起来，擅长的武器 1.2 倍', () => {
    const swords = bring(deck({ weapons: [SCYTHE, weapon('1040099900', '新しい剣', { attack: 1_001, hp: 100 })] }));
    const [leader, michael] = swords.units;
    // 主角擅长主手的斧，ミカエル擅长剑；好友召唤石不算。
    assert.equal(leader.attack, TYPICAL_LEADER.attack + 3_600 + 1_001 + 2_500);
    assert.equal(michael.attack, library.find('characters', 'Michael').attack + 3_000 + 1_201 + 2_500);
  });

  it('主角带的是这支队伍的技能，立绘照编队页上的职业和武器', () => {
    assert.deepEqual([team.leader.skills.map(({ name }) => name), team.leader.weapon, team.leader.image], [['一の技', '二の技'], '1040310700', '310601_sw_1_01']);
    assert.deepEqual(units[0].skills.map(({ name }) => name), ['一の技', '二の技']);
    assert.equal(units[0].ca.name, library.read('weapons', 'Scythe_of_Renunciation').ca.name, '奥义是主手武器的');
  });

  it('点开过详细页的角色，用实际的攻击力和 HP；等级没到的技能不带', () => {
    const details = { 77: { id: '3040440000', name: 'ミカエル', level: 80, stars: 4, attack: 12_345, hp: 1_500, at: 50 } };
    const { team: known, catalog: shop, own } = bring(party, { details });
    assert.deepEqual(measuresIn('characters', known.members[1]), { level: 80, attack: 12_345, hp: 1_500 });
    assert.equal(shop.find('characters', known.members[1]).attack, 12_345);
    assert.deepEqual([own.characters.find(({ gameId }) => gameId === '3040440000').isMeasured, own.characters.find(({ gameId }) => gameId === '3040050000').isMeasured], [true, false]);
    // 编队页上也写着等级，那时更新。
    assert.deepEqual(measuresIn('characters', known.members[2]), { level: 100 });
  });
});

/* ---------- 不照实算的 ---------- */

describe('带进来的编队，哪些没照实算都写出来', () => {
  const noteOf = (more, options) => bring(deck(more), options).notes;

  it('资料库里没有的武器、召唤石和人', () => {
    const notes = noteOf({ weapons: [SCYTHE, weapon('1040099900', '新しい剣')], summons: [COLOSSUS, stone('2040999000', '新しい石')] });
    assert.match(notes, /资料库里没有的武器：「新しい剣」。只算了攻击力和 HP/);
    assert.match(notes, /资料库里没有的召唤石：「新しい石」/);
    assert.match(notes, /不知道技能的队员：「ダレカ」。资料库里没有，在游戏里点开一次 TA 的详细页就会补上。/);
  });

  it('认不出选了哪种技能的、没练满的、另外加的效果', () => {
    const notes = noteOf({
      weapons: [
        weapon('1040310700', '絶対否定の大鎌', { skills: [['機炎方陣・神威III', ''], ['謎の技', '不思議な効果'], ['機炎方陣・渾身III', '']] }),
        weapon('1040401500', 'コロッサスケーン・マグナ', { level: '100', skills: [['機炎方陣・攻刃', '火属性キャラの攻撃力上昇(中)']], augment_skill_info: [[{ skill_id: 1 }]], arousal: { is_arousal_weapon: true, form: 1, level: 4 } }),
      ],
    });
    assert.match(notes, /认不出自己选了哪一种的：「絶対否定の大鎌的技能 2」，先按第一种算/);
    assert.match(notes, /还没练满的武器：「コロッサスケーン・マグナ」/);
    assert.match(notes, /「コロッサスケーン・マグナ」的 AX 技能、禁祸武器自己的技能没有计入/);
    assert.match(notes, /武器的觉醒只算了攻击力和 HP/);
  });

  it('好友召唤石、追加的武器、主角没见过的技能', () => {
    const notes = noteOf({ weapons: [SCYTHE, ...Array(9).fill(CANE), CANE], pc: { set_action: [{ set_action_id: 1, name: '没见过的' }] } });
    assert.match(notes, /还没选好友召唤石/);
    assert.match(notes, /「追加」的那几把也算进去了/);
    assert.match(notes, /主角的「没见过的」还没见过说明/);
    assert.match(noteOf({}, { roster: {} }), /主角的技能还没见过。打开一次编队页/);
    assert.match(noteOf({}, { support: { id: '2040094000' } }), /好友的召唤石看不到突破到几星，按练满的算/);
    assert.doesNotMatch(noteOf(), /追加|没见过说明/);
  });

  it('旧版本读的编队没有记等级和数值，先按练满的算', () => {
    const party = deck();
    const old = structuredClone(party);
    for (const each of [...old.gear.weapons, ...old.gear.summons].filter(Boolean)) for (const key of ['skillLevel', 'attack', 'hp', 'hasExtra', 'stars', 'level']) delete each[key];
    const { team, notes } = bring(old);
    assert.match(notes, /这支队伍是旧版本读的/);
    assert.equal(team.weapons[1], 'lib:Colossus_Cane_Omega');
  });

  it('加护合计和编队页上的对不上时写出来；对得上就不提', () => {
    const { units } = bring(deck());
    const aura = units[0].aura.magna;
    assert.ok(aura > 0);
    const shown = (magna) => noteOf({ info: { weapon_skill_enhance_param: { weapon_skill_enhance: 0, weapon_skill_enhance_magna: magna } } });
    assert.match(shown(aura + 40), new RegExp(`加护合计和编队页上的对不上：这里是神石 0%、方阵 ${aura}%，游戏里是神石 0%、方阵 ${aura + 40}%`));
    assert.doesNotMatch(shown(aura), /加护合计/);
  });

  it('预测伤害反推的总攻击力差得不多时，差的算在主角自己身上；差得多就写出来', () => {
    const party = deck();
    const plain = bring(party);
    const total = plain.units[0].attack;
    assert.match(plain.notes, /主角自己的攻击力编队页上没有写，按常见的 9,000 算/);
    const close = bring(party, { setups: { now: { ...NOW, attack: total + 600 } } });
    assert.deepEqual([close.team.leader.attack, close.units[0].attack], [TYPICAL_LEADER.attack + 600, total + 600]);
    assert.doesNotMatch(close.notes, /攻击力编队页上没有写|反推/);
    const far = bring(party, { setups: { now: { ...NOW, attack: total * 2 } } });
    assert.equal(far.team.leader.attack, undefined);
    assert.match(far.notes, /按游戏的预测伤害反推，主角的总攻击力约/);
    // 合计里有不认得的图标时，反推的不可靠。
    assert.equal(bring(party, { setups: { now: { ...NOW, attack: total + 600 }, unknown: [{}] } }).team.leader.attack, undefined);
  });
});

/* ---------- 只有合计的 ---------- */

describe('武器盘还没读到的编队', () => {
  const roster = { ...LEADER_SEEN, 3040440000: { name: 'ミカエル', element: '火', pid: '3040440000_01', hp: 25_000, skills: [], at: 9 } };
  const partial = { ...deck(), isPartial: true };
  const setups = { now: { attack: 40_000, weapons: { magna: 300 }, members: [{ power: 100 }, { power: 110 }, { power: 90 }, { power: 100 }] } };

  it('用合计，HP 照战斗里看到的，攻击力照计算页填的比例', () => {
    const { team, units, notes } = bring(partial, { from: 'battle', roster, setups });
    assert.deepEqual([team.grid, team.weapons.every((id) => id === null), entryIn(team.mainHand[0])], ['totals', true, 'Scythe_of_Renunciation']);
    assert.deepEqual(team.totals, { element: 'fire', attack: 40_000, hp: 25_000, bonuses: { magna: 300 } });
    assert.deepEqual(units.slice(0, 3).map(({ attack, hp }) => [attack, hp]), [[40_000, 25_000], [44_000, 25_000], [36_000, 25_000]]);
    assert.match(notes, /武器盘还没读到，攻击力先按 40,000 算。在游戏里打开一次这支队伍的编队页，就会换成真正的武器盘。/);
    assert.match(bring(partial, { from: 'battle', roster, setups: { ...setups, guessed: { count: 6, hit: 1_080_000 } } }).notes, /看了 6 轮普攻，一下约 108 万/);
  });

  it('资料库还没读进来时也先用合计', () => assert.equal(bring(deck(), { books: null }).team.grid, 'totals'));
  it('编队页上一把武器都没有时用合计', () => assert.match(bring(deck({ weapons: [] })).notes, /没有读到武器/));
});

/* ---------- 改了之后 ---------- */

describe('战斗里看到的 HP', () => {
  const roster = { ...LEADER_SEEN, 3040440000: { name: 'ミカエル', element: '火', pid: '3040440000_01', hp: 25_000, skills: [], at: 9 } };
  const { team } = bring(deck(), { from: 'battle', roster });

  it('看过编队页、也打过的，HP 照战斗里的', () => {
    assert.deepEqual(team.typed, { 1: { hp: 25_000, isSeenHp: true } });
    assert.equal(bring(deck(), { from: 'page', roster }).team.typed[1], undefined, '编队页上看的时候可能已经换过武器');
  });

  it('换了武器或者召唤石就不算数了，自己填的留着', () => {
    const typed = { ...team.typed, 2: { attack: 50_000 }, 3: { hp: 9_999 } };
    const before = { ...team, typed };
    assert.equal(forgetSeen(before, before).typed, typed);
    assert.deepEqual(forgetSeen(before, { ...before, members: [null] }).typed, typed);
    assert.deepEqual(forgetSeen(before, { ...before, weapons: [null] }).typed, { 2: { attack: 50_000 }, 3: { hp: 9_999 } });
  });

  it('两个人互换，填过的数值跟着人走，没填过的不留空位', () => {
    const swap = (list, from, to) => {
      const copy = structuredClone({ ...team, typed: { ...team.typed, 3: { hp: 9_999 } } });
      swapSlots(copy, list, from, to);
      return forgetSeen(team, copy);
    };
    const [leader, michael, ...others] = team.members;
    assert.deepEqual(swap('members', 1, 4).members, [leader, others[2], others[0], others[1], michael, others[3]]);
    assert.deepEqual(swap('members', 1, 4).typed, { 3: { hp: 9_999 }, 4: { hp: 25_000, isSeenHp: true } });
    assert.deepEqual(swap('members', 1, 3).typed, { 1: { hp: 9_999 }, 3: { hp: 25_000, isSeenHp: true } });
    assert.deepEqual(swap('members', 2, 4).typed, { 1: { hp: 25_000, isSeenHp: true }, 3: { hp: 9_999 } });
    assert.deepEqual([swap('weapons', 0, 1).weapons[0], swap('weapons', 0, 1).typed], [team.weapons[1], { 3: { hp: 9_999 } }], '换了主手，战斗里看到的 HP 不算数');
  });

  it('选的技能跟着编号走', () => assert.ok(optionsIn(team.weapons[0]).some((option) => option > 0)));
});
