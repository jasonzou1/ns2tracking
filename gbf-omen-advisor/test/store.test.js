import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { derive, editsOf, openStore as open, putPotency, save } from '../src/panel/calculator/store.js';
import { readParty, rememberCharacters } from '../src/core/party.js';
import { makeClues } from './clues.js';
import { deckResponse } from './fixtures.js';
import { browse } from './page-fixtures.js';
import { choose, deck, enter } from './party-fixtures.js';

/** 假的 chrome.storage.local，和真的一样只存副本，写入之后通知监听的人。 */
function fakeStorage(stored) {
  const listeners = [];
  const local = {
    onChanged: { addListener: (listener) => listeners.push(listener) },
    get: async (defaults) => structuredClone({ ...defaults, ...stored }),
    set: async (values) => {
      const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue: structuredClone(newValue) }]));
      Object.assign(stored, structuredClone(values));
      for (const listener of listeners) listener(changes);
    },
  };
  globalThis.chrome = { storage: { local } };
  return local;
}

/** 资料库一直没读完。 */
const loading = () => new Promise(() => {});
const openStore = (onChange, openLibrary = loading) => open(onChange, openLibrary);

const PARTY = readParty(deckResponse(), 1);
const roster = {};
rememberCharacters(roster, PARTY.members, 1);

describe('计算器的数据', () => {
  it('什么都没有时用手动填写的空队伍，没有别的队伍可比', async () => {
    fakeStorage({});
    const { party, setups, canCompare, inferred } = derive(await openStore(() => {}));
    assert.deepEqual([party.id, setups.now.attack, canCompare, inferred('cas', 'x')], ['manual', null, false, null]);
  });

  it('0.3.0 填过的奥义倍率和上限搬到新的地方，再打开一次也不会丢', async () => {
    const stored = { calculator: { traits: { a: { da: 30, caMultiplier: 500, caCurve: 'caTranscended' }, b: { caCurve: 'ca' } } } };
    fakeStorage(stored);
    const expected = { cas: { a: { multiplier: 500, cap: 2_305_000 } }, skills: {} };
    const first = await openStore(() => {});
    assert.deepEqual(first.settings.potencies, expected);
    assert.deepEqual(first.settings.traits, { a: { da: 30 }, b: {} });
    await save(first);
    assert.deepEqual((await openStore(() => {})).settings.potencies, expected);
  });

  it('倍率和上限可以只填一个，都清空就恢复自动', () => {
    const book = {};
    putPotency(book, 'a', 'multiplier', 500);
    putPotency(book, 'a', 'cap', 2_020_000);
    assert.deepEqual(book, { a: { multiplier: 500, cap: 2_020_000 } });
    putPotency(book, 'a', 'multiplier', undefined);
    assert.deepEqual(book, { a: { cap: 2_020_000 } });
    putPotency(book, 'a', 'cap', undefined);
    assert.deepEqual(book, {});
  });

  it('战斗里有了新线索，反推的倍率马上用上；自己填的优先', async () => {
    const storage = fakeStorage({ parties: [PARTY], roster });
    const changes = [];
    const model = await openStore((changed) => changes.push(...changed));
    const partner = () => derive(model).setups.now.members[1].ca;
    assert.deepEqual([partner().basis, partner().potency.multiplier], ['typical', 450]);

    const clues = makeClues({ book: 'cas', multiplier: 800, cap: 1_685_000 }, [40_000, 60_000, 50_000]);
    await storage.set({ evidence: { cas: { '3040000001': { at: 1, clues } }, skills: {}, grids: {}, battle: null } });
    assert.deepEqual(changes, ['evidence']);
    assert.equal(partner().basis, 'inferred');
    assert.ok(Math.abs(partner().potency.multiplier - 800) <= 40);

    putPotency(model.settings.potencies.cas, '3040000001', 'multiplier', 750);
    assert.deepEqual([partner().basis, partner().potency.multiplier], ['typed', 750]);
  });

  it('资料库读好之后倍率换成资料里的，玩家选过的角色和奥义版本也传进去', async () => {
    fakeStorage({ parties: [PARTY], roster, calculator: { matches: { 3040000001: { entry: 'A' } } } });
    const asked = [];
    const source = (id, seen, chosen) => {
      asked.push([id, chosen]);
      return { id: 'A', name: 'A', choices: [], versions: [], traits: {}, ca: { multiplier: 500, cap: 1, hits: 1 }, skills: [] };
    };
    let ready;
    const changes = [];
    const model = await openStore((changed) => changes.push(...changed), () => new Promise((resolve) => (ready = resolve)));
    const basis = () => derive(model).setups.now.members[1].ca.basis;
    assert.equal(basis(), 'typical');
    ready({ source });
    await Promise.resolve();
    assert.deepEqual([basis(), changes], ['library', ['library']]);
    assert.deepEqual(asked[0], ['3040000001', { entry: 'A' }]);
  });

  it('选中的队伍和改动按队伍记，别的队伍用改动之前的样子来比', async () => {
    const other = readParty(deckResponse({ combination_id: 12, name: '水' }), 2);
    fakeStorage({ parties: [PARTY, other] });
    const model = await openStore(() => {});
    model.selected = other.id;
    editsOf(model, PARTY).next.weapons.cap = 20;
    editsOf(model, other).next.weapons.cap = 15;
    const { party, canCompare, listTeams } = derive(model);
    assert.deepEqual([party.id, canCompare], [other.id, true]);
    assert.deepEqual(listTeams().map(({ name, isCurrent, setup }) => [name, isCurrent, setup.weapons.cap]), [[PARTY.name, false, undefined], ['水', true, 15]]);
  });

  it('防御值和单次伤害封顶跟着 Boss 走，没查到的先按常见的，自己改过的优先', async () => {
    fakeStorage({ parties: [PARTY] });
    const model = await openStore(() => {});
    const values = (enemy) => {
      Object.assign(model.settings.enemy, { defense: undefined, ceiling: undefined }, enemy);
      const { conditions, ceiling } = derive(model);
      return [conditions.defense, conditions.ceiling, ceiling];
    };
    assert.deepEqual(values({ id: 'wilnas' }).slice(1), ['low', 'low']);
    assert.deepEqual(values({ id: 'belial' }).slice(1), ['high', undefined]);
    assert.deepEqual(values({ id: 'wilnas', defense: 15, ceiling: 'none' }), [15, 'none', 'low']);
  });

  it('默认跟着现在用的队伍走；选了别的就看别的，不会存下来', async () => {
    const second = deck({ combination_id: 12, priority: '13', name: '二队' });
    const { parties, current } = browse([deck(), second, choose(12)]);
    const storage = fakeStorage({ parties, current, calculator: { selected: parties[0].id } });
    const changes = [];
    const model = await openStore((changed) => changes.push(...changed));
    assert.deepEqual([derive(model).party.name, derive(model).inUse.from, model.settings.selected], ['火マグナ', 'choice', undefined]);

    model.selected = parties[0].id;
    assert.equal(derive(model).party.name, '二队');
    await save(model);
    assert.equal(derive(await openStore(() => {})).party.name, '火マグナ');

    model.selected = '';
    await storage.set({ current: browse([second, deck(), choose(13)]).current });
    assert.deepEqual([derive(model).party.name, changes.includes('current')], ['二队', true]);
  });

  it('武器盘没读到的队伍也在里面，按实战估计，不和别的队伍比', async () => {
    const { parties, current } = browse([deck({ combination_id: 12, priority: '13', name: '二队' }), enter({ weapon: '1040000077' })]);
    const normals = [{ owner: 'leader', enemyId: '1', boss: [], self: [], values: [500_000, 510_000, 505_000] }];
    fakeStorage({ parties, current, evidence: { cas: {}, skills: {}, grids: {}, battle: { id: '1', party: current.lineup.id, normals, uses: [] } } });
    const model = await openStore(() => {});
    const { party, setups, canCompare, listTeams } = derive(model);
    assert.deepEqual([party.isPartial, setups.guessed.count, canCompare], [true, 1, false]);
    assert.ok(setups.now.attack > 0);
    model.selected = parties[0].id;
    assert.deepEqual(derive(model).listTeams().map(({ name }) => name), ['二队']);
    assert.deepEqual(listTeams().map(({ name }) => name), ['当前编队', '二队']);
  });
});
