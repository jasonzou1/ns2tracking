import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { isMotionName } from '../src/core/cache/motion-key.js';
import { withGameIds } from '../src/core/library/game-ids.js';
import { openCatalog } from '../src/core/motion/catalog.js';
import { BOSS_IMAGES } from '../src/data/boss-images.js';
import { GAME_IDS } from '../src/data/game/ids.js';
import { LIBRARY } from '../src/data/library.js';
import { CHARACTERS } from '../src/data/wiki/characters.js';
import { SUMMONS } from '../src/data/wiki/summons.js';
import { WEAPONS } from '../src/data/wiki/weapons.js';

const catalog = openCatalog();
const { files } = catalog;

describe('服务器上有哪些战斗动画', () => {
  it('每个名字都是认得的动画，编号和种类对得上', () => {
    assert.deepEqual([...catalog.names].filter((name) => !isMotionName(name)), []);
    assert.ok(catalog.names.size > 24_000);
    assert.deepEqual(['npc', 'summon', 'enemy', 'sp'].map((kind) => catalog.idsOf(kind).every((id) => id.startsWith({ npc: '3', summon: '2', sp: '10' }[kind] ?? ''))), [true, true, true, true]);
    assert.ok(['npc', 'nsp', 'phit', 'sp', 'ab_all', 'ab', 'summon', 'enemy', 'ehit', 'esp', 'raid_appear'].every((kind) => catalog.idsOf(kind).length > 300));
    assert.deepEqual(catalog.idsOf('nothing'), []);
  });

  it('一个角色有哪几张立绘', () => {
    assert.deepEqual(catalog.artsOf('3040036000'), ['3040036000_01', '3040036000_02', '3040036000_03', '3040036000_04']);
    assert.deepEqual(catalog.artsOf('3040999999'), []);
  });

  it('大多数照编号找', () => {
    const clues = catalog.complete({ images: ['3040036000_04'] });
    assert.deepEqual([files.character(clues)[0], files.charge(clues)[0], files.hit(clues)[0]], ['npc_3040036000_04', 'nsp_3040036000_04_s2', 'phit_3040036000_04']);
    assert.deepEqual([files.skill(clues, 0)[0], files.skill(clues, 9)], ['ab_all_3040036000_01', []]);
  });

  it('和别人共用普攻特效、借别人的奥义、用另一套皮肤的动画', () => {
    const shared = catalog.complete({ images: ['3020000000_01'] });
    assert.equal(files.hit(shared)[0], 'phit_ax_0001');
    const borrower = catalog.complete({ images: ['3030065000_01'], looks: ['npc_3030065000_01_f1'] });
    assert.equal(files.charge(borrower)[0], 'nsp_3040051000_01_f1');
    const skin = catalog.complete({ images: ['3710170000_01'] });
    assert.deepEqual([files.character(skin)[0], skin.hits], ['npc_3710167000_01', ['phit_3040331000']]);
  });

  it('实战里见过的比表里写的优先', () => {
    const clues = catalog.complete({ images: ['3020000000_01'], looks: ['npc_3020000000_02'], hits: ['phit_sw_0001'] });
    assert.deepEqual([files.character(clues)[0], files.hit(clues)[0]], ['npc_3020000000_02', 'phit_sw_0001']);
  });
});

describe('主角用哪个动画', () => {
  const sword = '1040016700';
  it('没打过也能从立绘的编号看出是什么职业', () => {
    const clues = catalog.complete({ images: ['110401_sw_1_01'], weapon: sword });
    assert.equal(files.character(clues)[0], 'pld_sw_1_01');
    assert.match(files.charge(clues)[0], /^sp_(?:1040016700|sw_01210001)/);
  });

  it('换了一种武器：先试拿那种武器的，没有再用别的', () => {
    const { looks, hits } = catalog.complete({ images: ['110401_sw_1_01'], looks: ['pld_sw_1_01'], hits: ['phit_sw_0001'], weapon: '1040200000' });
    assert.deepEqual(looks.slice(0, 2), ['pld_sp_1_01', 'pld_sw_1_01']);
    assert.deepEqual(hits, ['phit_sp_0001', 'phit_sw_0001']);
  });

  it('武器没有自己的特效和奥义时，用这种武器共用的', () => {
    const clues = catalog.complete({ images: ['110401_sw_0_01'], weapon: '1010000200' });
    assert.deepEqual([files.hit(clues)[0], files.charge(clues)[0]], ['phit_sw_0001', 'sp_sw_01210001']);
  });

  it('不知道拿什么武器、不认得的职业，就用见过的', () => {
    const seen = { images: ['999999_sw_1_01'], looks: ['kks_sw_1_01'], hits: ['phit_sw_0001'] };
    assert.deepEqual(catalog.complete(seen).hits, ['phit_sw_0001']);
    assert.equal(catalog.complete(seen).looks[0], 'kks_sw_1_01');
    assert.deepEqual(catalog.complete({ images: ['999999_sw_1_01'] }), { images: ['999999_sw_1_01'] });
  });
});

describe('资料库里的东西在游戏里是几号', () => {
  const numbered = withGameIds({ characters: CHARACTERS, weapons: WEAPONS, summons: SUMMONS }, GAME_IDS);
  const SHAPES = { characters: /^30[1-9]\d{7}$/, weapons: /^10[1-4]\d{7}$/, summons: /^20[1-4]\d{7}$/ };

  for (const [kind, entries] of Object.entries(numbered)) {
    it(`${kind}：都有编号，没有重复的`, () => {
      const without = entries.filter(({ gameId }) => !gameId).map(({ id }) => id);
      assert.deepEqual(without, kind === 'summons' ? ['Macutanmacar'] : []);
      const ids = entries.flatMap(({ gameId, gameIds }) => gameIds ?? gameId ?? []);
      assert.ok(ids.every((id) => SHAPES[kind].test(id)));
      assert.equal(new Set(ids).size, ids.length);
      assert.deepEqual(Object.keys(GAME_IDS[kind]).filter((id) => !entries.some((entry) => entry.id === id)), []);
    });
  }

  it('资料里原来就写着编号的不改', () => {
    const [known] = CHARACTERS.filter(({ gameId }) => gameId);
    assert.equal(numbered.characters.find(({ id }) => id === known.id).gameId, known.gameId);
    assert.deepEqual(withGameIds({ weapons: [{ id: 'A' }, { id: 'B' }] }, { weapons: { A: '1 2' } }), { weapons: [{ id: 'A', gameId: '1', gameIds: ['1', '2'] }, { id: 'B' }] });
  });

  it('策略库里的 Boss 是几号敌人', () => {
    const enemies = new Set(catalog.idsOf('enemy'));
    assert.deepEqual(Object.values(BOSS_IMAGES).filter((id) => !enemies.has(id)), []);
    assert.deepEqual(LIBRARY.filter(({ id }) => !BOSS_IMAGES[id]).map(({ id }) => id), ['trial-artisan', 'fame-gunner', 'erosian']);
    assert.deepEqual(Object.keys(BOSS_IMAGES).filter((key) => !LIBRARY.some(({ id }) => id === key)), []);
  });

  it('写明了出处和许可', () => {
    assert.match(readFileSync(new URL('../src/data/game/LICENSE.md', import.meta.url), 'utf8'), /GBFAP[\s\S]*MIT License[\s\S]*Cygames/);
    for (const name of ['motions', 'ids']) assert.match(readFileSync(new URL(`../src/data/game/${name}.js`, import.meta.url), 'utf8').slice(0, 300), /GBFAP（MIT 许可，见 LICENSE\.md）/);
  });
});
