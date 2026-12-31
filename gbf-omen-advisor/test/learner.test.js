import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FATAL_CHAIN_ID, reduceBattle } from '../src/core/battle-state.js';
import { createLearned, estimate, learn } from '../src/core/learner.js';
import { abilityResponse, attack, bossTurn, chargeAttack, hit, startResponse } from './fixtures.js';

const HITS = { kind: 'hits', source: 'any' };
const DAMAGE = { kind: 'damage', source: 'any' };

/** 依次重放若干次行动，每次的结果都拿去学习。 */
function play(actions) {
  const learned = createLearned();
  let { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse() });
  actions.forEach(([endpoint, request, scenario], at) => {
    const result = reduceBattle(state, { endpoint, request, response: abilityResponse(scenario) });
    if (result.outcome) learn(learned, result.outcome, at);
    state = result.state;
  });
  return learned;
}

const useSkill = (id, hitCount) => [
  'ability_result',
  { ability_id: String(id) },
  [{ cmd: 'damage', to: 'boss', list: Array.from({ length: hitCount }, () => hit(1_000)) }],
];

describe('从实战结果学习', () => {
  it('按技能记录命中数，只保留最近 5 次', () => {
    const learned = play([10, 1, 2, 3, 4, 5].map((count) => useSkill(101, count)));
    const { samples } = learned.skills['101'];
    assert.deepEqual(samples.map((sample) => estimate([sample], HITS, 'average')), [1, 2, 3, 4, 5]);
  });

  it('普攻和奥义按角色分开记，敌人行动后的部分不算', () => {
    const scenario = [chargeAttack(0, 8_000_000), attack(1, 3, 2), attack(2, 1), bossTurn, attack(1, 3, 9)];
    const learned = play([['normal_attack_result', {}, scenario]]);
    assert.deepEqual(Object.keys(learned.cas), ['pid-剣士']);
    assert.deepEqual(Object.keys(learned.attacks), ['pid-術士', 'pid-歌姫']);
    const [sample] = learned.attacks['pid-術士'].samples;
    assert.equal(sample.swings, 3);
    assert.equal(estimate([sample], HITS, 'average'), 6);
    assert.equal(estimate(learned.cas['pid-剣士'].samples, DAMAGE, 'average'), 8_000_000);
  });

  it('召唤、FC、奥义连锁各自记录', () => {
    const damage = [{ cmd: 'damage', to: 'boss', list: [hit(7_000_000)] }];
    const chain = [chargeAttack(0, 1), chargeAttack(1, 1), { cmd: 'chain_cutin', chain_num: 2 }, ...damage];
    const learned = play([
      ['summon_result', { summon_id: 'supporter' }, damage],
      ['fatal_chain_result', {}, damage],
      ['normal_attack_result', {}, chain],
    ]);
    assert.equal(estimate(learned.summons['2040003'].samples, { kind: 'summon' }, 'safe'), 1);
    assert.equal(estimate(learned.skills[FATAL_CHAIN_ID].samples, { kind: 'fatalChain' }, 'safe'), 1);
    assert.equal(estimate(learned.chain.samples, DAMAGE, 'average'), 7_000_000);
  });

  it('战斗已经被别人打完、或者操作没被接受时，不当成打出 0', () => {
    const learned = play([useSkill(101, 5), ['ability_result', { ability_id: '101' }, [{ cmd: 'finished' }]], ['ability_result', { ability_id: '101' }, []]]);
    assert.equal(learned.skills['101'].samples.length, 1);
  });

  it('条目太多时忘掉最久没用的', () => {
    const learned = createLearned();
    const { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse() });
    const [, request, scenario] = useSkill(101, 1);
    const { outcome } = reduceBattle(state, { endpoint: 'ability_result', request, response: abilityResponse(scenario) });
    for (let id = 1; id <= 201; id += 1) learn(learned, { ...outcome, used: { type: 'skill', id: `s${id}` } }, id);
    assert.equal(Object.keys(learned.skills).length, 200);
    assert.equal(learned.skills.s1, undefined);
  });

  it('保守估计取偏低值，且不会高于平均', () => {
    const { samples } = play([0, 10, 10, 10, 10].map((count) => useSkill(101, count))).skills['101'];
    assert.equal(estimate(samples, HITS, 'average'), 8);
    assert.ok(estimate(samples, HITS, 'safe') <= 8);
  });
});
