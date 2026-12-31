import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createContribution } from '../src/core/contribution.js';
import { evaluateOmen } from '../src/core/progress.js';

const hits = (count, value = 100_000) => createContribution({ hits: Array.from({ length: count }, () => ({ source: 'skill', value })) });

/** 评估一条要求，返回它的剩余量和总量。 */
function progress(text, { first = text, since = createContribution(), turn = since } = {}) {
  const omen = { type: '1', name: 'テスト', texts: [text], firstTexts: [first], sinceShown: since, thisTurn: turn };
  const { goals } = evaluateOmen(omen, { rules: {}, anyModes: {} });
  return goals[0].alternatives.map(({ remaining, total }) => [remaining, total])[0];
}

describe('预兆进度', () => {
  it('文本一直写着总数时，减去自己统计到的', () => {
    assert.deepEqual(progress('敵に30回ダメージを与える', { since: hits(12) }), [18, 30]);
    assert.deepEqual(progress('敵に30回ダメージを与える', { since: hits(40) }), [0, 30], '不会变成负数');
  });

  it('文本里的数字自己在减少时，以文本为准，不重复扣', () => {
    const shrinking = { first: '敵に30回ダメージを与える', since: hits(12) };
    assert.deepEqual(progress('敵に18回ダメージを与える', shrinking), [18, 30]);
    assert.deepEqual(progress('あと18回ダメージを与える', { since: hits(12) }), [18, 18]);
  });

  it('「已完成/总数」和「剩余/总数」两种写法都能分清', () => {
    assert.deepEqual(progress('ダメージ 12/40回'), [28, 40]);
    assert.deepEqual(progress('ダメージ 40/40回'), [40, 40], '一出现就是满的，写的是剩余');
    assert.deepEqual(progress('ダメージ 25/40回', { first: 'ダメージ 40/40回' }), [25, 40]);
    assert.deepEqual(progress('ダメージ 40/40回', { first: 'ダメージ 12/40回' }), [0, 40]);
  });

  it('限定单回合的条件只看本回合', () => {
    const options = { since: hits(25), turn: hits(5) };
    assert.deepEqual(progress('1ターン中に30回ダメージを与える', options), [25, 30]);
    assert.deepEqual(progress('30回ダメージを与える', options), [5, 30]);
  });

  it('多条要求默认全部满足，玩家可以改成任意一条', () => {
    const texts = ['敵に10回ダメージを与える', '弱体効果を5回与える'];
    const omen = { type: '2', name: 'テスト', texts, firstTexts: texts, sinceShown: hits(10), thisTurn: hits(10) };
    const all = evaluateOmen(omen, { rules: {}, anyModes: {} });
    assert.deepEqual([all.mode, all.met, all.goals.map(({ met }) => met)], ['all', false, [true, false]]);
    const any = evaluateOmen(omen, { rules: {}, anyModes: { [all.key]: true } });
    assert.deepEqual([any.mode, any.met], ['any', true]);
  });

  it('没有解除条件的预兆不会被当成已经满足', () => {
    const omen = { type: '3', name: 'テスト', texts: [], firstTexts: [], sinceShown: hits(99), thisTurn: hits(99) };
    assert.equal(evaluateOmen(omen, { rules: {}, anyModes: {} }).met, false);
  });
});
