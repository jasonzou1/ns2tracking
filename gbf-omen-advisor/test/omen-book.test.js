import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hpPercentOf, knownOmens, recordOmens } from '../src/core/omen-book.js';

const boss = { pos: 0, enemyId: '9999001', hp: 600, hpMax: 1000 };
const texts = ['敵に30回ダメージを与える'];
const comment = '敵全体に無属性ダメージ';
const shown = { pos: 0, name: 'カタストロフィ', type: '1', isCtMax: true, comment, texts, firstTexts: texts };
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
      comment,
      texts,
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

  it('没有解除条件的也记，没有名字的不记', () => {
    const book = {};
    recordOmens(book, step({ appeared: [{ ...shown, texts: [] }, { ...shown, name: '' }] }), 1);
    assert.deepEqual(knownOmens(book, boss).map(({ omen }) => omen.texts), [[]]);
  });

  it('记住最近三次没解掉时受到的伤害', () => {
    const book = {};
    for (const average of [1, 2, 3, 4]) {
      recordOmens(book, step({ outcome: { cancelled: [], fired: [{ ...shown, taken: { average, max: average } }] } }), average);
    }
    recordOmens(book, step({ outcome: { cancelled: [], fired: [shown] } }), 5);
    assert.deepEqual(knownOmens(book, boss)[0].entry.taken.map(({ average }) => average), [2, 3, 4]);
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

  it('要小数时也向上取整，正好的不会多出来', () => {
    const percentOf = (hp) => hpPercentOf({ hp, hpMax: 1000 * 1000 }, 1);
    assert.deepEqual([500_000, 500_001, 161_000, 1, 0].map(percentOf), [50, 50.1, 16.1, 0.1, 0]);
  });
});
