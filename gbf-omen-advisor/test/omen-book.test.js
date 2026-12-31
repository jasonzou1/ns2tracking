import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { projectState, readySummons, reduceBattle } from '../src/core/battle-state.js';
import { hpPercentOf, knownOmens, recordOmens } from '../src/core/omen-book.js';
import { startResponse } from './fixtures.js';

const boss = { pos: 0, enemyId: '9999001', hp: 600, hpMax: 1000 };
const shown = { pos: 0, name: 'カタストロフィ', type: '1', isCtMax: true, texts: ['敵に30回ダメージを与える'], firstTexts: ['敵に30回ダメージを与える'] };
const step = (extra = {}, bosses = [boss]) => ({ state: { bosses }, appeared: [], outcome: null, ...extra });

describe('预兆图鉴', () => {
  it('记下条件、出现时的 HP，以及解除和没解掉的次数', () => {
    const book = {};
    recordOmens(book, step({ appeared: [shown] }), 1);
    recordOmens(book, step({ outcome: { cancelled: [shown], fired: [] } }), 2);
    recordOmens(book, step({ appeared: [shown] }, [{ ...boss, hp: 301 }]), 3);
    recordOmens(book, step({ outcome: { cancelled: [], fired: [shown] } }), 4);

    const [{ entry, omen }] = knownOmens(book, boss);
    assert.deepEqual(entry, {
      name: 'カタストロフィ',
      type: '1',
      isCtMax: true,
      texts: ['敵に30回ダメージを与える'],
      hpPercent: 31,
      cancelled: 1,
      fired: 1,
      at: 4,
    });
    assert.deepEqual([omen.pos, omen.sinceShown.hits], [0, []]);
  });

  it('同一个敌人的预兆分开记，最近见过的在前', () => {
    const book = {};
    recordOmens(book, step({ appeared: [shown] }), 1);
    recordOmens(book, step({ appeared: [{ ...shown, name: 'ブレス' }] }), 2);
    assert.deepEqual(knownOmens(book, boss).map(({ entry }) => entry.name), ['ブレス', 'カタストロフィ']);
    assert.deepEqual(knownOmens(book, { ...boss, enemyId: '1' }), []);
  });

  it('没有解除条件的预兆不记', () => {
    const book = {};
    recordOmens(book, step({ appeared: [{ ...shown, texts: [] }] }), 1);
    assert.deepEqual(book, {});
  });

  it('敌人太多时忘掉最久没见的', () => {
    const book = {};
    for (let id = 1; id <= 61; id += 1) recordOmens(book, step({ appeared: [shown] }, [{ ...boss, enemyId: String(id) }]), id);
    assert.equal(Object.keys(book).length, 60);
    assert.equal(book['1'], undefined);
  });

  it('敌人 id 来自服务器，奇怪的值也不会碰到原型', () => {
    const book = {};
    recordOmens(book, step({ appeared: [shown] }, [{ ...boss, enemyId: 'constructor' }]), 1);
    assert.equal(knownOmens(book, { ...boss, enemyId: 'constructor' }).length, 1);
    assert.equal({}.constructor, Object);
  });

  it('HP 百分比向上取整，没打死就不显示 0%', () => {
    assert.deepEqual([[1, 1000], [500, 1000], [1000, 1000], [0, 0]].map(([hp, hpMax]) => hpPercentOf({ hp, hpMax })), [1, 50, 100, 0]);
  });
});

describe('推算之后的局面', () => {
  const { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse({ summon_enable: 0 }) });

  it('CD 按回合减少，召唤次数恢复', () => {
    const cooling = { ...state, skills: state.skills.map((skill) => ({ ...skill, recast: 3 })) };
    const later = projectState(cooling, 2);
    assert.ok(later.skills.every(({ recast }) => recast === 1));
    assert.ok(projectState(cooling, 5).skills.every(({ recast }) => recast === 0));
    assert.deepEqual([readySummons(cooling).length, readySummons(later).map(({ key }) => key)], [0, ['1', 'supporter']]);
    assert.equal(cooling.skills[0].recast, 3, '不改动原来的状态');
  });

  it('用过的支援召唤之后也不会再有', () => {
    const used = { ...state, summons: state.summons.map((summon) => ({ ...summon, recast: summon.key === 'supporter' ? null : summon.recast })) };
    assert.ok(!readySummons(projectState(used, 9)).some(({ key }) => key === 'supporter'));
  });
});
