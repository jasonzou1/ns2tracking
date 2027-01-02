import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cutAgainst, protectionsOf, readProtection, resist } from '../src/core/protection.js';

const read = (name, detail = '', id = '') => {
  const found = readProtection({ id, name, detail });
  if (!found) return null;
  const { name: _, ...rest } = found;
  return rest;
};
const FIRE = 1;
const WATER = 2;

describe('认出能挡伤害的状态', () => {
  it('伤害无效：写了几次就是几次，「次に受ける」是一次，都没写就是这回合都有效', () => {
    assert.deepEqual(read('無敵'), { kind: 'nullify', uses: 1 });
    assert.deepEqual(read('', '次に受ける被ダメージを無効化する状態'), { kind: 'nullify', uses: 1 });
    assert.deepEqual(read('被ダメージ無効(3回)'), { kind: 'nullify', uses: 3 });
    assert.deepEqual(read('', '効果中の被ダメージと弱体効果を無効化する状態'), { kind: 'nullify' });
    assert.equal(read('弱体無効(1回)', '弱体効果を1回無効化する状態'), null, '挡的是弱体');
  });

  it('「無敵」有两种，名字和说明都一样：挡一次就没的，和整回合都有效的', () => {
    const detail = '次に受ける被ダメージを無効化する状態';
    assert.deepEqual([read('無敵', detail, '10281'), read('無敵', detail, '1028')], [{ kind: 'nullify', uses: 1 }, { kind: 'nullify' }]);
  });

  it('回避', () => {
    assert.deepEqual(read('完全回避', '効果中の被ダメージと弱体効果を無効化する状態'), { kind: 'dodge' });
    assert.deepEqual(read('完全回避', '効果中に回数分、被ダメージと弱体効果を無効化する状態'), { kind: 'dodge', uses: 1 });
    assert.deepEqual(read('完全回避(2回)'), { kind: 'dodge', uses: 2 });
    assert.deepEqual(read('', '敵の全ての攻撃を回避'), { kind: 'dodge' });
    assert.equal(read('回避率UP'), null, '只是有机会回避');
  });

  it('减伤：属性、百分比', () => {
    assert.deepEqual(read('火属性ダメージカット(70%)'), { kind: 'cut', element: FIRE, percent: 70 });
    assert.deepEqual(read('', '火属性の被ダメージを70%カットする状態'), { kind: 'cut', element: FIRE, percent: 70 });
    assert.deepEqual(read('全属性ダメージカット(50%)'), { kind: 'cut', element: null, percent: 50 });
    assert.deepEqual(read('', '受到的伤害减轻30%'), null, '没有按写法给的认不出来');
    assert.equal(read('被ダメージUP'), null);
    assert.equal(read('与ダメージ上昇'), null);
  });

  it('单次伤害上限、援护', () => {
    const guard = '水属性追撃効果/敵から受ける火属性ダメージの最大値を10,000に固定/防御力/3回攻撃の発生確率が上昇した状態(消去不可/3回被ダメージで解除)';
    assert.deepEqual(read('激流の護封', guard), { kind: 'cap', element: FIRE, amount: 10_000 });
    assert.deepEqual(read('かばう', '敵の攻撃を味方の代わりに受ける状態(全体攻撃含む)'), { kind: 'cover', coversAll: true });
    assert.deepEqual(read('かばう'), { kind: 'cover', coversAll: false });
  });
});

describe('一个人身上的', () => {
  const names = { 1: { name: '全属性ダメージカット(30%)' }, 2: { name: '火属性ダメージカット(50%)' }, 3: { name: '無敵' }, 4: { name: '攻撃UP' } };
  const of = (...statuses) => protectionsOf({ statuses }, names);

  it('同样的减伤有两份时各算各的，别的状态不重复算，和挡伤害无关的不算', () => {
    assert.deepEqual(of('1', '1', '3', '3', '4').map(({ kind }) => kind), ['cut', 'cut', 'nullify']);
  });

  it('对某个属性一共减伤多少', () => {
    const held = of('1', '1', '2');
    assert.deepEqual([cutAgainst(held, FIRE), cutAgainst(held, WATER), cutAgainst([], FIRE)], [110, 60, 0]);
  });
});

describe('对某种攻击有多大用处', () => {
  const cut = (percent, element = null) => ({ kind: 'cut', name: '', element, percent });

  it('不同来源的减伤相加，最多全挡掉；单属性的只管自己那个属性', () => {
    assert.equal(resist([cut(50), cut(20), cut(20, FIRE)], { element: FIRE }).rate.toFixed(2), '0.10');
    assert.equal(resist([cut(70, FIRE)], { element: WATER }).rate, 1, '属性不对');
    assert.equal(resist([cut(70), cut(70, FIRE)], { element: FIRE }).rate, 0);
    assert.equal(resist([cut(70), cut(20, FIRE)], { element: FIRE, ignoresCut: true }).rate, 0.8, '无视的是全属性减伤');
  });

  it('不能回避的攻击，回避没有用，无敌有用', () => {
    const dodge = { kind: 'dodge', name: '' };
    const nullify = { kind: 'nullify', name: '', uses: 1 };
    assert.equal(resist([dodge], { element: FIRE }).free, Infinity);
    assert.equal(resist([dodge, nullify], { element: FIRE, sureHit: true }).free, 1);
  });

  it('上限只管对应的属性', () => {
    const cap = { kind: 'cap', name: '', element: FIRE, amount: 10_000 };
    assert.deepEqual([FIRE, WATER].map((element) => resist([cap], { element }).cap), [10_000, Infinity]);
  });
});
