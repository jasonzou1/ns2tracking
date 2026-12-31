import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createContribution } from '../src/core/contribution.js';
import { conditionsOf, findBoss, findOmen, priorityKey } from '../src/core/guide.js';
import { evaluateOmen, expectOmen } from '../src/core/progress.js';

const bossOf = (names, hpMax, omenNames) => findBoss({ names: [names].flat(), hpMax }, omenNames);
const idOf = (found) => found && [found.guide.id, found.sameDifficulty];
/** 把条件文字变成策略库里的写法。 */
const requirement = (...texts) => {
  const nothing = { sinceShown: createContribution(), thisTurn: createContribution() };
  return conditionsOf(evaluateOmen({ pos: 0, type: '1', name: '', texts, firstTexts: texts, ...nothing }, { rules: {}, anyModes: {} }));
};
const omenOf = (found, name, texts = [], extra = {}) =>
  findOmen(found, { name, isCtMax: false, hpPercent: 100, conditions: requirement(...texts), ...extra });

describe('认出敌人', () => {
  it('日文名、英文名都认，前后带有难度或等级也没关系', () => {
    const hexa = ['hexachromatic', true];
    assert.deepEqual(idOf(bossOf('天元たる六色の理', 6e9)), hexa);
    assert.deepEqual(idOf(bossOf('Lv275 Hexachromatic Hierarch', 6e9)), hexa);
    assert.deepEqual(idOf(bossOf(['知らない名前', 'Hexachromatic Hierarch'], 6e9)), hexa);
  });

  it('同名的几个难度按总 HP 区分，差太多时标为不同难度', () => {
    const hard = bossOf('ルシファー', 8e9);
    assert.deepEqual([hard.guide.id, hard.sameDifficulty], ['dark-rapture-zero', true]);
    assert.equal(bossOf('ルシファー', 5e10).sameDifficulty, false);
    assert.equal(bossOf('ルシファー', 0).sameDifficulty, true, '不知道 HP 时当作一致');
  });

  it('短名字只认完全一致，不认识的敌人返回空', () => {
    assert.ok(bossOf('ラー', 0));
    assert.equal(bossOf('ラーメン大王', 1e9), null);
    assert.equal(bossOf('名もなき巨獣', 1e9), null);
  });

  it('名字对不上时靠出现过的预兆来认，HP 也要对得上', () => {
    const omens = ['メートス・ルジェット'];
    assert.deepEqual(idOf(bossOf('謎の龍', 6e9, omens)), ['hexachromatic', true]);
    assert.equal(bossOf('謎の龍', 1e8, omens), null);
  });
});

describe('认出预兆', () => {
  const hexa = bossOf('天元たる六色の理', 6e9);

  it('同名的按条件和 HP 挑最像的一条', () => {
    const at = (count, hpPercent) => omenOf(hexa, '朱の灼爪・翠の瓢嘴', [`200万以上のダメージを${count}回与える`], { hpPercent }).guide;
    assert.deepEqual([at(9, 90), at(12, 70), at(15, 50)].map(({ when }) => when[0].percents), [[90], [70], [50]]);
    assert.equal(omenOf(hexa, '朱の灼爪・翠の瓢嘴').isUnique, false);
    assert.equal(omenOf(hexa, 'メートス・ルジェット').isUnique, true);
  });

  it('名字和条件都一样时按出现的回合区分', () => {
    const beelzebub = bossOf('ベルゼバブ', 0);
    const levelAt = (turn) => omenOf(beelzebub, 'ケイオスキャリバー', ['敵に30回ダメージを与える'], { isCtMax: true, turn }).guide.level;
    assert.deepEqual([levelAt(2), levelAt(5)], ['must', 'should']);
  });

  it('难度不同时，条件也一样才照搬取舍；否则只借用译名', () => {
    const other = { ...hexa, sameDifficulty: false };
    const same = omenOf(other, 'メートス・ルジェット', ['1500万ダメージを与える'], { isCtMax: true });
    assert.deepEqual([same.guide.zh, same.isTrusted], ['畏惧咆哮', true]);
    const changed = omenOf(other, 'メートス・ルジェット', ['弱体効果を10回与える'], { isCtMax: true });
    assert.deepEqual([changed.guide.zh, changed.isTrusted], ['畏惧咆哮', false]);
  });

  it('名字没见过时，条件一模一样而且只有一条才算', () => {
    const unique = omenOf(hexa, '新しい名前', ['敵に40回ダメージを与える'], { isCtMax: true, hpPercent: 30 });
    assert.equal(unique.guide.zh, '灾厄之光');
    assert.equal(omenOf(hexa, '新しい名前', ['200万以上のダメージを9回与える'], { hpPercent: 90 }), null, '三条龙都是这个条件');
    assert.equal(omenOf(hexa, '新しい名前'), null);
    assert.equal(omenOf(null, 'メートス・ルジェット'), null);
  });
});

describe('玩家的取舍设置', () => {
  it('一套里只有次数不同的共用一个设置', () => {
    const { guide } = bossOf('天元たる六色の理', 6e9);
    const keys = guide.omens.filter(({ names }) => names.includes('朱の灼爪・翠の瓢嘴')).map((omen) => priorityKey(omen, {}));
    assert.deepEqual([keys.length, new Set(keys).size], [3, 1]);
  });

  it('同名但要求的种类不同时分开', () => {
    const key = (...texts) => priorityKey(null, { name: 'カタストロフィ', conditions: requirement(...texts) });
    assert.equal(key('敵に30回ダメージを与える'), key('敵に50回ダメージを与える'));
    assert.notEqual(key('敵に30回ダメージを与える'), key('敵に合計3000万ダメージを与える'));
    assert.equal(key('敵に30回ダメージを与える', '奥義を4回発動'), key('奥義を4回発動', '敵に30回ダメージを与える'));
  });

  it('预期的条件和实际出现的条件算出来的键一致', () => {
    const expected = conditionsOf(expectOmen([{ kind: 'hits', source: 'any', need: 30 }]));
    assert.deepEqual(expected, requirement('敵に30回ダメージを与える'));
  });
});
