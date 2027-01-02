import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { familyOf, levelOf, rememberStatusNames, statusesOf } from '../src/core/status-names.js';

const message = (side, ...items) => ({ cmd: 'message', data: { [side]: [items.map(([status, text]) => ({ status, text, type: 1 }))] } });
const skillWith = (...details) => ({ 1: { list: { 1: [{ 'ability-name': 'x', ability_detail: { buff: details, debuff: [] } }] } } });
const learn = (...responses) => responses.reduce((names, response) => (rememberStatusNames(names, response), names), {});

describe('状态字典', () => {
  it('名字从提示里学，说明从技能详情里学，两边合在一起', () => {
    const names = learn(
      { ability: skillWith({ status: '9001', detail: '次に受ける被ダメージを無効化する状態' }) },
      { scenario: [message('player', ['9001', '無敵'], ['', '看不出是什么']), message('boss', ['9002', '防御DOWN'])] },
    );
    assert.deepEqual(names, { 9001: { detail: '次に受ける被ダメージを無効化する状態', name: '無敵' }, 9002: { name: '防御DOWN' } });
  });

  it('「奥義ゲージ＋16%」说的是这回合涨了多少，不是状态的名字', () => {
    assert.deepEqual(learn({ scenario: [message('player', ['1061', '奥義ゲージ＋16%'], ['1061', 'FCゲージ＋100%'], ['1044', 'TA UP'])] }), { 1044: { name: 'TA UP' } });
  });

  it('行动之后返回的技能也看；同一个编号有几种说明时都留着', () => {
    const many = skillWith({ status: '9003', detail: 'A' }, { status: '9003', detail: 'B' }, { status: '9003', detail: 'A' });
    assert.deepEqual(learn({ status: { ability: many } }), { 9003: { detail: 'A\nB' } });
  });

  it('同样的状态合并计数，带层数的编号没见过时用不带层数的', () => {
    const names = { 9001: { name: '無敵' }, '9001_2': { name: '無敵(2回)' }, 9005: { detail: '说明' } };
    assert.deepEqual(statusesOf({ statuses: ['9001', '9001_7', '9001_2', '9005', '9005', '404'] }, names), [
      { id: '9001', name: '無敵', detail: '', count: 1 },
      { id: '9001_7', name: '無敵', detail: '', count: 1 },
      { id: '9001_2', name: '無敵(2回)', detail: '', count: 1 },
      { id: '9005', name: '', detail: '说明', count: 2 },
      { id: '404', name: '', detail: '', count: 1 },
    ]);
  });

  it('这场战斗里上状态时的叫法优先', () => {
    const unit = { statuses: ['9001'], labels: { 9001: '本场的叫法' } };
    assert.equal(statusesOf(unit, { 9001: { name: '別の名前' } })[0].name, '本场的叫法');
  });

  it('记太多时丢掉最久没见过的', () => {
    const names = {};
    rememberStatusNames(names, { scenario: [message('player', ['old', 'x'], ['kept', 'y'])] });
    const many = Array.from({ length: 1499 }, (_, i) => [`n${i}`, 'z']);
    rememberStatusNames(names, { scenario: [message('player', ['kept', 'y'], ...many)] });
    assert.deepEqual([Object.keys(names).length, 'old' in names, 'kept' in names], [1500, false, true]);
  });

  it('没有回放、没有技能的数据不会出错', () => {
    for (const response of [null, {}, { scenario: null, ability: [] }, { scenario: [{ cmd: 'message' }, {}] }]) assert.deepEqual(learn(response), {});
  });
});

describe('编号里写着的', () => {
  const nameOf = (id, names = {}, unit = {}) => statusesOf({ statuses: [id], ...unit }, names)[0].name;

  it('下划线后面是一位数才是层数，再大就是另一种状态', () => {
    const names = { 1032: { name: '暗闇' }, '7968_3': { name: '犬焔Lv3' } };
    assert.deepEqual(['1032_5', '1032_43', '7968_1', '7968_10'].map((id) => nameOf(id, names)), ['暗闇', '', '犬焔Lv3', '犬焔Lv3']);
  });

  it('同一族里叫法不一样的，不敢用', () => {
    assert.equal(nameOf('1003_3', { '1003_1': { name: '弱体無効' }, '1003_2': { name: '弱体耐性UP' } }), '');
  });

  it('敌人身上的知道去掉回合数是什么，就用同一族的名字', () => {
    const names = { '1032_45': { name: '命中率DOWN' }, 1032: { name: '暗闇' } };
    assert.equal(nameOf('1032_43', names, { marks: { '1032_43': { family: '1032_4' } } }), '命中率DOWN');
    assert.equal(nameOf('1032_43', {}, { marks: { '1032_43': { family: '1032_4' } }, labels: { '1032_45': '本场的叫法' } }), '本场的叫法');
  });

  it('属性减伤：哪个属性、减多少', () => {
    assert.deepEqual(['1019_1_70', '1019_6_100', '1019_0_1000'].map((id) => nameOf(id)), ['火属性ダメージカット(70%)', '闇属性ダメージカット(100%)', '無敵']);
  });

  it('无敌、回避第一次遇到就认得；学到的名字优先', () => {
    assert.deepEqual(['1028', '10281', '1019', '1405_21', '6117'].map((id) => nameOf(id)), ['無敵', '無敵', '完全回避', '完全回避', '回避率UP']);
    assert.deepEqual(statusesOf({ statuses: ['1028'] }, { 1028: { detail: '说明' } }), [{ id: '1028', name: '無敵', detail: '说明', count: 1 }]);
    assert.equal(nameOf('1028', { 1028: { name: 'Unchallenged' } }), 'Unchallenged');
  });

  it('几层、去掉层数是什么', () => {
    const levels = [['7968_3', 1], ['69616', 1], ['3332', 2], ['65281', 1]].map(([id, count]) => levelOf({ id, count }));
    assert.deepEqual(levels, [3, 6, 2, 1]);
    assert.deepEqual(['7968_3', '69616', '3332'].map(familyOf), ['7968', '6961', '3332']);
  });
});
