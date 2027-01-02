/** 练习场用得到服务器上的哪些文件，和下载时说的话。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeDownload, describeEnd, formatSize } from '../src/core/cache/download-guide.js';
import { pathOf } from '../src/core/cache/image-key.js';
import { GROUPS, sizeOf, wantsOfBattle, wantsOfGroup } from '../src/core/cache/wants.js';
import { openCatalog } from '../src/core/motion/catalog.js';
import { keyOfSheet, sheetsIn } from '../src/core/motion/sheets.js';
import { castOf, weaponOf } from '../src/core/practice/cast.js';
import { npcFile } from './motion-files.js';

const catalog = openCatalog();
const SWORD = '1040016700';
const namesOf = (wants) => wants.map(({ names }) => names[0]);

describe('动画用哪些动作图', () => {
  it('从脚本的文字里找到的，和整个读出来的一样', () => {
    const name = 'npc_3040000000_01';
    for (const isNew of [false, true]) assert.deepEqual(sheetsIn(name, npcFile(name, { isNew })).toSorted(), [`${name}_a`, `${name}_b`]);
    assert.throws(() => sheetsIn(name, '不是动画'));
  });

  it('手上拿的武器换成那一把的图，不知道是哪一把就没有', () => {
    assert.equal(keyOfSheet('npc_3040000000_01_a', SWORD), 'atlas//npc_3040000000_01_a');
    assert.deepEqual(['weapon', 'weapon_l', 'weapon_r'].map((sheet) => keyOfSheet(sheet, SWORD)), [`atlas//${SWORD}`, `atlas//${SWORD}_1`, `atlas//${SWORD}_2`]);
    assert.equal(keyOfSheet('weapon'), null);
    assert.equal(keyOfSheet('shield', SWORD), 'atlas//shield');
  });

  it('敌人的动作图另放一种；奥义的背景是 jpg，别的是 png', () => {
    assert.equal(keyOfSheet('enemy_7300843_a'), 'sheet//7300843_a');
    assert.deepEqual(['nsp_3040000000_01_s2_a', 'nsp_3040000000_01_s2_bg', 'nsp_3040000000_01_s2_bg2', 'enemy_7300843_a'].map((sheet) => pathOf(keyOfSheet(sheet))), [
      'cjs/nsp_3040000000_01_s2_a.png',
      'cjs/nsp_3040000000_01_s2_bg.jpg',
      'cjs/nsp_3040000000_01_s2_bg2.jpg',
      'cjs/enemy_7300843_a.png',
    ]);
  });
});

/* ---------- 一场战斗 ---------- */

/** 一个主角、一个队员、一个 Boss，每样东西都有。 */
const CAST = {
  people: [
    { clues: catalog.complete({ images: ['110401_sw_1_01'], weapon: SWORD }), skills: 1, icons: ['12_1'] },
    { clues: catalog.complete({ images: ['3040036000_02'] }), skills: 2, icons: [] },
  ],
  foes: [{ clues: { images: ['7300843'] }, background: 'event_1' }],
  summons: [{ images: ['2040094000'] }],
  weapons: [SWORD, '1040401500'],
  statuses: [['1001', '1002', '1003', '1004']],
};

describe('一场战斗要用的', () => {
  const wants = wantsOfBattle(catalog, CAST);
  const find = (pattern) => namesOf(wants).filter((name) => pattern.test(name));

  it('先是台上的人：主角要带着手上的武器，Boss 也算', () => {
    const bodies = wants.filter(({ isBody }) => isBody);
    assert.deepEqual(wants.slice(0, bodies.length), bodies);
    assert.deepEqual(bodies.map(({ names: [first], weapon }) => [first, weapon]), [['pld_sw_1_01', SWORD], ['npc_3040036000_02', undefined], ['enemy_7300843', undefined]]);
    assert.ok(bodies.every(({ names }) => names.length <= 3));
  });

  it('普攻、奥义、每个技能的特效，Boss 的特殊技，召唤的两段', () => {
    assert.deepEqual(find(/^phit_/).length, 2);
    assert.deepEqual(find(/^n?sp_/).length, 2);
    assert.deepEqual(find(/^ab_(?:all_)?3040036000/).map((name) => name.slice(-2)), ['01', '02']);
    assert.ok(find(/^esp_7300843/).length > 1);
    const [attack, damage] = find(/^summon_2040094000/);
    assert.match(attack, /_attack$/);
    assert.equal(damage, attack.replace('_attack', '_damage'));
  });

  it('头像、背景、图标：主角的图在另一个地方，主手武器多要一张大的', () => {
    assert.deepEqual(find(/^(?:leader|npc|enemy|background|summon|weapon|ability)\//), [
      'leader/raid_normal/110401_sw_1_01',
      'leader/s/110401_sw_1_01',
      'npc/raid_normal/3040036000_02',
      'npc/s/3040036000_02',
      'enemy/m/7300843',
      'enemy/s/7300843',
      'background//event_1',
      'summon/m/2040094000',
      `weapon/m/${SWORD}`,
      `weapon/ls/${SWORD}`,
      'weapon/m/1040401500',
      'ability/m/12_1',
    ]);
    assert.deepEqual(wants.at(-1).names, ['status/x64/1001', 'status/x64/1002', 'status/x64/1003']);
  });

  it('什么都不知道的人和 Boss 不要东西；奇怪的编号拼不进地址', () => {
    const bare = { people: [{ clues: { images: [] }, skills: 3, icons: ['../secret'] }], foes: [{ clues: { images: ['x/../y'] }, background: '' }], summons: [], weapons: [], statuses: [[]] };
    assert.deepEqual(wantsOfBattle(catalog, bare), []);
  });
});

describe('一场战斗里有谁', () => {
  const faces = {
    clues: (kind, id, weapon) => ({ images: id === '没图' ? [] : [`${id}的图`], weapon: weapon || (kind === 'characters' ? '见过的武器' : undefined) }),
    iconOf: (id, skill) => (skill === 0 ? `${id}的图标` : ''),
    backgroundOf: (id) => `${id}的背景`,
    statusNames: () => [['1001']],
  };
  const setup = { units: [{ id: '主角', leader: true, skills: [{}, {}] }, { id: '队员', skills: [{}] }], foes: [{ id: 'Boss' }], summons: [{ id: '石头' }], mainHand: '剑' };

  it('主角拿的是编队里的主手；没有图就用见到的时候拿的；别人不拿', () => {
    assert.deepEqual([weaponOf(faces, setup, 0), weaponOf(faces, { ...setup, mainHand: '没图' }, 0), weaponOf(faces, { ...setup, mainHand: null }, 0), weaponOf(faces, setup, 1)], ['剑的图', '见过的武器', '见过的武器', '']);
  });

  it('照编队列出每一样；直接填合计的时候只有主手', () => {
    const team = { grid: 'weapons', weapons: ['剑', null, '枪', '没图'], mainHand: ['弓'] };
    const cast = castOf(faces, setup, team);
    assert.deepEqual(cast.people, [
      { clues: { images: ['主角的图'], weapon: '剑的图' }, skills: 2, icons: ['主角的图标'] },
      { clues: { images: ['队员的图'], weapon: '见过的武器' }, skills: 1, icons: ['队员的图标'] },
    ]);
    assert.deepEqual([cast.foes[0].background, cast.summons[0].images, cast.weapons, cast.statuses], ['Boss的背景', ['石头的图'], ['剑的图', '枪的图'], [['1001']]]);
    assert.deepEqual(castOf(faces, setup, { ...team, grid: 'totals' }).weapons, ['弓的图']);
  });
});

/* ---------- 一整类 ---------- */

describe('一整类', () => {
  const LISTED = { weapons: ['1040600200', SWORD], summons: ['2040094000'], bosses: ['7300843'] };
  const groups = Object.fromEntries(GROUPS.map((group) => [group, wantsOfGroup(catalog, group, LISTED)]));

  it('每一样都说得出在服务器上的哪里', () => {
    for (const wants of Object.values(groups)) {
      assert.ok(wants.length > 0);
      for (const { type, names } of wants) if (type === 'picture') assert.match(pathOf(names[0]), /^[\w/]+\.(?:png|jpg)$/);
    }
  });

  it('角色 SSR 在前、新的在前，一个人的放在一起', () => {
    const ids = [...new Set(namesOf(groups.characters).flatMap((name) => /\/(30\d{8}|371\d{7})_/.exec(name)?.[1] ?? []))];
    const ranks = ids.map((id) => ['304', '371', '303', '302'].indexOf(id.slice(0, 3)));
    assert.deepEqual(ranks, ranks.toSorted((a, b) => a - b));
    assert.ok(Number(ids[0]) > Number(ids[1]));
    const own = groups.characters.flatMap(({ names: [name] }, i) => (name.includes('3040036000') ? [i] : []));
    assert.equal(own.at(-1) - own[0] + 1, own.length);
    assert.ok(namesOf(groups.characters).includes('npc_3040036000_01'));
  });

  it('主角和武器：格斗武器左右手各一张，没有合在一起的', () => {
    const names = new Set(namesOf(groups.weapons));
    assert.deepEqual([`atlas//${SWORD}`, `atlas//${SWORD}_1`, 'atlas//1040600200', 'atlas//1040600200_1', 'atlas//1040600200_2'].map((key) => names.has(key)), [true, false, false, true, true]);
    assert.ok(names.has('pld_sw_1_01') && names.has('leader/raid_normal/110401_sw_1_01'));
  });

  it('策略库里的 Boss 和其他敌人分开，不重复；进场的动画用不到', () => {
    assert.ok(namesOf(groups.bosses).every((name) => name.includes('7300843')));
    assert.ok(namesOf(groups.enemies).every((name) => !name.includes('7300843')));
    for (const wants of Object.values(groups)) assert.deepEqual(namesOf(wants).filter((name) => name.startsWith('raid_appear_')), []);
  });

  it('大小是照种类估计的：人物比图标大得多，没有东西是 0', () => {
    assert.equal(sizeOf([]), 0);
    assert.ok(sizeOf([{ type: 'motion', names: ['npc_3040036000_01'] }]) > 20 * sizeOf([{ type: 'picture', names: ['status/x64/1001'] }]));
    assert.ok(sizeOf([{ type: 'motion', names: ['pld_sw_1_01'] }]) > 0);
  });
});

/* ---------- 说给玩家听的话 ---------- */

describe('下载时说的话', () => {
  it('大小用合适的单位', () => {
    assert.deepEqual([0, 900, 5_000_000, 3.5 * 1024 ** 3].map(formatSize), ['0 KB', '1 KB', '5 MB', '3.5 GB']);
  });

  const about = { label: '角色', expected: 100 * 1024 ** 2 };
  const progress = { total: 1_000, done: 250, bytes: 25 * 1024 ** 2, isWaiting: false };
  it('下到哪里了；过几秒速度准了才说还要多久', () => {
    assert.equal(describeDownload({ ...progress, done: 0, bytes: 0 }, { ...about, elapsed: 100 }), '正在下载角色：0 / 1,000 样……');
    assert.equal(describeDownload(progress, { ...about, elapsed: 3_000 }), '正在下载角色：250 / 1,000 样，25 MB');
    const after = (elapsed) => describeDownload(progress, { ...about, elapsed }).split('，').at(-1);
    assert.deepEqual([6_000, 60_000, 20 * 60_000, 30 * 60_000].map(after), ['大约还要 不到一分钟', '大约还要 3 分钟', '大约还要 1 小时', '大约还要 1 小时 30 分']);
    assert.match(describeDownload({ ...progress, isWaiting: true }, { ...about, elapsed: 1 }), /^连不上服务器/);
  });

  const ended = (reason, more = {}) => describeEnd({ reason, detail: '', files: 0, bytes: 0, absent: 0, failed: 0, ...more });
  it('为什么停下来，存了多少', () => {
    assert.equal(ended('finished'), '都问过了，没有新的。');
    assert.equal(ended('finished', { files: 1_200, bytes: 5 * 1024 ** 2, absent: 3, failed: 2 }), '下载完了。新存了 1,200 个文件，5 MB。有 3 个服务器上没有，以后不会再问。有 2 个没下成，再点一次会补上。');
    assert.equal(ended('stopped', { files: 1, bytes: 1_024, absent: 3 }), '停下来了，再点一次会接着下。新存了 1 个文件，1 KB。');
    for (const reason of ['offline', 'broken', 'full', 'unsaved']) assert.match(ended(reason), /再点一次/);
  });

  it('服务器不让下的时候劝人停手，出错的时候可以再来', () => {
    assert.match(ended('refused', { detail: '403' }), /（403）.*不要再下了/);
    assert.match(ended('refused', { detail: '503' }), /（503）.*再点一次/);
    assert.match(describeEnd(null), /另一个练习场/);
  });
});
