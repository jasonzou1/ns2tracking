import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rememberStatusNames, statusesOf } from '../src/core/status-names.js';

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
