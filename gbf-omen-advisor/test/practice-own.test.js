import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createImageIndex, TALL } from '../src/core/cache/image-index.js';
import { ELEMENTS, strongAgainst } from '../src/core/elements.js';
import { createLibrary } from '../src/core/library/library.js';
import { createSource } from '../src/core/library/source.js';
import { encounters, latestBoss } from '../src/core/pages/encounters.js';
import { LEADER } from '../src/core/party.js';
import { createCatalog } from '../src/core/practice/catalog.js';
import { createFaces, faceKey } from '../src/core/practice/faces.js';
import { libraryFoes } from '../src/core/practice/foes.js';
import { belongingsOf, dressLeader, importNotes, ownId, teamFrom } from '../src/core/practice/own.js';
import { readPack } from '../src/core/practice/pack.js';
import { previewItem, viewTeam } from '../src/core/practice/preview.js';
import { completePractice, completeTeam, emptyPractice } from '../src/core/practice/settings.js';
import { composeTeam } from '../src/core/practice/setup.js';
import { TUNABLE, tuneFoe } from '../src/core/practice/tune.js';
import { SAMPLE_PACK, sampleTeam } from '../src/data/practice-samples.js';
import { startResponse } from './fixtures.js';
import { load, omen, plainBoss } from './practice-arena.js';
import { packFoe } from '../src/core/practice/foes.js';

const AT = 1_000;
const { pack: samples } = readPack(SAMPLE_PACK);

/* ---------- 遇到过的 Boss 和召唤石 ---------- */

const meet = (overrides, state = encounters.initial, now = AT) => encounters.on.start(state, { response: startResponse(overrides) }, { now });
const summonsOf = (...list) => ({ summon: list, supporter: {} });

describe('遇到过的 Boss 和召唤石', () => {
  it('记下 Boss 的立绘编号、属性、HP 和 CT', () => {
    const { bosses } = meet({
      background: '/sp/raid/bg/common_063.jpg',
      boss: { param: [{ name: { ja: 'Lv200 ウィルナス', en: '' }, cjs: 'enemy_7300001', enemy_id: '6050001', attr: '1', hp: 460_000_000, hpmax: 464_000_000, recast: 3, recastmax: '3' }] },
    });
    const [[id, seen]] = Object.entries(bosses);
    assert.equal(libraryFoes().find((foe) => foe.id === id).name, '威尔纳斯');
    assert.deepEqual(seen, { images: ['7300001', '6050001'], background: 'common_063', quest: '300000', element: 'fire', hp: 464_000_000, ct: 2, at: AT });
  });

  it('最近打过的那个：一场里有好几个时取 HP 最多的，没打过是 null', () => {
    const foes = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'c', name: '丙' }, { id: 'd', name: '丁' }];
    const bosses = { a: { at: 9, hp: 1 }, b: { at: 9, hp: 2 }, c: { at: 5, hp: 9 }, gone: { at: 99, hp: 1 } };
    assert.deepEqual(latestBoss({ bosses }, foes), { id: 'b', name: '乙', at: 9 });
    assert.equal(latestBoss({ bosses: {} }, foes), null);
  });

  it('攻略里没有的 Boss 不记', () => assert.deepEqual(meet({ boss: { param: [{ name: { ja: 'Lv1 スライム', en: '' }, hp: 100, hpmax: 100 }] } }).bosses, {}));

  it('召唤石记下效果、间隔和开场要等几回合；中途刷新时不改开场的', () => {
    const stone = (recast, turn) => ({ turn, ...summonsOf({ id: '2040001000', image_id: '2040001000_02', name: '水の石', attribute: '2', comment: '敵全体に水属性ダメージ', recast, require: '9', special_once_flag: '0' }) });
    const first = meet(stone(5, 1));
    assert.deepEqual(first.summons['2040001000'], { name: '水の石', image: '2040001000_02', element: 'water', text: '敵全体に水属性ダメージ', recast: 9, opening: 5, at: AT });
    assert.equal(meet(stone(2, 7), first, AT + 1).summons['2040001000'].opening, 5);
  });
});

/* ---------- 自己的角色和编队 ---------- */

const ENTRIES = {
  characters: [
    {
      id: 'Gabriel_(Grand)',
      name: 'Gabriel (Grand)',
      element: 'water',
      hp: 1_500,
      attack: 9_500,
      style: 'Attack',
      race: 'Primal',
      kinds: ['staff'],
      stars: 5,
      da: 10,
      ta: 5,
      ca: { name: 'Flood', text: 'Massive Water DMG to a foe.' },
      skills: [
        { name: 'Sphere', recast: '8 turns', lasts: '', learned: '', text: '5-hit, 100% Water damage to a foe (Damage cap: ~100,000 per hit).' },
        { name: 'Yarn', recast: '7 turns', lasts: '', learned: '', text: 'All allies gain 50% DA Up (Duration: 3 turns).' },
      ],
      passives: [],
    },
  ],
  weapons: [],
  summons: [],
};
const library = createLibrary(ENTRIES);
const source = createSource(library);

const skill = (id, text, iconType, recastMax, icon = `${id}_${iconType}`) => ({ id, name: `技${id}`, text, iconType, recastMax, icon });
const ROSTER = {
  [LEADER]: { name: '主角', pid: '310001', image: '310601_sw_1_01', hp: 30_000, at: 5, skills: [skill('1', '敵に水属性3回ダメージ', 1, 7), skill('2', '味方全体の攻撃力UP', 3, 9999)] },
  3040000001: { name: 'ガブリエル', element: '水', pid: '3040000001_02', image: '3040900000_01', hp: 25_000, at: 9, skills: [skill('11', '敵に水属性5回ダメージ', 1, 8), skill('12', '味方全体の連続攻撃確率UP', 3, 7)] },
  3040000002: { name: 'ダレカ', element: '水', pid: '3040000002_01', image: '3040000002_01', hp: 20_000, at: 7, skills: [skill('21', '敵に2回ダメージ', 1, 5)] },
};
const SUMMONS = { 2040001000: { name: '水の石', image: '2040001000_02', element: 'water', text: '味方全体の攻撃力UP', recast: 9, opening: 5, at: 3 } };
const own = belongingsOf({ roster: ROSTER, summons: SUMMONS, library, source });

const PARTY = {
  id: '1-1-1',
  name: '水队',
  members: [{ id: LEADER, name: '主角' }, { id: '3040000001', name: 'ガブリエル' }, { id: '3040000002', name: 'ダレカ' }, { id: '3040000009', name: '没见过' }],
  bench: [],
  gear: { weapons: [{ id: '1040000001', element: '水' }], summons: [{ id: '2040001000' }], subSummons: [] },
  support: null,
};
const NOW = { attack: 40_000, weapons: { magna: 300 }, members: [{ power: 100 }, { power: 110 }, { power: 90 }, { power: 100 }] };

describe('练习场：把自己的东西搬进来', () => {
  const catalog = createCatalog({ packs: [samples, own.pack], library });

  it('资料库认得的用资料库，认不得的和主角按游戏里的说明写', () => {
    assert.deepEqual(own.characters.map(({ id, name, isListed }) => [id, name, isListed]), [
      ['lib:Gabriel_(Grand)', 'ガブリエル', true],
      [ownId('3040000002'), 'ダレカ', false],
      [ownId(LEADER), '主角', false],
    ]);
    const leader = catalog.find('characters', ownId(LEADER));
    assert.deepEqual([leader.leader, leader.element], [true, 'any']);
    assert.deepEqual(leader.skills.map(({ name, type, recast, uses }) => [name, type, recast, uses]), [['技1', 'damage', 7, undefined], ['技2', 'buff', 0, 1]]);
    assert.equal(catalog.find('characters', ownId('3040000002')).element, 'water');
  });

  it('填过的、反推出来的倍率代替猜的', () => {
    const known = (book, key) => (book === 'skills' && key === '21' ? { multiplier: 777, cap: 888_000 } : null);
    const { pack } = belongingsOf({ roster: ROSTER, summons: {}, library, source, known });
    const [effect] = pack.characters.find(({ name }) => name === 'ダレカ').skills[0].effects;
    assert.deepEqual([effect.multiplier, effect.cap, effect.hits, effect.isGuess], [777, 888_000, 2, undefined]);
  });

  it('自己的召唤石能召唤，没读到的加护写明没有计入', () => {
    const stone = catalog.find('summons', ownId('2040001000'));
    assert.deepEqual([stone.call.recast, stone.call.opening, stone.aura], [9, 5, []]);
    assert.match(previewItem('summons', stone)[0].unknown[0], /加护没有计入/);
  });

  it('读到的编队：人、召唤石照搬，武器盘用合计，没见过的空着', () => {
    const team = teamFrom(PARTY, NOW, own, completeTeam(sampleTeam('water')));
    assert.deepEqual(team.members, [ownId(LEADER), 'lib:Gabriel_(Grand)', ownId('3040000002'), null, null, null]);
    assert.deepEqual(team.summons, [ownId('2040001000'), null, null, null, null, null]);
    assert.deepEqual([team.grid, team.totals], ['totals', { element: 'water', attack: 40_000, hp: 25_000, bonuses: { magna: 300 } }]);
    const { units } = composeTeam(team, catalog.forTeam(team));
    assert.deepEqual(units.map(({ attack, hp }) => [attack, hp]), [[40_000, 30_000], [44_000, 25_000], [36_000, 20_000]]);
  });

  it('主角的技能和奥义跟着编队存：带过别的组合，也照这支队伍的', () => {
    const [cut, heal] = [skill('3', '敵に水属性ダメージ', 1, 5), skill('4', '味方全体のHPを回復', 2, 6)];
    const seen = { ...ROSTER[LEADER], sets: [ROSTER[LEADER].skills, [cut, heal]] };
    const party = { ...PARTY, gear: { ...PARTY.gear, leader: { job: '', image: '', skills: [{ id: 'x', name: cut.name }, { id: 'y', name: heal.name }] } } };
    const now = { ...NOW, members: [{ power: 100, ca: { potency: { multiplier: 1_250, cap: 3_000_000, hits: 1 }, basis: 'inferred' } }, ...NOW.members.slice(1)] };
    const team = teamFrom(party, now, own, completeTeam(), seen);
    assert.deepEqual(team.leader, { skills: [cut, heal], ca: { multiplier: 1_250, cap: 3_000_000 }, weapon: PARTY.gear.weapons[0].id });

    const dressed = dressLeader(own, team.leader);
    const leader = createCatalog({ packs: [samples, dressed.pack], library }).find('characters', ownId(LEADER));
    assert.deepEqual([leader.skills.map(({ name }) => name), leader.ca.multiplier, leader.ca.cap, leader.leader], [['技3', '技4'], 1_250, 3_000_000, true]);
    assert.deepEqual(dressed.characters.find(({ id }) => id === leader.id).icons, [cut.icon, heal.icon]);
    // 倍率只是按常见的猜的，就不写死。
    assert.equal(teamFrom(PARTY, { ...NOW, members: [{ power: 100, ca: { potency: { multiplier: 450, cap: 1 }, basis: 'typical' } }] }, own, completeTeam(), seen).leader.ca, null);
    assert.equal(dressLeader(own, null), own);
  });

  it('直接用合计时，选了主手武器就用它的奥义；没选就用主角自己的', () => {
    const { weapons: [sword] } = load({ weapons: [{ id: 'sword', name: '剑', element: 'water', kind: 'sword', skills: [], ca: { name: '斩', multiplier: 999, cap: 777 } }] });
    const shop = createCatalog({ packs: [samples, own.pack, { weapons: [sword] }], library });
    const team = completeTeam(teamFrom(PARTY, NOW, own, completeTeam()));
    const caOf = (each) => composeTeam(each, shop.forTeam(each)).units[0].ca;
    assert.equal(caOf(team).multiplier, 450);
    assert.deepEqual([caOf({ ...team, mainHand: ['sword'] }).name, caOf({ ...team, mainHand: ['sword'] }).multiplier], ['斩', 999]);
    // 以前存的编队里留着排过的武器，用合计时不算数。
    assert.equal(caOf({ ...team, weapons: ['sword', ...team.weapons.slice(1)] }).multiplier, 450);
  });

  it('哪些是估计的、哪些没带进来，都写明白', () => {
    const notesOf = (found, setups = {}, seen = ROSTER[LEADER]) => importNotes(found, { now: NOW, guessed: null, unknown: [], ...setups }, own, teamFrom(found.party, NOW, own, completeTeam()), seen).join('\n');
    const everyone = { ...PARTY, members: PARTY.members.slice(0, 3) };
    assert.equal(notesOf({ party: everyone }), '');
    assert.match(notesOf({ party: PARTY }), /^没带进来的队员：没见过。/);
    assert.match(notesOf({ party: { ...everyone, support: { id: '2040999000', name: '別の石' } } }), /^没带进来的召唤石：別の石。/);
    assert.match(notesOf({ party: everyone, isStale: true }), /武器盘可能也换过/);
    assert.match(notesOf({ party: everyone }, {}, null), /主角没见过/);
    assert.match(notesOf({ party: { ...everyone, gear: { ...everyone.gear, leader: { skills: [{ name: '没见过的技能' }] } } } }), /先用最近一场带的/);
    assert.match(notesOf({ party: everyone }, { unknown: [{}, {}] }), /有 2 项不认得/);
    assert.match(notesOf({ party: everyone }, { now: { ...NOW, attack: null } }), /反推不出攻击力，攻击力先按 40,000 算/);
    const partial = { ...everyone, isPartial: true };
    assert.match(notesOf({ party: partial }, { guessed: { count: 6, hit: 1_080_000 } }), /看了 6 轮普攻，一下约 108 万/);
    assert.match(notesOf({ party: partial }, { now: { ...NOW, attack: null } }), /^武器盘还没读到，攻击力先按 40,000 算。/);
  });

  it('图片按战斗里见过的编号找，指定过的优先，没有就是 null', () => {
    const index = createImageIndex(['npc/s/3040900000_02', 'npc/raid_normal/3040900000_01', 'leader/s/310601_sw_1_01', 'ability/m/11_1', 'summon/ls/2040001000_02', 'summon/m/2040001000_02', 'custom//mine', 'enemy/m/7300001']);
    const bosses = { wilnas: { images: ['7300001'], background: '' } };
    const faces = createFaces({ index, chosen: {}, own, library, bosses });
    assert.equal(faces.of('characters', 'lib:Gabriel_(Grand)#0.1'), 'npc/raid_normal/3040900000_01');
    assert.equal(faces.of('characters', ownId(LEADER)), 'leader/s/310601_sw_1_01');
    assert.equal(faces.of('characters', ownId('3040000002')), null);
    assert.equal(faces.of('summons', ownId('2040001000')), 'summon/m/2040001000_02');
    assert.equal(faces.of('summons', ownId('2040001000'), TALL), 'summon/ls/2040001000_02');
    assert.equal(faces.of('bosses', 'wilnas'), 'enemy/m/7300001');
    assert.equal(faces.skill('lib:Gabriel_(Grand)', 0), 'ability/m/11_1');
    assert.equal(faces.skill('lib:Gabriel_(Grand)', 1), null);
    assert.equal(faces.background('wilnas'), null);
    const chosen = { [faceKey('characters', 'lib:Gabriel_(Grand)')]: 'custom//mine', [faceKey('weapons', 'sample-water-axe')]: 'summon/m/2040001000_02' };
    const picked = createFaces({ index, chosen, own });
    assert.equal(picked.of('characters', 'lib:Gabriel_(Grand)'), 'custom//mine');
    assert.equal(picked.of('weapons', 'sample-water-axe', TALL), 'summon/ls/2040001000_02');
  });

  it('资料包里写了图片的，优先用它', () => {
    const items = { characters: { hero: { image: '3040900000_02', skills: [{ image: '5_1' }, {}] } }, bosses: { 'my-boss': { image: '7300001' } } };
    const faces = createFaces({ index: createImageIndex(['npc/s/3040900000_02', 'ability/m/5_1', 'enemy/s/7300001']), chosen: {}, written: (kind, id) => items[kind]?.[id] });
    assert.equal(faces.of('characters', 'hero'), 'npc/s/3040900000_02');
    assert.equal(faces.of('bosses', 'my-boss'), 'enemy/s/7300001');
    assert.deepEqual([faces.skill('hero', 0), faces.skill('hero', 1)], ['ability/m/5_1', null]);
  });

  it('立绘先用剧情里的，再用几种大张的；小的头像不算', () => {
    const index = createImageIndex(['npc/s/3040900000_02', 'npc/zoom/3040900000_02', 'npc/sd/3040900000_02', 'body//3040900000_02', 'npc/m/3040900000_02']);
    const facesOf = (image) => createFaces({ index, chosen: {}, written: () => ({ image }) });
    assert.deepEqual(facesOf('3040900000_02').standing('hero'), ['body//3040900000_02', 'npc/sd/3040900000_02', 'npc/zoom/3040900000_02']);
    assert.deepEqual(facesOf('3040999000_01').standing('hero'), []);
  });

  it('找动画要用的：编号，还有实战里写着的文件名、主角的主手武器', () => {
    const items = { characters: [{ id: 'own:1', images: ['310601_sw_1_01'], icons: [], motion: 'kks_sw_1_01', hit: 'phit_sw_0001', weapon: '1040990001' }] };
    const faces = createFaces({ index: createImageIndex([]), chosen: {}, own: items, bosses: { wilnas: { images: ['7300001'] } } });
    assert.deepEqual(faces.clues('characters', 'own:1'), { images: ['310601_sw_1_01'], looks: ['kks_sw_1_01'], hits: ['phit_sw_0001'], weapon: '1040990001' });
    assert.equal(faces.clues('characters', 'own:1', '1040990002').weapon, '1040990002', '编队里换了主手武器');
    assert.deepEqual(faces.clues('bosses', 'wilnas').images, ['7300001', '7300553'], '打过的用见到的，再后面是同名的敌人');
    assert.deepEqual(faces.clues('bosses', 'fediel').images, ['7300653'], '没打过的');
  });

  it('自己指定了别的立绘，动画也跟着换；用自己的图片文件就不换', () => {
    const items = { characters: [{ id: 'own:1', images: ['3040111000_02'], icons: [], motion: 'npc_3040111000_02', hit: 'phit_3040111000' }] };
    const cluesOf = (picture) => createFaces({ index: createImageIndex([]), chosen: { [faceKey('characters', 'own:1')]: picture }, own: items }).clues('characters', 'own:1');
    const { images, looks, hits } = cluesOf('npc/raid_normal/3710001000_01');
    assert.deepEqual([images, looks, hits], [['3710001000_01', '3040111000_02'], [], []]);
    assert.deepEqual(cluesOf('npc/s/3040111000_01').looks, ['npc_3040111000_02'], '还是同一个人的，实战里见过的照样算数');
    assert.deepEqual(cluesOf('custom//mine').images, ['3040111000_02']);
  });

  it('资料库里写着游戏编号的，不用见过也能找到图片', () => {
    const numbered = createLibrary({ ...ENTRIES, characters: [{ ...ENTRIES.characters[0], gameId: '3040111000' }] });
    const faces = createFaces({ index: createImageIndex(['npc/m/3040111000_01']), chosen: {}, library: numbered });
    assert.equal(faces.of('characters', 'lib:Gabriel_(Grand)'), 'npc/m/3040111000_01');
    const catalog = { artsOf: (id) => [`${id}_01`, `${id}_02`], complete: (clues) => clues };
    const latest = createFaces({ index: createImageIndex(['npc/m/3040111000_01', 'npc/m/3040111000_02']), chosen: {}, library: numbered, catalog });
    assert.equal(latest.of('characters', 'lib:Gabriel_(Grand)'), 'npc/m/3040111000_02', '知道有几张立绘时用最新的');
    assert.deepEqual(latest.clues('characters', 'lib:Gabriel_(Grand)').images, ['3040111000_02']);
  });
});

describe('在导入的图片里找', () => {
  const index = createImageIndex(['npc/m/3040036000_01', 'npc/s/3040036000_02', 'npc/raid_normal/3040036000_02', 'npc/zoom/3040036000_02_1', 'weapon/m/1040001000']);

  it('先看是不是同一张立绘，再看尺寸；没有就用别的立绘', () => {
    assert.equal(index.find('npc', ['3040036000_02']), 'npc/raid_normal/3040036000_02');
    assert.equal(index.find('npc', ['3040036000_02'], ['s']), 'npc/s/3040036000_02');
    assert.equal(index.find('npc', ['3040036000_02_9']), 'npc/raid_normal/3040036000_02');
    assert.equal(index.find('npc', ['3040036000_03']), 'npc/raid_normal/3040036000_02');
    assert.equal(index.find('npc', ['3040999000', '3040036000_01']), 'npc/m/3040036000_01');
    assert.equal(index.find('weapon', ['3040036000']), null);
  });

  it('列出来时同一张立绘只有一份', () => {
    assert.deepEqual(index.list('npc'), ['npc/m/3040036000_01', 'npc/raid_normal/3040036000_02', 'npc/zoom/3040036000_02_1']);
    assert.deepEqual([index.list('enemy'), index.counts()], [[], { npc: 4, weapon: 1 }]);
    assert.deepEqual([index.has('npc/s/3040036000_02'), index.has('npc/m/3040036000_02'), index.has('enemy/m/1')], [true, false, false]);
  });
});

/* ---------- Boss 的数值 ---------- */

describe('练习场：Boss 的数值从哪来', () => {
  const foe = packFoe(load({ bosses: [plainBoss({ defense: undefined, ct: undefined, omens: [omen('一击', { type: 'ct' })], phases: [{ below: 50, attack: 2_000 }] })] }).bosses[0]);
  const seen = { images: [], background: '', element: 'dark', hp: 101_000_000, ct: 3, at: AT };

  it('没改过时照原样，缺的写明是假设', () => {
    const { foe: same, sources } = tuneFoe(foe);
    assert.deepEqual(same, foe);
    assert.deepEqual(sources, { element: 'guide', hp: 'guide', attack: 'guide', defense: 'assumed', ct: 'assumed', resist: 'guide', ceiling: 'assumed' });
  });

  it('打过的用读到的 HP 和 CT；攻略写了属性就不改', () => {
    const { foe: tuned, sources } = tuneFoe(foe, {}, seen);
    assert.deepEqual([tuned.hp, tuned.ct, tuned.element, tuned.assumed], [101_000_000, 3, 'fire', ['防御值', '单次伤害封顶']]);
    assert.deepEqual([sources.hp, sources.ct, sources.element], ['seen', 'seen', 'guide']);
  });

  it('自己填的优先，低 HP 时会变的跟着按比例变', () => {
    const { foe: tuned, sources } = tuneFoe(foe, { attack: 3_000, ct: 5, ceiling: 'low' }, seen);
    assert.deepEqual([tuned.attack, tuned.ct, tuned.phases[0].attack, tuned.ceiling], [3_000, 5, 6_000, 'low']);
    assert.deepEqual([sources.attack, sources.ct, sources.ceiling], ['typed', 'typed', 'typed']);
  });

  it('单次伤害封顶照 Boss 的种类，没查到的按 1310 万并写明是假设', () => {
    const built = (id) => libraryFoes().find((each) => each.id === id).build();
    for (const [id, ceiling, isKnown] of [['wilnas', 'low', true], ['mugen', 'high', true], ['belial', 'high', false]]) {
      const found = built(id);
      assert.deepEqual([found.ceiling, !found.assumed.includes('单次伤害封顶')], [ceiling, isKnown], id);
    }
  });

  it('每一种假设的数值都能改', () => {
    const labels = new Set(Object.values(TUNABLE).map(({ label }) => label));
    for (const { build } of libraryFoes()) for (const label of build().assumed) assert.ok(labels.has(label), label);
  });

  it('打有属性的敌人，总有一种属性有利', () => {
    for (const element of Object.keys(ELEMENTS)) assert.equal(strongAgainst(element) === null, element === 'none');
    assert.equal(strongAgainst('fire'), 'water');
  });
});

/* ---------- 介绍和设置 ---------- */

describe('练习场：编队时看的介绍', () => {
  const pick = (list) => list.map(({ label, name, note, lines }) => [label, name, note, lines]);

  it('武器技能写出加多少；浑身、背水写明什么时候最强', () => {
    const { weapons: [weapon] } = load({
      weapons: [{ id: 'w', name: '示例枪', element: 'water', kind: 'spear', skills: [{ name: '攻刃', use: 'magna-might-big' }, { name: '浑身', use: 'magna-stamina-big' }, { name: '背水', use: 'normal-enmity-big' }] }],
    });
    const [might, stamina, enmity] = pick(previewItem('weapons', weapon));
    assert.deepEqual(might, ['技能 1', '攻刃', '技能等级 15，受方阵系加护增强', ['方阵攻刃 +18%']]);
    assert.match(stamina[3][0], /^方阵浑身 \+[\d.]+%（HP 满时，越低越弱）$/);
    assert.match(enmity[3][0], /^通常背水 \+[\d.]+%（HP 快没有时，越高越弱）$/);
  });

  it('角色写明每个技能的间隔、次数和选项', () => {
    const { characters: [character] } = load({
      characters: [{ id: 'c', name: '示例', element: 'fire', skills: [{ name: '一', recast: 7, opening: 3, effects: [{ type: 'status', status: 'atkUp', target: 'party', value: 30, turns: 3 }], choices: [{ name: '甲', effects: [] }] }, { name: '二', uses: 1, effects: [] }] }],
    });
    assert.deepEqual(pick(previewItem('characters', character)).slice(0, 3), [
      ['技能 1', '一', '间隔 7 回合，开场要等 3 回合', ['我方全体：攻击 UP 30%，3 回合']],
      ['可以选', '甲', '', []],
      ['技能 2', '二', '整场 1 次', []],
    ]);
  });

  it('整支队伍：每个人的攻击和 HP，主角吃到的合计', () => {
    const team = completeTeam(sampleTeam('water'));
    const { members, bonuses, element } = viewTeam(team, createCatalog({ packs: [samples] }).forTeam(team));
    assert.deepEqual([element, members.length, members[0].slot], ['water', 6, 0]);
    const stamina = bonuses.find(({ key }) => key === 'magnaStamina');
    assert.ok(Number.parseFloat(stamina.text) > Number.parseFloat(stamina.half));
    assert.equal(bonuses.find(({ key }) => key === 'supplement').isMax, true);
  });
});

describe('练习场记着的东西', () => {
  it('旧版本存的、缺了几项的也能用', () => {
    assert.deepEqual(completePractice(), emptyPractice());
    const { team, teams, options } = completePractice({ team: { members: ['a'] }, teams: [{ name: '一队', team: {} }], options: { potions: { green: 9 } } });
    assert.deepEqual([team.members, team.weapons.length, team.grid, team.skillLevel], [['a', null, null, null, null, null], 13, 'weapons', 'auto']);
    assert.deepEqual([teams[0].name, teams[0].team.summons.length], ['一队', 6]);
    assert.deepEqual([options.potions, options.turnSeconds], [{ green: 9, blue: 1 }, 20]);
  });
});
