import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLearned } from '../src/core/learner.js';
import { traitsOf } from '../src/core/traits.js';

const person = (statuses = [], extra = {}) => ({ pid: 'me', statuses, labels: {}, chargeGains: [], ...extra });
const traits = (member, { learned = {}, statusNames, state } = {}) => traitsOf(member, { state, learned: { ...createLearned(), ...learned }, statusNames });
const NORMAL = { canAct: true, canAttack: true, repeats: 0, chargeRate: 1 };
const book = (samples, mates = []) => ({ me: { samples }, mate: { samples: mates } });

describe('一个人现在出手有什么特别的', () => {
  it('平常：能动、能普攻', () => assert.deepEqual(traits(person(['1019'])), NORMAL));

  it('从状态的名字认出不能动、不能普攻、奥义再发动', () => {
    const with_ = (name, detail = '') => traits(person(['x']), { statusNames: { x: { name, detail } } });
    for (const name of ['麻痺', '石化', '気絶', '睡眠']) assert.equal(with_(name).canAct, false, name);
    assert.equal(with_('麻痺耐性UP').canAct, true);
    assert.equal(with_('加護', '麻痺にならない状態').canAct, true, '说明里只是顺带提到');
    assert.deepEqual([with_('通常攻撃不可').canAttack, with_('構え', '通常攻撃を行わないが与ダメージが上昇した状態').canAttack], [false, false]);
    assert.deepEqual([with_('奥義再発動(1回)').repeats, with_('構え', '奥義が追加で発動する状態(1回)').repeats], [1, 1]);
  });

  it('「奥義再発動」的编号没见过名字也认得；奥义槽涨得多快看最近的记录', () => {
    assert.deepEqual(traits(person(['6410'], { chargeGains: [1.5, 1.4, 1.5] })), { ...NORMAL, repeats: 1, chargeRate: 1.5 });
  });

  it('没写明的从记录里认：总是带着某个状态时才不普攻', () => {
    const learned = { idle: book([{ self: ['100', '200_1'] }, { self: ['200_2', '300'] }]), attacks: book([{ self: ['100'] }]) };
    assert.equal(traits(person(['200_5']), { learned }).canAttack, false, '层数不同没关系');
    assert.equal(traits(person(['100', '300']), { learned }).canAttack, true);
    const shared = { ...learned, attacks: book([{ self: ['100'] }], [{ self: ['200_1'] }]) };
    assert.equal(traits(person(['200_5']), { learned: shared }).canAttack, true, '队友带着它照样普攻');
  });

  it('奥义白送一次也从记录里认：只见过一次的，要当时的状态都还在', () => {
    const twice = { self: ['100', '200', '300'], repeated: true };
    const learned = { cas: book([{ self: ['100'] }, twice, { self: ['100', '200', '300'], isRepeat: true }]) };
    assert.equal(traits(person(['200', '300']), { learned }).repeats, Infinity);
    assert.equal(traits(person(['200']), { learned }).repeats, 0);
    const again = { cas: book([{ self: ['100'] }, twice, { self: ['200', '400'], repeated: true }]) };
    assert.equal(traits(person(['200']), { learned: again }).repeats, Infinity, '两次都有的就是它');
    const explained = { cas: book([{ self: ['6410', '200'], repeated: true }]) };
    assert.equal(traits(person(['200']), { learned: explained }).repeats, 0, '那次有「奥義再発動」，不用另找原因');
  });

  it('推算以后的局面时，不看现在身上的状态', () => {
    const member = person(['6410', 'x'], { chargeGains: [1.5] });
    assert.deepEqual(traits(member, { statusNames: { x: { name: '麻痺' } }, state: { isLater: true } }), { ...NORMAL, chargeRate: 1.5 });
  });
});
