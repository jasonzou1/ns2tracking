import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { coverIn, effectsIn, readOmenComment } from '../src/core/omen-comment.js';
import { currentHpToAll, fixedSingle, fixedToAll, maxHpToAll, random, single, toAll, wipe } from '../src/data/notation.js';

/** 游戏里固定的三行写法。 */
const comment = (effects) => `次の行動で天罰が発動する状態<br>効果：${effects}<br>解除条件：あと30回攻撃を命中させる`;
const read = (effects) => readOmenComment(comment(effects));
const FIRE = 1;

describe('读游戏写的预兆说明', () => {
  it('只留「効果」那一行', () => {
    assert.equal(effectsIn(comment('4キャラに火属性99,999ダメージ/虚脱効果')), '4キャラに火属性99,999ダメージ/虚脱効果');
    assert.equal(effectsIn('効果：全体に闇属性ダメージ'), '全体に闇属性ダメージ', '不能解除的没有最后一行');
    assert.equal(effectsIn('敵全体に無属性ダメージ'), '敵全体に無属性ダメージ', '不是这种写法就原样返回');
  });

  it('打谁、打几下、多少倍', () => {
    assert.deepEqual(read('ランダムに15回火属性ダメージ(合計8.2倍)/全体にショート効果/灼熱効果'), { hurt: [{ ...random(15, 8.2), element: FIRE }], isComplete: true });
    assert.deepEqual(read('4キャラに火属性99,999ダメージ(攻撃対象が少ないほどダメージ軽減)/奥義ゲージDOWN').hurt, [{ ...fixedSingle(99_999, 4), element: FIRE }]);
    assert.deepEqual(read('全体に無属性30,000ダメージ').hurt, [{ ...fixedToAll(30_000), element: 0 }]);
    assert.deepEqual(read('単体にダメージ(10倍)').hurt, [single(10)]);
    assert.deepEqual(read('全体に最大HPの50%ダメージ/全体に火属性ダメージ(5倍)').hurt, [maxHpToAll(50), { ...toAll(5), element: FIRE }]);
    assert.deepEqual(read('全体に現在HPの90%ダメージ').hurt, [currentHpToAll(90)]);
  });

  it('有一句没写数字就不算读全，要用别的资料', () => {
    assert.deepEqual(read('全体に火属性特大ダメージ'), { hurt: [], isComplete: false });
    assert.deepEqual(read('全体に火属性特大ダメージ/単体にダメージ(10倍)'), { hurt: [single(10)], isComplete: false });
    assert.deepEqual(read('全体の強化効果を全て無効化'), { hurt: [], isComplete: false }, '没有伤害的不下结论');
    assert.deepEqual(readOmenComment('敵全体に無属性ダメージ(5倍)'), { hurt: [], isComplete: false }, '不是固定写法');
  });

  it('「被ダメージUP」「ダメージカット」不是在说打人', () => {
    assert.deepEqual(read('全体に火属性ダメージ(3倍)/全体の被ダメージUP/自分にダメージカット効果').hurt, [{ ...toAll(3), element: FIRE }]);
  });

  it('全体即死是全灭；只有一个人即死、倒下的不能复活不是', () => {
    assert.deepEqual(read('全体を戦闘不能にする'), { hurt: [wipe], isComplete: true });
    assert.deepEqual(read('全体に火属性ダメージ(3倍)/単体に即死効果').hurt, [{ ...toAll(3), element: FIRE }]);
  });
});

describe('发动后敌人自己会得到的无敌、回避', () => {
  it('写明给自己的才算，有回合数就记下', () => {
    assert.deepEqual(coverIn(comment('敵全体に風属性ダメージ/自身に幻影効果(4ターン)')), { from: 'fired', name: '幻影', turns: 4 });
    assert.deepEqual(coverIn(comment('自身に無敵効果/攻撃UP')), { from: 'fired', name: '无敌', turns: null });
  });

  it('别的增益、没说给谁的不算', () => {
    for (const effects of ['自身に攻撃UP', '自身に弱体無効効果', 'ダメージ無効', '敵全体に風属性ダメージ']) assert.equal(coverIn(comment(effects)), null, effects);
    assert.equal(coverIn(''), null);
  });
});
