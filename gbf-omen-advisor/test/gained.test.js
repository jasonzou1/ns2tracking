import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { givenBy, receive, settleSources, turnsLeft } from '../src/core/gained.js';

const message = (...given) => ({ cmd: 'message', data: { player: Object.fromEntries(given.map(([pos, ...ids]) => [pos, ids.map((status) => ({ pos, status, text: `状態${status}`, type: 1 }))])) } });
const pressed = { cmd: 'ability' };

/** 前排两人，第二人在队伍里是第三个。 */
const battle = (turn = 1) => ({ turn, formation: [0, 2], members: [0, 1, 2].map(() => ({ statuses: [], sources: {} })) });
const skill = (id, gives = [], turns = null) => ({ id, gives, turns });
const give = (id, turns, effects = 1) => ({ id, turns, details: Array.from({ length: effects }, () => '…') });

describe('这次行动给了谁什么', () => {
  it('只算技能本身给的，后面的被动、别人的反应不算', () => {
    const scenario = [pressed, message([0, '1'], [1, '1', '2']), pressed, message([0, '9'])];
    assert.deepEqual(givenBy(scenario), [[0, ['1']], [1, ['1', '2']]]);
  });

  it('「奥義ゲージ＋20%」不是状态', () => {
    assert.deepEqual(givenBy([{ cmd: 'message', data: { player: { 0: [{ status: '1061', text: '奥義ゲージ＋20%', type: 1 }] } } }]), [[0, []]]);
  });
});

describe('记下是谁给的、还剩几回合', () => {
  it('持续几回合看技能详情；主角自己选的技能没有详情，用整个技能写的', () => {
    const state = battle(3);
    receive(state, skill('a', [give('1', 4), give('2', null)], 4), [[0, ['1', '2']], [1, ['1']]]);
    receive(state, skill('leader', [], 5), [[0, ['3']]]);
    const turnsOf = (index) => Object.entries(state.members[index].sources).map(([id, [{ by, turns }]]) => [id, by, turns]);
    assert.deepEqual([turnsOf(0), turnsOf(2)], [[['1', 'a', 4], ['2', 'a', null], ['3', 'leader', 5]], [['1', 'a', 4]]]);
  });

  it('同一个技能再用是重新计时，并且多数一次；别的技能给的另算一份', () => {
    const state = battle(1);
    receive(state, skill('a', [give('1', 3)]), [[0, ['1']]]);
    state.turn = 2;
    receive(state, skill('a', [give('1', 3)]), [[0, ['1']]]);
    receive(state, skill('b', [give('1', 5)]), [[0, ['1']]]);
    assert.deepEqual(state.members[0].sources['1'].map(({ by, at, times }) => [by, at, times]), [['a', 2, 2], ['b', 2, 1]]);
  });

  it('不是技能、召唤给的不记', () => {
    const state = battle();
    receive(state, null, [[0, ['1']]]);
    assert.deepEqual(state.members[0].sources, {});
  });

  it('剩几回合：用的那回合也算；用掉为止的、早该没了却还在的不知道', () => {
    assert.deepEqual([3, 4, 5, 6].map((turn) => turnsLeft({ at: 3, turns: 3 }, turn)), [3, 2, 1, null]);
    assert.equal(turnsLeft({ at: 3, turns: null }, 3), null);
  });
});

describe('状态没了，来源也去掉', () => {
  const sources = (...list) => list.map(([by, at, turns, count = 1]) => ({ by, at, turns, count, times: 1 }));
  const settle = (statuses, held, turn = 2) => {
    const state = battle(turn);
    Object.assign(state.members[0], { statuses, sources: held });
    settleSources(state);
    return Object.fromEntries(Object.entries(state.members[0].sources).map(([id, list]) => [id, list.map(({ by }) => by)]));
  };

  it('一份都不剩的整个去掉；只少一份时，先去掉用掉为止的、剩得最少的', () => {
    const held = { 1: sources(['a', 1, 3]), 2: sources(['a', 1, 5], ['b', 1, null], ['c', 1, 2]) };
    assert.deepEqual(settle(['2', '2', '2'], held), { 2: ['a', 'c', 'b'] });
    assert.deepEqual(settle(['2', '2'], held), { 2: ['a', 'c'] });
    assert.deepEqual(settle(['2'], held), { 2: ['a'] });
  });

  it('一个状态有好几种作用时，同样的编号会有好几个，那是一份', () => {
    assert.deepEqual(settle(['6', '6', '6'], { 6: sources(['a', 1, 5, 3]) }), { 6: ['a'] });
    assert.deepEqual(settle(['6', '6', '6'], { 6: sources(['a', 1, 5, 3], ['b', 1, 2, 3]) }), { 6: ['a'] });
  });
});
