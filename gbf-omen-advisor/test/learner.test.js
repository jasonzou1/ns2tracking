import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FATAL_CHAIN_ID, reduceBattle } from '../src/core/battle-state.js';
import { chainCap } from '../src/core/damage/formula.js';
import { createLearned, estimate, learn, recall, recallAfter, recallChain } from '../src/core/learner.js';
import { abilities, abilityResponse, attack, bossTurn, chargeAttack, hit, skill, skillId, startResponse } from './fixtures.js';

const HITS = { kind: 'hits', source: 'any' };
const DAMAGE = { kind: 'damage', source: 'any' };

/** 依次重放若干次行动，每次的结果都拿去学习。 */
function play(actions, { learned = createLearned(), ...battle } = {}) {
  let { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse(battle) });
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
  it('编号一样、名字不一样的技能分开记：主角换职业、技能变了样', () => {
    const other = abilities();
    other[1].list[1] = skill(101, '別の技', '敵に2回光属性ダメージ', 1);
    const learned = play([useSkill(101, 3)]);
    play([useSkill(101, 4)], { learned, ability: other });
    const counts = Object.entries(learned.skills).map(([id, { samples }]) => [id, estimate(samples, HITS, 'average')]);
    assert.deepEqual(counts, [['101:五連斬', 3], ['101:別の技', 4]]);
  });

  it('按技能记录命中数，只保留最近 5 次', () => {
    const learned = play([10, 1, 2, 3, 4, 5].map((count) => useSkill(101, count)));
    const { samples } = learned.skills[skillId(101)];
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
    assert.equal(learned.skills[skillId(101)].samples.length, 1);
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

  it('越像现在的局面，参考价值越高', () => {
    const samples = [
      { enemyId: 'a', boss: ['1', '2_3'], self: ['9'] },
      { enemyId: 'a', boss: ['1', '2_4'], self: ['9'] },
      { enemyId: 'a', boss: ['1'], self: ['9', '8'] },
      { enemyId: 'b', boss: ['1', '2_3'], self: ['9'] },
    ];
    const weights = recall({ me: { samples } }, 'me', { enemyId: 'a', boss: ['2_3', '1'], self: ['9'] }).map(({ weight }) => weight);
    assert.equal(weights[0], 1, '顺序不同没关系');
    assert.deepEqual(weights.map((weight) => Math.round(weight * 1000)), [1000, 894, 640, 500], '层数不同、多一个少一个、换了敌人');
    assert.deepEqual(recall({}, 'nobody', { enemyId: '', boss: [], self: [] }), []);
  });

  it('估计时按参考价值加权', () => {
    const samples = [[1, 10], [1, 20], [8, 100]].map(([weight, value]) => ({ hits: [{ value, source: 'attack' }], weight }));
    assert.equal(estimate(samples, DAMAGE, 'average'), 83);
    assert.equal(estimate(samples, DAMAGE, 'safe'), 83, '四分之一处已经是 100，不会高于平均');
    assert.equal(estimate(samples.map(({ hits }) => ({ hits })), DAMAGE, 'safe'), 10);
  });

  it('一回合出手几次，就分别记几次；敌人身上的状态触发的伤害不算在谁头上', () => {
    const extra = (to, value) => [{ cmd: 'ability', to, pos: 0, name: '追加' }, { cmd: 'damage', to: 'boss', list: [hit(value)] }];
    const scenario = [chargeAttack(0, 9_000), ...extra('player', 500), attack(0, 2, 1, 100), ...extra('player', 30), attack(1, 1, 1, 7), ...extra('boss', 2_000_000), bossTurn];
    const learned = play([['normal_attack_result', {}, scenario]]);
    const damageOf = (samples) => samples.map((sample) => [sample.swings, estimate([sample], DAMAGE, 'average'), sample.attackAction]);
    assert.deepEqual(damageOf(learned.cas['pid-剣士'].samples), [[0, 9_500, 1]]);
    assert.deepEqual(damageOf(learned.attacks['pid-剣士'].samples), [[2, 230, 1]]);
    assert.deepEqual(damageOf(learned.attacks['pid-術士'].samples), [[1, 7, 1]]);
  });

  it('命中很多下时把差不多的合成一条，次数和总伤害不变', () => {
    const values = Array.from({ length: 90 }, (_, i) => (i % 3 === 0 ? 1_000 : 400) + (i % 5));
    const learned = play([['normal_attack_result', {}, [{ ...attack(0, 1), damage: { 0: values.map((value) => hit(value, { color: '2' })) } }, bossTurn]]]);
    const [sample] = learned.attacks['pid-剣士'].samples;
    assert.equal(sample.hits.length, 2);
    assert.equal(estimate([sample], HITS, 'average'), 90);
    assert.equal(estimate([sample], { ...HITS, threshold: 900 }, 'average'), 30);
    const total = values.reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(estimate([sample], DAMAGE, 'average') - total) < 90);
  });

  it('奥义槽不够却又放了一次，就是白送的', () => {
    const recast = (value) => ({ cmd: 'recast', to: 'player', pos: 0, value });
    const learned = play([['normal_attack_result', {}, [chargeAttack(0, 9), recast(0), chargeAttack(0, 8), bossTurn]]]);
    assert.deepEqual(learned.cas['pid-剣士'].samples.map(({ repeated = false, isRepeat = false }) => [repeated, isRepeat]), [[true, false], [false, true]]);
    const enough = play([['normal_attack_result', {}, [chargeAttack(0, 9), recast(100), chargeAttack(0, 8), bossTurn]]]);
    assert.ok(enough.cas['pid-剣士'].samples.every(({ repeated }) => !repeated), '奥义槽够放两次的');
  });

  it('大家都出手了他却没动，记下当时身上的状态；敌人还没行动就打完的不算', () => {
    const buffed = { cmd: 'condition', to: 'player', pos: 1, condition: { buff: [{ status: '6278' }], debuff: [] } };
    const round = [attack(0, 1), attack(2, 1), attack(3, 1)];
    const learned = play([['ability_result', { ability_id: '301' }, [buffed]], ['normal_attack_result', {}, [...round, bossTurn]]]);
    assert.deepEqual([Object.keys(learned.idle), learned.idle['pid-術士'].samples], [['pid-術士'], [{ self: ['6278'] }]]);
    assert.deepEqual(play([['normal_attack_result', {}, round]]).idle, {});
  });

  it('敌人行动之后打出的伤害，按敌人分开记平均', () => {
    const late = (value) => ['normal_attack_result', {}, [attack(0, 1), bossTurn, { cmd: 'damage', to: 'boss', list: [hit(value)] }]];
    const { after } = play([late(100), late(300)]);
    assert.deepEqual([recallAfter(after, '9999001'), recallAfter(after, 'other')], [200, 0]);
  });

  it('连锁按一共几次奥义取记录，没见过的次数按上限的比例换算', () => {
    const chain = { samples: [{ count: 2, hits: [{ value: 1_000, source: 'chain' }] }, { count: 6, hits: [{ value: 5_000, source: 'chain' }] }] };
    const damageOf = (count) => recallChain(chain, count).map((sample) => Math.round(estimate([sample], DAMAGE, 'average')));
    assert.deepEqual([damageOf(2), damageOf(4), damageOf(7)], [[1_000], [5_000], [5_000]], '4 次以上都一样');
    const [three] = recallChain({ samples: chain.samples.slice(0, 1) }, 3);
    assert.equal(estimate([three], DAMAGE, 'average'), (1_000 * chainCap(3)) / chainCap(2));
    assert.deepEqual(recallChain({ samples: [] }, 2), []);
  });

  it('普攻记下当时的局面，每个角色留最近 12 次', () => {
    const debuff = { cmd: 'condition', to: 'boss', pos: 0, condition: { buff: [], debuff: [{ status: '1019_2' }] } };
    const round = ['normal_attack_result', {}, [attack(0, 1), bossTurn]];
    const learned = play([['ability_result', { ability_id: '201' }, [debuff]], ...Array.from({ length: 14 }, () => round)]);
    const { samples } = learned.attacks['pid-剣士'];
    assert.equal(samples.length, 12);
    assert.deepEqual([samples[0].enemyId, samples[0].boss, samples[0].self], ['9999001', ['1019_2'], []]);
  });

  it('保守估计取偏低值，且不会高于平均', () => {
    const { samples } = play([0, 10, 10, 10, 10].map((count) => useSkill(101, count))).skills[skillId(101)];
    assert.equal(estimate(samples, HITS, 'average'), 8);
    assert.ok(estimate(samples, HITS, 'safe') <= 8);
  });
});
