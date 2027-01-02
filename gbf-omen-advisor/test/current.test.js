/** 现在用的是哪支队伍：编队页、进副本时选的、战斗里上场的。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readLineup } from '../src/core/battle-party.js';
import { reduceBattle } from '../src/core/battle-state.js';
import { createEvidence, observe } from '../src/core/damage/observe.js';
import { currentParty, listParties } from '../src/core/pages/current.js';
import { findParty } from '../src/core/party.js';
import { createRecorder } from './battle-fixtures.js';
import { abilityResponse, attack, chargeAttack } from './fixtures.js';
import { browse, NOON, raidResult } from './page-fixtures.js';
import { choose, deck, enter, fighter, PARTNERS, stone, STONES } from './party-fixtures.js';

const now = (...events) => currentParty(browse(events));

describe('从战斗数据里拼出队伍', () => {
  const party = readLineup(enter().response, 5, '12');

  it('全部队员、主手武器、召唤石和主角的技能', () => {
    assert.deepEqual([party.place, party.at, party.isPartial, party.effects], ['12', 5, true, []]);
    assert.deepEqual(party.members.map(({ id, name }) => [id, name]), [['leader', '主角'], ['3040000001', '剣士'], ['3040000002', '魔法使い'], ['3040000003', '射手']]);
    assert.deepEqual(party.bench, [{ id: '3040000004', name: '控え', own: '', image: '3040000004_02_1', element: '水', awakening: '', hasRing: false }]);
    const { weapons, summons, subSummons, leader } = party.gear;
    assert.deepEqual([weapons.length, weapons[0].id, weapons[0].element, weapons[1]], [13, '1040000001', '水', null]);
    assert.deepEqual(summons.map((item) => item && [item.id, item.isQuick]), [['2040000001', false], ['2040000002', true], ['2040000003', false], null, null]);
    assert.deepEqual([subSummons, party.support], [[null, null], { id: '2040000009', image: '2040000009_03', name: '石2040000009' }]);
    assert.deepEqual([leader.image, leader.skills.map(({ name }) => name)], ['310601_sw_1_01', ['五連斬', '乱れ雪', '集中']]);
  });

  it('中途有人倒下换了位置，还是照编队的顺序', () => {
    const later = readLineup(enter({ formation: ['4', '1', '2', '3'], back_formation: ['0', '5'] }).response, 6);
    assert.deepEqual([later.id, later.members, later.bench], [party.id, party.members, party.bench]);
  });

  it('不是战斗数据时没有', () => assert.deepEqual([readLineup(null, 1), readLineup({ boss: {} }, 1), readLineup({ player: { param: [] } }, 1)], [null, null, null]));
});

describe('现在用的是哪支队伍', () => {
  it('没读到过就不知道；看了编队页就是那支', () => {
    assert.equal(now(), null);
    const { party, from, at } = now(deck({ combination_id: 12, priority: '13', name: '二队' }), deck());
    assert.deepEqual([party.name, from, at], ['火マグナ', 'page', NOON + 1000]);
  });

  it('进副本时选了别的队伍，就换成它；没看过那支的编队页时不知道', () => {
    const second = deck({ combination_id: 12, priority: '13', name: '二队' });
    assert.deepEqual([now(second, deck(), choose(13)).party.name, now(second, deck(), choose(13)).from], ['二队', 'choice']);
    assert.equal(now(second, deck(), { endpoint: 'raidJoin', request: { user_deck_priority: '13' } }).party.name, '二队');
    const used = (group, order) => ({ endpoint: 'supporter', path: '/quest/content/supporter/1/1', response: { option: { auto_select: { decks_info: { last_used_group_priority: group, last_used_deck_priority: order } } } } });
    assert.equal(now(second, deck(), used(1, 3)).party.name, '二队');
    assert.equal(now(deck(), choose(21)), null);
    assert.equal(now(deck(), used()).party.name, '火マグナ');
  });

  it('没看过编队页，也能从战斗里知道带了谁', () => {
    const { party, from, isStale } = now(enter());
    assert.deepEqual([party.isPartial, party.members.length, from, isStale], [true, 4, 'battle', false]);
  });

  it('战斗里带的就是看过的那支，用看过的，武器盘就有了', () => {
    const { party, from, isStale } = now(deck(), enter());
    assert.deepEqual([party.isPartial, party.name, party.gear.weapons[1].name, from, isStale], [undefined, '火マグナ', '斧', 'battle', false]);
    // 先打，再去看编队页。
    assert.equal(now(enter(), deck()).party.name, '火マグナ');
  });

  it('前排、主召唤、主手武器有一个不一样，就不是看过的那支', () => {
    const others = [{ members: [...PARTNERS.slice(1), PARTNERS[0]] }, { weapon: '1040000077' }, { stones: [STONES[1], STONES[0], STONES[2]] }];
    for (const other of others) assert.equal(now(deck(), enter(other)).party.isPartial, true);
  });

  it('武器换了外观，编号对不上；进副本时选的就是那一队的话，还认得', () => {
    assert.equal(now(deck(), choose(12), enter({ weapon: '1040000077' })).party.name, '火マグナ');
    assert.equal(now(deck(), choose(13), enter({ weapon: '1040000077' })).party.isPartial, true);
  });

  it('看过编队页之后换了后备或者召唤石，提醒武器盘可能也变了', () => {
    assert.equal(now(deck(), enter({ members: [...PARTNERS.slice(0, 3), fighter('3040000008', '新人')] })).isStale, true);
    assert.equal(now(deck(), enter({ stones: [STONES[0], stone('2040000077'), STONES[2]] })).isStale, true);
  });

  it('两支队伍的人、主手、主召唤都一样时，用进副本时选的那支', () => {
    const twin = deck({ combination_id: 12, priority: '13', name: '换了别的武器' });
    assert.equal(now(deck(), twin, choose(12), enter()).party.name, '火マグナ');
    assert.equal(now(deck(), twin, choose(13), enter()).party.name, '换了别的武器');
  });

  it('刷新同一场战斗还记得选的是第几队；回到另一场以前在打的，就不知道了', () => {
    const placeAfter = (...events) => browse(events).current.place;
    assert.equal(placeAfter(choose(12), enter(), enter()), '12');
    assert.equal(placeAfter(choose(12), enter(), enter({ raid: 2 })), '');
    assert.equal(placeAfter(choose(12), enter(), choose(13), enter({ raid: 2 })), '13');
  });

  it('主角倒下之后再进同一场，带的技能还在', () => {
    const { party } = now(enter(), enter({ ability: {} }));
    assert.equal(party.gear.leader.skills.length, 3);
  });

  it('列出队伍时，现在用的排在最前面', () => {
    const second = deck({ combination_id: 12, priority: '13', name: '二队' });
    const names = (...events) => listParties(browse(events)).map(({ name }) => name);
    assert.deepEqual(names(deck(), second), ['二队', '火マグナ']);
    assert.deepEqual(names(deck(), second, choose(12)), ['火マグナ', '二队']);
    assert.deepEqual(names(deck(), second, enter({ weapon: '1040000077' })), ['当前编队', '二队', '火マグナ']);
    assert.deepEqual(listParties({ parties: [] }), []);
  });
});

describe('没读到武器盘的队伍', () => {
  it('主角的奥义也能记线索，但不当作知道武器盘', () => {
    const { response } = enter();
    const party = readLineup(response, 1);
    let { state } = reduceBattle(null, { endpoint: 'start', request: null, response });
    const evidence = createEvidence();
    for (const scenario of [[attack(0, 1)], [chargeAttack(0, 420_000)]]) {
      const result = reduceBattle(state, { endpoint: 'normal_attack_result', request: {}, response: abilityResponse(scenario) });
      observe(evidence, result.outcome, findParty([party], result.outcome.before), 1);
      state = result.state;
    }
    assert.deepEqual(Object.entries(evidence.cas).map(([key, { clues }]) => [key, clues[0].grid]), [[`leader:${party.id}`, null]]);
    assert.deepEqual(evidence.grids, {});
  });

  it('打完不记进「打过的配置」，同样的人有看过的编队时记那支', () => {
    const savedAfter = (from, battle) => {
      const recorder = createRecorder({ from });
      recorder.start(battle.response);
      recorder.attack([]);
      return browse([raidResult({ raidId: 1 })], { from: recorder.data }).loadouts.list.map(({ party }) => party.name);
    };
    assert.deepEqual(savedAfter({}, enter()), []);
    assert.deepEqual(savedAfter(browse([deck()]), enter({ weapon: '1040000077' })), ['火マグナ']);
  });
});
