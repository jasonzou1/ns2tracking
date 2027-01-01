import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { abilityResponse, bossTurn, member, omen, startResponse } from './fixtures.js';

const NAMES = {
  dodge: { name: '完全回避' },
  cut: { name: '全属性ダメージカット(50%)' },
};
const MISS = 1;
const DODGED = 4;
/** 敌人打一下：[前排位置, 伤害]，第三项是没打中的种类。 */
const at = ([pos, value, miss = 0]) => ({ pos, value, hp: 30_000 - value, miss });
/** 一次攻击行动，每个参数是一轮，一轮里可以打好几下。 */
const strikes = (...rounds) => [{ cmd: 'normal_attack_start', from: 'boss' }, ...rounds.map((hits) => ({ cmd: 'attack', from: 'boss', pos: 0, damage: [hits.map(at)] })), { cmd: 'normal_attack_end', from: 'boss' }];
const endDamage = (...hits) => ({ cmd: 'damage', to: 'player', turn_end: true, list: hits.map(at) });

const wearing = (...statuses) => ({ condition: { buff: statuses.map((status) => ({ status })), debuff: [], num: 0 } });
function battle(...conditions) {
  const response = startResponse({ player: { param: [0, 1, 2, 3].map((i) => member(`队员${i}`, conditions[i])) } });
  return reduceBattle(null, { endpoint: 'start', request: null, response }, NAMES).state;
}
/** 攻击之后敌人做了这些事。 */
const after = (state, ...scenario) => reduceBattle(state, { endpoint: 'normal_attack_result', request: {}, response: abilityResponse([bossTurn, ...scenario.flat()], { turn: state.turn + 1 }) }, NAMES).state;
const lastTurn = ({ enemyTurns }) => enemyTurns.at(-1);

describe('敌人照常攻击的一回合', () => {
  it('随机打人的记一共几下，没打中的也算；每轮都打全体的记几轮', () => {
    const random = after(battle(), strikes([[0, 900], [0, 900], [2, 0, MISS], [3, 900]], [[1, 900], [1, 0, DODGED], [1, 900], [0, 900]]));
    assert.deepEqual(lastTurn(random), { turn: 5, hits: 8, isAll: false, actions: 1, sureHit: false, end: {} });
    const all = after(battle(), strikes([0, 1, 2, 3].map((pos) => [pos, 900]), [0, 1, 2, 3].map((pos) => [pos, 900])));
    assert.deepEqual([lastTurn(all).hits, lastTurn(all).isAll], [2, true]);
  });

  it('一回合攻击两次的，分得出是几次行动', () => {
    const { hits, actions } = lastTurn(after(battle(), strikes([[0, 900]], [[1, 900]]), strikes([[2, 900]])));
    assert.deepEqual([hits, actions], [3, 2]);
  });

  it('回合结束时固定掉的血另外记，不受减伤影响', () => {
    const state = after(battle(wearing('cut')), strikes([[0, 900]]), endDamage([0, 5_000], [1, 5_000]));
    assert.deepEqual(lastTurn(state).end, { 0: 5_000, 1: 5_000 });
    assert.deepEqual(state.members[0].normalHits, [{ turn: 5, hits: [1_800] }], '减伤之前是两倍');
  });

  it('带着完全回避还挨打，说明他的攻击躲不掉；躲得掉的、没打到他的不算', () => {
    const seenWith = (...hits) => lastTurn(after(battle(wearing('dodge')), strikes(hits))).sureHit;
    assert.equal(seenWith([0, 900], [1, 900]), true);
    assert.equal(seenWith([0, 0, DODGED], [1, 900]), false);
    assert.equal(seenWith([1, 900], [2, 900]), false);
    assert.equal(seenWith([0, 0, DODGED], [0, 900]), false, '次数用完了才挨打的');
  });

  it('只留最近三次；放特殊技的回合不算照常攻击，但固定掉的血不会混进特殊技的伤害', () => {
    let state = battle();
    for (let i = 0; i < 4; i += 1) state = after(state, strikes([[0, 900]]));
    assert.deepEqual(state.enemyTurns.map(({ turn }) => turn), [6, 7, 8]);
    const response = startResponse({ special_skill_indicate: [omen(['敵に30回ダメージ'])] });
    const shown = reduceBattle(null, { endpoint: 'start', request: null, response }).state;
    const fire = { cmd: 'super', pos: 0, name: 'x', list: [{ damage: [at([0, 7_000])] }] };
    const event = { endpoint: 'normal_attack_result', request: {}, response: abilityResponse([bossTurn, fire, endDamage([0, 5_000])], { turn: 6 }) };
    const { state: hurt, outcome } = reduceBattle(shown, event, NAMES);
    assert.deepEqual([hurt.enemyTurns, outcome.fired[0].taken], [[], { average: 7_000, max: 7_000 }]);
  });
});

describe('刚开战时的开场效果', () => {
  it('敌人的先手、给我方的状态都算进去；刷新页面时没有回放，照接口的数值', () => {
    const scenario = [
      { cmd: 'super', pos: 0, name: '先手', list: [{ damage: [{ pos: 0, value: 10_000, hp: 20_000, miss: 0 }] }] },
      { cmd: 'recast', to: 'player', pos: 1, value: 65 },
      { cmd: 'condition', to: 'player', pos: 2, condition: { buff: [{ status: 'dodge' }], debuff: [] } },
      { cmd: 'message', data: { player: { 2: [{ pos: 2, status: 'dodge', text: '完全回避', type: 1 }] } } },
    ];
    const opening = (extra) => reduceBattle(null, { endpoint: 'start', request: null, response: startResponse(extra) }, {}).state;
    const { members } = opening({ scenario });
    assert.deepEqual([members[0].hp, members[1].charge, members[2].statuses, members[2].labels], [20_000, 65, ['dodge'], { dodge: '完全回避' }]);
    assert.deepEqual(opening().members[0].hp, 30_000);
  });
});
