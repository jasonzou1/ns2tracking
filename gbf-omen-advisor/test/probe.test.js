import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyProbe, noteMessage, noteStranger } from '../src/core/live/probe.js';
import { NOON } from './page-fixtures.js';

const shapesOf = (body, kind) => noteMessage(emptyProbe(), 'raid', body, NOON).probe.kinds[kind].shapes;

test('名字、账号、聊天内容只写类型；编号、代号、开关照写', () => {
  const body = { abilityUse: { user_id: '20000001', userId: 20000001, nickname: '甲', player_num: 3, ability_id: '1234', ability_name: 'レイジ', kind: 'ab_start', status: '1032_43', damage: 123_456_789, count: 12, is_auto: false, comment: 'hello', who: '甲乙丙', title: '', missing: null } };
  assert.deepEqual(shapesOf(body, 'abilityUse'), [
    { user_id: 'string', userId: 'number', nickname: 'string', player_num: 'number', ability_id: '1234', ability_name: 'レイジ', kind: 'ab_start', status: '1032_43', damage: 'number', count: 12, is_auto: false, comment: 'string', who: 'string', title: '', missing: null },
  ]);
});

test('账号当键的不写出来；列表只看前两项；太深的不看', () => {
  const deep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };
  assert.deepEqual(shapesOf({ x: { 20000001: { point: 5 }, 20000002: { point: 6 }, list: [1, 2, 3] } }, 'x'), [{ list: [1, 2], '#': { point: 5 } }]);
  assert.deepEqual(shapesOf({ x: deep }, 'x'), [{ a: { b: { c: { d: { e: { f: '…' } } } } } }]);
  assert.deepEqual(Object.keys(noteMessage(emptyProbe(), 'raid', { 20000001: 1 }, NOON).probe.kinds), ['#']);
});

test('一样的只数次数；字段不一样的才算新样子，最多留几种', () => {
  let probe = emptyProbe();
  const say = (body) => {
    const noted = noteMessage(probe, 'raid', body, NOON);
    probe = noted.probe;
    return noted.isNews;
  };
  assert.deepEqual([say({ a: { x: 1 } }), say({ a: { x: 2 } }), say({ a: { y: 2 } })], [true, false, true]);
  assert.deepEqual([probe.kinds.a.count, probe.kinds.a.shapes, probe.names], [3, [{ x: 1 }, { y: 2 }], { raid: 3 }]);
  for (let i = 0; i < 10; i++) say({ a: { [`z${i}`]: 1 } });
  assert.equal(probe.kinds.a.shapes.length, 4);
  for (let i = 0; i < 100; i++) say({ [`k${i}`]: 1 });
  assert.ok(Object.keys(probe.kinds).length <= 40);
});

test('消息不是对象也记得下来', () => {
  assert.deepEqual(shapesOf([{ a: 1 }], '(list)'), [[{ a: 1 }]]);
  assert.deepEqual(shapesOf('秘密的话', '(string)'), ['string']);
  assert.deepEqual(shapesOf(null, '(object)'), [null]);
});

test('太大的只留字段名', () => {
  const big = { x: Object.fromEntries(Array.from({ length: 39 }, (_, i) => [`field_${i}`, Object.fromEntries(Array.from({ length: 39 }, (__, j) => [`inner_${j}`, 'some_code_word']))])) };
  const [shape] = shapesOf(big, 'x');
  assert.equal(shape.field_0.inner_0, '');
});

test('没见过的接口按地址最后两段记，编号不写', () => {
  const { probe, isNews } = noteStranger(emptyProbe(), { path: '/rest/raid/others_effect.json/98765', request: null, response: { ok: true } }, NOON);
  assert.ok(isNews);
  assert.deepEqual(probe.strangers, { 'raid/others_effect.json': { count: 1, at: NOON, shapes: [{ request: null, response: { ok: true } }] } });
});
