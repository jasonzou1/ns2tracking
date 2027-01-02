import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { createEvidence, observe } from '../src/core/damage/observe.js';
import { createInference } from '../src/core/damage/potency.js';
import { fingerprint, readParty } from '../src/core/party.js';
import { makeClues } from './clues.js';
import { abilityResponse, chargeAttack, deckResponse, hit, skillId, startResponse } from './fixtures.js';

const PARTY = readParty(deckResponse(), 1);
/** 普攻：每一击写成 [攻击本身, ...追击]。 */
const normal = (pos, ...swings) => ({
  cmd: 'attack',
  from: 'player',
  pos,
  num: String(pos),
  total_attack_num: swings.length,
  damage: Object.fromEntries(swings.map((values, i) => [i, values.map((value) => hit(value))])),
});
const attackWith = (...scenario) => ['normal_attack_result', {}, scenario];
const skillWith = (id, values, extra) => ['ability_result', { ability_id: String(id) }, [{ cmd: 'damage', to: 'boss', color: '1', list: values.map((value) => hit(value, extra)) }]];
const bossStatuses = (ids) => ({ cmd: 'condition', to: 'boss', pos: 0, condition: { buff: [], debuff: ids.map((status) => ({ status })) } });

/** 从头打一场，每次行动之后记一次。`statuses[i]` 是第 i 次行动之后敌人身上的增减益。 */
function fight(actions, { evidence = createEvidence(), party = PARTY, raid = 90001, statuses = [], boss } = {}) {
  let { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse({ raid_id: raid, ...(boss && { boss }) }) });
  actions.forEach(([endpoint, request, scenario], i) => {
    const result = reduceBattle(state, { endpoint, request, response: abilityResponse(statuses[i] ? [...scenario, bossStatuses(statuses[i])] : scenario) });
    if (result.outcome) observe(evidence, result.outcome, party, raid + i);
    state = result.state;
  });
  return evidence;
}

describe('记下可以反推倍率的数字', () => {
  it('同一个人的普攻和技能配成一条线索，追击不算进普攻', () => {
    const { skills, cas } = fight([attackWith(normal(1, [100_000, 20_000], [98_000, 19_600]), normal(2, [50_000])), skillWith(202, [400_000])]);
    assert.deepEqual(skills[skillId(202)].clues, [{ battle: '90001', grid: fingerprint(PARTY), normal: [100_000, 98_000], hits: [400_000], times: 1, gap: 0 }]);
    assert.deepEqual(cas, {});
  });

  it('先用技能、后普攻也配得上', () => {
    const { skills } = fight([skillWith(202, [400_000]), attackWith(normal(1, [100_000]))]);
    assert.deepEqual(skills[skillId(202)].clues.map(({ normal: values }) => values), [[100_000]]);
  });

  it('大到可能碰到单次伤害封顶的不记：没查到这个 Boss 封在哪里时按 660 万算', () => {
    const actions = [attackWith(normal(1, [1_000_000])), attackWith(chargeAttack(1, 9_000_000))];
    assert.deepEqual(fight(actions).cas, {});
    const lucifer = { param: [{ name: { ja: 'Lv250 ルシファー零', en: '' }, hp: 1e9, hpmax: 1e9 }] };
    assert.deepEqual(Object.values(fight(actions, { boss: lucifer }).cas).map(({ clues }) => clues[0].hits), [[9_000_000]]);
    assert.deepEqual(fight([actions[0], attackWith(chargeAttack(1, 13_000_000))], { boss: lucifer }).cas, {});
  });

  it('奥义按角色记；主角的跟着队伍走，不知道是哪支队伍就不记', () => {
    const actions = [attackWith(normal(0, [90_000]), normal(1, [100_000])), attackWith(chargeAttack(0, 420_000), chargeAttack(1, 450_000))];
    assert.deepEqual(Object.keys(fight(actions).cas), ['leader:1-11-3', 'pid-術士']);
    const blind = fight(actions, { party: null });
    assert.deepEqual(Object.keys(blind.cas), ['pid-術士']);
    assert.equal(blind.cas['pid-術士'].clues[0].grid, null);
  });

  it('只和增减益最接近的普攻比，差太多就不比', () => {
    const actions = [attackWith(normal(1, [100_000])), attackWith(normal(1, [150_000])), skillWith(202, [600_000])];
    const clueWith = (...statuses) => fight(actions, { statuses }).skills[skillId(202)]?.clues[0];
    // 第 2 次普攻时敌人身上是 [1]，用技能时是 [1, 2]：和第 2 次只差一个。
    const { normal: values, gap } = clueWith(['1'], ['1', '2']);
    assert.deepEqual([values, gap], [[150_000], 1]);
    assert.equal(clueWith(['1'], ['1', '2', '3', '4', '5', '6']), undefined);
  });

  it('看不出一下是多少的不用：一击分成几段、几种伤害混在一起、无属性伤害', () => {
    const base = attackWith(normal(1, [100_000]));
    assert.deepEqual(fight([attackWith(normal(1, [50_000, 49_000])), skillWith(202, [400_000])]).skills, {});
    assert.deepEqual(fight([base, skillWith(202, [400_000, 90_000, 90_000])]).skills, {});
    assert.deepEqual(fight([base, skillWith(202, [400_000], { attr: 0 })]).skills, {});
    const mixed = (plain) => [base, ['ability_result', { ability_id: '202' }, [{ cmd: 'damage', to: 'boss', color: '1', list: [hit(400_000), hit(plain, { attr: 0 })] }]]];
    assert.deepEqual(fight(mixed(100_000)).skills, {});
    assert.deepEqual(fight(mixed(10_000)).skills[skillId(202)].clues[0].hits, [400_000]);
    // 差得不多的是浮动和暴击，算同一种。
    assert.equal(fight([base, skillWith(202, [400_000, 270_000, 260_000])]).skills[skillId(202)].clues[0].times, 3);
  });

  it('技能之后跟着触发的被动不混进来', () => {
    const cast = (name, value) => [{ cmd: 'ability', pos: 1, to: 'player', name }, { cmd: 'damage', to: 'boss', color: '1', list: [hit(value)] }];
    const use = ['ability_result', { ability_id: '202' }, [...cast('業火', 400_000), ...cast('被动', 90_000)]];
    assert.deepEqual(fight([attackWith(normal(1, [100_000])), use]).skills[skillId(202)].clues[0].hits, [400_000]);
  });

  it('一回合出手几次，每次单独记；奥义之后的普攻也用得上', () => {
    const { cas, skills } = fight([attackWith(chargeAttack(1, 450_000), normal(1, [100_000])), skillWith(202, [400_000])]);
    assert.deepEqual(cas['pid-術士'].clues.map(({ normal: values, hits }) => [values, hits]), [[[100_000], [450_000]]]);
    assert.deepEqual(skills[skillId(202)].clues.map(({ normal: values }) => values), [[100_000]]);
  });

  it('一场战斗最多留 3 条，换一场接着加，总共留最近 8 条', () => {
    const evidence = createEvidence();
    const useMany = [attackWith(normal(1, [100_000])), ...Array.from({ length: 5 }, () => skillWith(202, [400_000]))];
    fight(useMany, { evidence, raid: 1 });
    assert.equal(evidence.skills[skillId(202)].clues.length, 3);
    for (const raid of [2, 3, 4]) fight(useMany, { evidence, raid });
    assert.deepEqual(evidence.skills[skillId(202)].clues.map(({ battle }) => battle), ['2', '2', '3', '3', '3', '4', '4', '4']);
  });

  it('线索没有变化时不改时间，不用重新反推', () => {
    const evidence = fight([attackWith(normal(1, [100_000])), skillWith(202, [400_000]), attackWith(normal(2, [50_000])), attackWith(chargeAttack(1, 450_000))]);
    assert.deepEqual([evidence.skills[skillId(202)].at, evidence.cas['pid-術士'].at], [90002, 90004]);
  });

  it('武器盘只存一份，没有线索提到之后就丢掉', () => {
    const evidence = fight([attackWith(normal(1, [100_000])), skillWith(202, [400_000])]);
    assert.deepEqual(evidence.grids, { [fingerprint(PARTY)]: PARTY.effects });
    const other = readParty(deckResponse({ info: { assumed_normal_damage: 1 } }), 2);
    for (const raid of [2, 3, 4]) fight([attackWith(normal(1, [100_000])), ...Array.from({ length: 3 }, () => skillWith(202, [400_000]))], { evidence, raid, party: other });
    assert.deepEqual(Object.keys(evidence.grids), [fingerprint(other)]);
  });

  it('打几场之后，新角色的奥义和技能倍率都反推得出来', () => {
    const evidence = createEvidence();
    const bonuses = { magna: 300, cap: 10 };
    const raws = [60_000, 45_000, 70_000];
    const slash = makeClues({ book: 'skills', multiplier: 100, cap: 104_000, times: 5, bonuses }, raws);
    const burst = makeClues({ book: 'cas', multiplier: 1_250, cap: 2_900_000, bonuses, seed: 2 }, raws);
    raws.forEach((_, i) => {
      const swings = slash[i].normal.slice(0, 3).map((value) => [value, value * 0.2]);
      fight([attackWith(normal(1, ...swings)), skillWith(202, slash[i].hits), attackWith(chargeAttack(1, burst[i].hits[0]))], { evidence, raid: i });
    });
    const inferred = createInference()(evidence, { 'a.png': 'magna', 'b.png': 'cap' });
    const skill = inferred('skills', skillId(202));
    assert.deepEqual([skill.count, skill.hits, skill.isRough], [3, 5, false]);
    assert.ok(Math.abs(skill.multiplier / 100 - 1) <= 0.08, `技能 ${skill.multiplier}%`);
    const ca = inferred('cas', 'pid-術士');
    assert.ok(Math.abs(ca.multiplier / 1_250 - 1) <= 0.08, `奥义 ${ca.multiplier}%`);
  });

  it('没有伤害的行动不留下任何东西', () => {
    assert.deepEqual(fight([['ability_result', { ability_id: '301' }, []]]), createEvidence());
  });
});
