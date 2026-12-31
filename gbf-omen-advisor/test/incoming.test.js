import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { forecastHurt } from '../src/core/incoming.js';
import { fixedRandom, fixedToAll, harmless, maxHpToAll, currentHpToAll, pierce, random, single, toAll, wipe } from '../src/data/notation.js';

const fighter = (index, extra = {}) => ({
  index,
  name: `队员${index}`,
  alive: true,
  hp: 30_000,
  hpMax: 40_000,
  normalHits: [3_000],
  guarding: false,
  canGuard: true,
  ...extra,
});
const stateOf = (...changes) => ({ formation: [0, 1, 2, 3], members: [0, 1, 2, 3].map((i) => fighter(i, changes[i])) });
const forecast = (hurt, { state = stateOf(), targets = 'all', taken } = {}) => forecastHurt(state, { targets, hurt: [hurt].flat(), taken });
const numbers = ({ members: [{ expected, worst, guarded, outcome }] }) => [expected, worst, guarded, outcome];

describe('预估受到的伤害', () => {
  it('倍数乘以自己挨过的普攻，防御只受一成', () => {
    assert.deepEqual(numbers(forecast(toAll(5))), [15_000, 15_000, 1_500, 'safe']);
    assert.deepEqual(numbers(forecast(toAll(20))), [60_000, 60_000, 6_000, 'guard']);
    assert.deepEqual(numbers(forecast(toAll(120))), [360_000, 360_000, 36_000, 'down']);
    assert.equal(forecast(toAll(5)).basis, 'estimate');
  });

  it('几次普攻取平均；自己没挨过时参考队友', () => {
    const state = stateOf({ normalHits: [2_000, 4_000] }, { normalHits: [] });
    assert.deepEqual(forecast(toAll(1), { state }).members.map(({ expected }) => expected), [3_000, 3_000, 3_000, 3_000]);
  });

  it('谁都没挨过普攻时，按倍数的算不出来，固定伤害照样能算', () => {
    const state = stateOf(...Array(4).fill({ normalHits: [] }));
    const unmeasured = forecast(toAll(5), { state });
    assert.deepEqual([unmeasured.basis, unmeasured.outcome, unmeasured.members[0].expected], ['unmeasured', 'unknown', null]);
    const fixed = forecast(fixedToAll(20_000), { state });
    assert.deepEqual([fixed.basis, ...numbers(fixed)], ['fixed', 20_000, 20_000, 20_000, 'safe']);
    assert.equal(forecast([fixedToAll(30_000), toAll(5)], { state }).outcome, 'down', '光是固定伤害就够打倒了');
  });

  it('固定伤害、按 HP 比例和无视防御的伤害，防御挡不住', () => {
    assert.deepEqual(numbers(forecast(fixedToAll(30_000))), [30_000, 30_000, 30_000, 'down']);
    assert.deepEqual(numbers(forecast(maxHpToAll(50))), [20_000, 20_000, 20_000, 'safe']);
    assert.deepEqual(numbers(forecast(currentHpToAll(99))), [29_700, 29_700, 29_700, 'safe']);
    assert.deepEqual(numbers(forecast(pierce(toAll(10)))), [30_000, 30_000, 30_000, 'down']);
  });

  it('随机多段按平均算，再留出运气不好的余量，最多也就是全中', () => {
    const [expected, worst] = numbers(forecast(random(8, 40)));
    assert.equal(expected, 30_000);
    assert.ok(worst > 60_000 && worst < 120_000, String(worst));
    assert.deepEqual(numbers(forecast(fixedRandom(1, 10_000))), [2_500, 10_000, 10_000, 'safe']);
  });

  it('全灭技能没有伤害也算倒下，主角除外的不算主角', () => {
    const killed = forecast(wipe);
    assert.deepEqual([killed.isKill, killed.outcome], [true, 'down']);
    const spared = forecast({ ...wipe, exceptLeader: true });
    assert.deepEqual(spared.members.map(({ outcome }) => outcome), ['safe', 'down', 'down', 'down']);
  });

  it('只算被点名的人，只打一个人的会说明', () => {
    assert.deepEqual(forecast(toAll(20), { targets: [1, 3] }).members.map(({ name }) => name), ['队员1', '队员3']);
    assert.equal(forecast(single(40)).picksSome, true);
    assert.equal(forecast(single(40), { targets: [2] }).picksSome, false, '已经知道打谁了');
  });

  it('倒下的人不算，已经在防御的算安全，不能防御的算会倒下', () => {
    const state = stateOf({ alive: false }, { guarding: true }, { canGuard: false });
    const { members, outcome } = forecast(toAll(20), { state });
    assert.deepEqual(members.map((member) => [member.name, member.outcome]), [['队员1', 'guard'], ['队员2', 'down'], ['队员3', 'guard']]);
    assert.equal(outcome, 'down');
    assert.equal(forecast(toAll(20), { state: stateOf(...Array(4).fill({ guarding: true })) }).outcome, 'safe');
  });

  it('以前挨过的话，用当时的伤害，不再按倍数算', () => {
    const taken = [{ average: 10_000, max: 14_000 }, { average: 20_000, max: 32_000 }];
    const recorded = forecast(toAll(120), { taken });
    assert.deepEqual([recorded.basis, ...numbers(recorded)], ['record', 15_000, 32_000, 3_200, 'guard']);
    assert.deepEqual(numbers(forecast([], { taken })), [15_000, 32_000, 3_200, 'guard'], '没有资料也能用');
    assert.deepEqual(numbers(forecast(fixedToAll(1), { taken })).slice(2), [32_000, 'down'], '固定伤害防御没用');
  });

  it('没有任何资料时不下结论；不打人的技能是安全的', () => {
    const unknown = forecast([]);
    assert.deepEqual([unknown.basis, unknown.outcome], ['unknown', 'unknown']);
    assert.deepEqual(numbers(forecast(harmless)), [0, 0, 0, 'safe']);
  });
});
