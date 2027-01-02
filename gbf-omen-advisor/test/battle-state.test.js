import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FATAL_CHAIN_KEY, isFatalChainReady, isReady, isSkillReady, projectState, readySummons, reduceBattle } from '../src/core/battle-state.js';
import { measure } from '../src/core/contribution.js';
import { abilities, abilityResponse, attack, bossTurn, chargeAttack, hit, member, omen, skill, skillId, startResponse } from './fixtures.js';

const start = (overrides) => reduceBattle(null, { endpoint: 'start', request: null, response: startResponse(overrides) });
const useSkill = (state, id, scenario, status) =>
  reduceBattle(state, { endpoint: 'ability_result', request: { ability_id: String(id), lock: 0 }, response: abilityResponse(scenario, status) });
const attackWith = (state, scenario, status) =>
  reduceBattle(state, { endpoint: 'normal_attack_result', request: { lock: 0 }, response: abilityResponse(scenario, status) });
const hits = (contribution) => measure({ kind: 'hits', source: 'any' }, contribution);

describe('战斗状态', () => {
  it('读取开场数据', () => {
    const { state } = start();
    assert.equal(state.turn, 5);
    assert.deepEqual(
      state.bosses.map(({ name, hp, element, ct, ctMax }) => ({ name, hp, element, ct, ctMax })),
      [{ name: '試練の竜', hp: 600_000_000, element: 6, ct: 2, ctMax: 2 }],
    );
    assert.deepEqual(state.formation, [0, 1, 2, 3]);
    assert.equal(state.skills.length, 10);
    assert.equal(state.skills[0].member, 0);
    assert.equal(state.summons.length, 3);
    assert.deepEqual(state.omens, []);
  });

  it('主角不记玩家的昵称', () => {
    const { state } = start({ player: { param: [member('玩家的昵称', { leader: 1 }), member('術士')] } });
    assert.deepEqual(state.members.map(({ name }) => name), ['主角', '術士']);
    assert.ok(!JSON.stringify(state).includes('"玩家的昵称"'));
  });

  it('开场预兆在 status 里时也能读到', () => {
    const { state, appeared } = start({ status: { special_skill_indicate: [omen(['敵に30回ダメージ'])] } });
    assert.equal(state.omens[0].name, 'カタストロフィ');
    assert.equal(state.omens[0].targets, 'all');
    assert.equal(appeared.length, 1);
  });

  it('用技能后更新 CD、敌人 HP，并累计到预兆进度', () => {
    const { state } = start({ special_skill_indicate: [omen(['敵に30回ダメージ'])] });
    const scenario = [{ cmd: 'damage', to: 'boss', list: Array.from({ length: 5 }, () => hit(1, { hp: 599_000_000 })) }];
    const { state: after, outcome } = useSkill(state, 101, scenario, { recasts: { 101: 5 } });
    assert.equal(after.skills.find(({ abilityId }) => abilityId === '101').recast, 5);
    assert.equal(after.bosses[0].hp, 599_000_000);
    assert.equal(hits(after.omens[0].sinceShown), 5);
    assert.equal(after.omens[0].sinceShown.skillUse.total, 1);
    assert.equal(outcome.used.id, skillId(101));
    assert.equal(hits(state.omens[0].sinceShown), 0, '不修改旧状态');
  });

  it('回合推进时：未结算的预兆保留总进度、清空本回合进度', () => {
    const { state } = start({ special_skill_indicate: [omen(['敵に30回ダメージ'])] });
    const { state: after } = attackWith(state, [attack(0, 3), bossTurn], { turn: 6 });
    assert.equal(after.turn, 6);
    assert.equal(hits(after.omens[0].sinceShown), 3);
    assert.equal(hits(after.omens[0].thisTurn), 0);
  });

  it('解除和触发都会让预兆消失，并记录结局', () => {
    const { state } = start({ special_skill_indicate: [omen(['敵に3回ダメージ'])] });
    const done = attackWith(state, [attack(0, 3), { cmd: 'special_skill_interrupt', pos: 0 }, bossTurn], { turn: 6 });
    assert.deepEqual(done.state.omens, []);
    assert.equal(done.outcome.cancelled.length, 1);
    const failed = attackWith(state, [attack(0, 1), { cmd: 'super', pos: 0, list: [] }], { turn: 6 });
    assert.deepEqual(failed.state.omens, []);
    assert.equal(failed.outcome.fired.length, 1);
  });

  it('同名预兆再次出现时从零开始', () => {
    const { state } = start({ special_skill_indicate: [omen(['敵に30回ダメージ'])] });
    const { state: after, appeared } = attackWith(state, [attack(0, 3), { cmd: 'super', pos: 0 }], {
      turn: 6,
      omens: [omen(['敵に30回ダメージ'])],
    });
    assert.equal(hits(after.omens[0].sinceShown), 0);
    assert.equal(appeared.length, 1);
  });

  it('同一回合刷新页面，已累计的进度不丢', () => {
    const indicate = { special_skill_indicate: [omen(['敵に30回ダメージ'])] };
    const { state } = start(indicate);
    const { state: used } = useSkill(state, 101, [{ cmd: 'damage', to: 'boss', list: [hit(1), hit(1)] }]);
    const reload = (overrides) =>
      reduceBattle(used, { endpoint: 'start', request: null, response: startResponse({ ...indicate, ...overrides }) }).state;
    assert.equal(hits(reload().omens[0].sinceShown), 2);
    assert.equal(hits(reload({ raid_id: 90002 }).omens[0].sinceShown), 0);
  });

  it('奥义槽、死亡、复活、换人都跟着回放走', () => {
    const { state } = start();
    const scenario = [
      { cmd: 'recast', to: 'player', pos: 1, value: 100, max: 100 },
      { cmd: 'recast', to: 'boss', pos: 0, value: 2, max: 3 },
      { cmd: 'die', to: 'player', pos: 3 },
      { cmd: 'replace', to: 'player', pos: 3, npc: 4 },
      { cmd: 'recast', to: 'player', pos: 3, value: 55, max: 100 },
      { cmd: 'die', to: 'player', pos: 2 },
      { cmd: 'resurrection', to: 'player', pos: 2, index: 2, hp: 12_000 },
    ];
    const { state: after } = attackWith(state, scenario, { turn: 6 });
    assert.equal(after.members[1].charge, 100);
    assert.equal(after.bosses[0].ct, 1);
    assert.equal(after.members[3].alive, false);
    assert.deepEqual(after.formation, [0, 1, 2, 4]);
    assert.equal(after.members[4].charge, 55);
    assert.equal(after.members[2].alive, true);
  });

  it('CT 在接口里是倒着数的：刚放完特殊技是最大值，减到 1 就满了', () => {
    const { param } = startResponse().boss;
    const ctOf = (raw) => {
      const [{ ct, ctMax }] = start({ boss: { param: [{ ...param[0], ...raw }] } }).state.bosses;
      return [ct, ctMax];
    };
    assert.deepEqual(['3', '2', '1', '0'].map((recast) => ctOf({ recast, recastmax: '3' })), [[0, 2], [1, 2], [2, 2], [2, 2]]);
    assert.deepEqual(ctOf({ recast: '1', recastmax: '1' }), [0, 0], '每回合都放');
    assert.deepEqual(ctOf({ recast: undefined, recastmax: undefined }), [0, null], '没有 CT');

    const step = (entry) => attackWith(start().state, [entry]).state.bosses[0];
    assert.equal(step({ cmd: 'boss_gauge', pos: 0, hp: 1, recast: 3, recastmax: 3 }).ct, 0);
    assert.deepEqual([step({ cmd: 'boss_gauge', pos: 0, hp: 1 }).ct, step({ cmd: 'recast', to: 'boss', pos: 0, value: 3 }).ct], [2, 0], '没写的不变');
    assert.deepEqual(step({ cmd: 'recast', to: 'boss', pos: 0, value: 4, max: '6' }), { ...step({ cmd: 'x' }), ct: 2, ctMax: 5 }, '上限也会变');
  });

  it('「再攻击」记下要出手几次，状态没了就恢复', () => {
    const { state } = start();
    const say = (texts) => ({ cmd: 'message', data: { player: Object.fromEntries(texts.map((text, pos) => [pos, text ? [{ pos, type: 1, text, status: '6107' }] : []])) } });
    const has = (pos, ...ids) => ({ cmd: 'condition', to: 'player', pos, condition: { buff: ids.map((status) => ({ status })) } });
    const counts = ({ members }) => members.slice(0, 4).map(({ attackCount }) => attackCount);
    const both = [say(['再攻撃', '三回攻撃', '', 'Triple Strike']), has(1), has(0, '6107'), has(1, '1019', '6107'), has(2, '6107_1')];
    const strong = useSkill(state, 201, both).state;
    assert.deepEqual(counts(strong), [2, 3, 2, 1], '没看到提示按 2 次；有提示却没有这个状态不算');

    const reloaded = reduceBattle(strong, { endpoint: 'start', request: null, response: startResponse({ player: { param: [['6107'], ['6107'], [], []].map((ids, i) => member(`队员${i}`, { condition: { buff: ids.map((status) => ({ status })) } })) } }) }).state;
    assert.deepEqual(counts(reloaded), [2, 3, 1, 1], '刷新页面后还记得是几次');
    assert.deepEqual(counts(projectState(strong, 1)), [1, 1, 1, 1], '只管这一回合');
    assert.deepEqual(counts(attackWith(strong, [bossTurn, has(0), has(1), has(2)], { turn: 6 }).state), [1, 1, 1, 1]);
  });

  it('记下这回合每个技能用过几次，刷新页面不丢，到下一回合清空', () => {
    const strike = [{ cmd: 'damage', to: 'boss', list: [hit(1)] }];
    const [once, twice, refused] = [[101, strike], [101, strike], [102, []]].reduce((states, [id, scenario]) => [...states, useSkill(states.at(-1) ?? start().state, id, scenario).state], []);
    assert.deepEqual([once, twice, refused].map(({ usedThisTurn }) => usedThisTurn), [1, 2, 2].map((times) => ({ [skillId(101)]: times })), '没成功的不算');
    const reloaded = reduceBattle(refused, { endpoint: 'start', request: null, response: startResponse() }).state;
    assert.deepEqual(reloaded.usedThisTurn, { [skillId(101)]: 2 });
    assert.deepEqual(attackWith(reloaded, [attack(0, 1)], { turn: 6 }).state.usedThisTurn, {});
  });

  it('奥义开关与防御按玩家的操作更新', () => {
    const { state } = start();
    const locked = reduceBattle(state, { endpoint: 'special_skill_setting', request: { value: 1 }, response: {} }).state;
    assert.equal(locked.caLocked, true);
    const guard = { guard_status: { 1: { is_guard_status: 1, is_guard_unavailable: 0 } } };
    const guarded = reduceBattle(state, { endpoint: 'guard_setting', request: {}, response: guard }).state;
    assert.deepEqual(guarded.members.map(({ guarding }) => guarding).slice(0, 4), [false, true, false, false]);
  });

  it('战斗已经被别人打完时标记结束，这次操作不计入进度', () => {
    const texts = ['アビリティを3回使用'];
    const { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse({ special_skill_indicate: [omen(texts)] }) });
    const event = { endpoint: 'ability_result', request: { ability_id: '101' } };
    const used = reduceBattle(state, { ...event, response: abilityResponse([{ cmd: 'ability', to: 'player', pos: 0 }]) });
    assert.deepEqual([used.state.ended, used.state.omens[0].sinceShown.skillUse.total], [false, 1]);
    const late = reduceBattle(state, { ...event, response: { scenario: [{ cmd: 'finished' }] } });
    assert.deepEqual([late.state.ended, late.outcome, late.state.omens[0].sinceShown.skillUse.total], [true, null, 0]);
  });

  it('空白的条件文字当作没有', () => {
    const response = startResponse({ special_skill_indicate: [omen(['', '<br>', '敵に5回ダメージを与える'])] });
    const { state } = reduceBattle(null, { endpoint: 'start', request: null, response });
    assert.deepEqual(state.omens[0].texts, ['敵に5回ダメージを与える']);
  });

  it('没有开场数据时忽略后续结果，坏数据不会弄丢状态', () => {
    assert.equal(reduceBattle(null, { endpoint: 'ability_result', request: {}, response: {} }).state, null);
    const { state } = start();
    for (const response of [null, {}, { scenario: null, status: null }, { popup: { body: 'エラー' } }]) {
      const after = reduceBattle(state, { endpoint: 'normal_attack_result', request: null, response }).state;
      assert.equal(after.turn, 5);
      assert.equal(after.skills.length, 10);
    }
    assert.equal(reduceBattle(state, { endpoint: 'start', request: null, response: { redirect: '#x' } }).state, state);
  });
});

/** 敌人的一次普攻：[前排位置, 伤害, 打完剩下的 HP]，写几次就是打中几下。 */
const bossAttack = (...hits) => ({ cmd: 'attack', from: 'boss', pos: 0, damage: [hits.map(([pos, value, hp]) => ({ pos, value, hp, miss: value > 0 ? 0 : 1 }))] });
const bossSuper = (...hits) => ({ cmd: 'super', pos: 0, name: 'x', list: [{ damage: hits.map(([pos, value, hp]) => ({ pos, value, hp })) }] });

/** 记下来的敌人普攻，不分回合。 */
const hitsOn = ({ members }, index) => members[index].normalHits.flatMap(({ hits }) => hits);

describe('我方受到的伤害', () => {
  const hpOf = ({ members }) => members.slice(0, 4).map(({ hp }) => hp);

  it('HP 跟着回放更新：挨打、回复、倒下、复活', () => {
    const { state } = start();
    const scenario = [
      bossAttack([0, 5_000, 25_000], [1, 6_000, 24_000]),
      { cmd: 'heal', to: 'player', list: [{ pos: 0, value: 2_000, hp: 27_000 }] },
      { cmd: 'damage', to: 'player', list: [{ pos: 1, value: 1_000, hp: 23_000 }] },
      { cmd: 'die', to: 'player', pos: 2 },
      { cmd: 'hp', to: 'player', pos: 3, value: 12_345, max: 20_000 },
    ];
    const { state: after } = attackWith(state, scenario, { turn: 6 });
    assert.deepEqual([hpOf(after), after.members[3].hpMax], [[27_000, 23_000, 0, 12_345], 20_000]);
    const revived = attackWith(after, [{ cmd: 'resurrection', to: 'player', pos: 2, index: 2, hp: 9_000, hpmax: 30_000 }], { turn: 7 }).state;
    assert.equal(revived.members[2].hp, 9_000);
  });

  it('记住最近三个挨打的回合里，普攻每一下多少', () => {
    let { state } = start();
    for (const value of [1_000, 2_000, 3_000, 4_000]) {
      state = attackWith(state, [bossAttack([0, value, 20_000], [0, value + 1, 20_000], [1, 0, 30_000])], { turn: state.turn + 1 }).state;
    }
    assert.deepEqual(state.members[0].normalHits, [2_000, 3_000, 4_000].map((value, i) => ({ turn: 6 + i, hits: [value, value + 1] })));
    assert.deepEqual(state.members[1].normalHits, [], '打空的不算');
    const mine = attackWith(state, [attack(1, 3)], { turn: 10 }).state;
    assert.deepEqual(mine.members[1].normalHits, [], '自己打出的普攻不能当成敌人的');
  });

  it('防御时挨的不能用来估计敌人打多少', () => {
    const { state } = start({ player: { param: [member('剣士', { is_guard_status: 1 }), member('術士')] }, formation: ['0', '1'] });
    const { state: after } = attackWith(state, [bossAttack([0, 100, 29_900], [1, 5_000, 25_000])], { turn: 6 });
    assert.deepEqual([hitsOn(after, 0), hitsOn(after, 1), after.members[0].hp], [[], [5_000], 29_900]);
  });

  it('身上有减伤时，记的是减伤之前的伤害；被封顶的看不出来，不记', () => {
    const names = { 71: { name: '闇属性ダメージカット(50%)' }, 72: { detail: '闇属性ダメージの最大値を3,000に固定' } };
    const wearing = (status) => ({ condition: { buff: [{ status }], debuff: [], num: 0 } });
    const response = startResponse({
      special_skill_indicate: [omen(['敵に30回ダメージ'])],
      player: { param: [member('剣士', wearing('71')), member('術士', wearing('72')), member('歌姫')] },
      formation: ['0', '1', '2'],
    });
    const { state } = reduceBattle(null, { endpoint: 'start', request: null, response }, names);
    const hits = [[0, 2_000, 1], [1, 3_000, 1], [2, 4_000, 1]];
    const event = { endpoint: 'normal_attack_result', request: {}, response: abilityResponse([bossAttack(...hits), bossSuper(...hits)], { turn: 6 }) };
    const { state: after, outcome } = reduceBattle(state, event, names);
    assert.deepEqual([0, 1, 2].map((index) => hitsOn(after, index)), [[4_000], [], [4_000]]);
    assert.deepEqual(outcome.fired[0].taken, { average: 4_000, max: 4_000 });
  });

  it('没解掉的预兆记下实际打了多少，多段和附带的固定伤害算在一起', () => {
    const { state } = start({ special_skill_indicate: [omen(['敵に30回ダメージ'])] });
    const extra = { cmd: 'damage', to: 'player', list: [{ pos: 1, value: 6_000, hp: 0 }] };
    const poison = { cmd: 'damage', to: 'player', list: [{ pos: 0, value: 999, hp: 1 }] };
    const { outcome } = attackWith(state, [bossSuper([0, 4_000, 26_000], [0, 4_000, 22_000], [1, 10_000, 6_000]), extra, { cmd: 'turn', mode: 'player' }, poison], { turn: 6 });
    assert.deepEqual(outcome.fired[0].taken, { average: 12_000, max: 16_000 });
    assert.equal(attackWith(state, [{ cmd: 'super', pos: 0, list: [] }], { turn: 6 }).outcome.fired[0].taken, undefined);
  });
});

describe('这场战斗的经过', () => {
  const shown = { special_skill_indicate: [omen(['敵に3回ダメージ'])] };
  const interrupt = { cmd: 'special_skill_interrupt', pos: 0 };

  it('记住解除过的预兆；这回合刚解除的只记到回合结束', () => {
    const { state } = start(shown);
    const same = useSkill(state, 101, [interrupt]).state;
    assert.deepEqual([same.cleared, same.clearedThisTurn.map(({ name }) => name)], [['カタストロフィ'], ['カタストロフィ']]);
    const next = attackWith(same, [bossTurn], { turn: 6 }).state;
    assert.deepEqual([next.cleared, next.clearedThisTurn], [['カタストロフィ'], []]);
  });

  it('每回合记一次敌人的 HP，刷新页面不丢，换一场就清空', () => {
    const { state } = start();
    const next = attackWith(state, [{ cmd: 'damage', to: 'boss', list: [hit(1, { hp: 550_000_000 })] }, bossAttack([0, 3_000, 27_000]), bossTurn], { turn: 6 }).state;
    assert.deepEqual(next.trail, [{ turn: 5, hp: [60] }, { turn: 6, hp: [55] }]);
    const reload = (overrides) => reduceBattle(next, { endpoint: 'start', request: null, response: startResponse({ turn: 6, ...overrides }) }).state;
    assert.deepEqual([reload().trail.length, hitsOn(reload(), 0), reload().enemyTurns.length], [2, [3_000], 1]);
    const other = reload({ raid_id: 90002 });
    assert.deepEqual([other.trail.length, hitsOn(other, 0), other.enemyTurns], [1, [], []]);
  });

  it('记住上状态时跳出来的名字，刷新页面不丢', () => {
    const message = { cmd: 'message', data: { player: [[{ status: '10281', text: '無敵', type: 1 }]], boss: [[{ status: '7001', text: '防御DOWN', type: 2 }]] } };
    const { state } = useSkill(start().state, 101, [message]);
    assert.deepEqual([state.members[0].labels, state.bosses[0].labels], [{ 10281: '無敵' }, { 7001: '防御DOWN' }]);
    const reloaded = reduceBattle(state, { endpoint: 'start', request: null, response: startResponse() }).state;
    assert.deepEqual([reloaded.members[0].labels, reloaded.bosses[0].labels], [{ 10281: '無敵' }, { 7001: '防御DOWN' }]);
  });

  it('变换形态后名字跟着换', () => {
    const { state } = attackWith(start().state, [{ cmd: 'boss_gauge', pos: 0, name: { ja: '真の姿', en: 'True Form' }, hp: 1, hpmax: 2 }], { turn: 6 });
    assert.deepEqual([state.bosses[0].name, state.bosses[0].names, state.bosses[0].hpMax], ['真の姿', ['真の姿', 'True Form'], 2]);
  });
});

describe('身上的状态还剩几回合、打过去中没中', () => {
  const buff = (status, { ends, ...extra } = {}) => ({ status, ...(ends && { personal_buff_end_turn: String(ends) }), ...extra });
  const withBuffs = (...buffs) => {
    const { boss } = startResponse();
    return { boss: { ...boss, param: [{ ...boss.param[0], condition: { buff: buffs, debuff: [] } }] } };
  };
  const conditionOf = (buffs = [], debuffs = []) => ({ cmd: 'condition', to: 'boss', pos: 0, condition: { buff: buffs, debuff: debuffs } });
  const missed = (...values) => ({ ...attack(0, 1), damage: { 0: values.map((value) => hit(value, value ? {} : { miss: 1 })) } });

  it('敌人身上的：到第几回合、一直都在、能不能驱散；没再写的沿用之前知道的', () => {
    const { state } = start(withBuffs({ status: '1019_0_1000', is_unusable_harb: true }, { status: '1001', is_unusable_harb: false }));
    assert.deepEqual(state.bosses[0].marks, { '1019_0_1000': { isFixed: true }, 1001: { isFixed: false } });
    const after = attackWith(state, [conditionOf([buff('1019_0_1000', { ends: 10_000 }), buff('1001', { ends: 8 })])]).state;
    assert.deepEqual(after.bosses[0].marks, { '1019_0_1000': { isFixed: true, isLasting: true }, 1001: { isFixed: false, endsAt: 8 } });
    const later = attackWith(after, [conditionOf([buff('1019_0_1000'), buff('1001')])]).state;
    assert.deepEqual(later.bosses[0].marks, after.bosses[0].marks);
  });

  it('编号最后一位是剩几回合的，过了一回合还认得是同一个', () => {
    const { state } = start();
    const blind = (status, extra) => conditionOf([], [{ status, ...extra }]);
    const first = attackWith(state, [blind('1032_43', { personal_status: '1032_4', icon_add_turn_flag: '1', personal_debuff_end_turn: '8' })]).state;
    const second = attackWith(first, [blind('1032_42')]).state;
    assert.deepEqual(second.bosses[0].marks, { '1032_42': { family: '1032_4', endsAt: 8 } });
    assert.deepEqual(second.bosses[0].debuffs, ['1032_42']);
  });

  it('带着某个状态的时候打中几下、落空几下；敌人行动之后的不算；刷新页面不丢', () => {
    const { state } = start(withBuffs({ status: '1019_0_1000' }));
    const first = attackWith(state, [missed(100, 0, 0), chargeAttack(1, 500), bossTurn, missed(0, 0)]).state;
    const hitsSeen = { attack: [1, 2], ca: [1, 0], other: [0, 0] };
    assert.deepEqual([first.bosses[0].tests['1019_0_1000'], first.bosses[0].latest], [hitsSeen, hitsSeen]);

    const second = attackWith(first, [missed(0), conditionOf([]), missed(100)]).state;
    assert.deepEqual(second.bosses[0].tests['1019_0_1000'].attack, [1, 3], '状态没了以后打的不算在它头上');
    assert.deepEqual(second.bosses[0].latest.attack, [1, 1]);

    const reloaded = reduceBattle(second, { endpoint: 'start', request: null, response: startResponse() }).state;
    assert.deepEqual(reloaded.bosses[0].tests, second.bosses[0].tests);
    const another = reduceBattle(second, { endpoint: 'start', request: null, response: startResponse({ raid_id: 90002 }) }).state;
    assert.deepEqual([another.bosses[0].tests, another.bosses[0].latest], [{}, null]);
  });

  it('我方身上的：哪个技能给的，刷新页面不丢，没了就去掉', () => {
    const ability = abilities();
    ability[3].list[3] = skill(303, '追い風', '味方全体に追撃効果', 3, { gives: [['1383', '通常攻撃時に自属性の追加ダメージが発生する状態', '3ターン']] });
    const { state } = start({ ability });
    const status = { ability };
    const held = (...ids) => ({ cmd: 'condition', to: 'player', pos: 0, condition: { buff: ids.map((id) => ({ status: id })), debuff: [] } });
    const gained = useSkill(state, 303, [{ cmd: 'ability' }, { cmd: 'message', data: { player: { 0: [{ status: '1383', text: '追撃', type: 1 }] } } }, held('1383')], status).state;
    assert.deepEqual(gained.members[0].sources, { 1383: [{ by: '303:追い風', at: 5, turns: 3, count: 1, times: 1 }] });

    const reloaded = reduceBattle(gained, { endpoint: 'start', request: null, response: startResponse({ ability, player: { param: [member('剣士', { leader: 1, condition: { buff: [{ status: '1383' }], debuff: [] } }), member('術士')] } }) }).state;
    assert.deepEqual(reloaded.members[0].sources, gained.members[0].sources);
    assert.deepEqual(attackWith(gained, [held()], status).state.members[0].sources, {});
  });

  it('最近几轮普攻各连击几下；FC 槽的上限', () => {
    const { state } = start({ fatal_chain: { limit: 200 } });
    const after = attackWith(state, [attack(0, 3), attack(1, 2), { ...attack(0, 1), companion_weapon_flag: 1 }, bossTurn, attack(0, 1)]).state;
    assert.deepEqual(after.members.slice(0, 3).map(({ swings }) => swings), [[3], [2], []]);
    assert.deepEqual([after.chainLimit, attackWith(after, [], { fatal_chain: { limit: 100 } }).state.chainLimit], [200, 100]);
  });
});

describe('推算之后的局面', () => {
  const { state } = start({ summon_enable: 0, chain_burst_gauge: 100 });
  const recastOf = ({ skills }, wanted) => skills.find(({ abilityId }) => abilityId === wanted).recast;

  it('CD 按回合减少，召唤次数恢复', () => {
    const cooling = { ...state, skills: state.skills.map((skill) => ({ ...skill, recast: 3 })) };
    const later = projectState(cooling, 2);
    assert.ok(later.skills.every(({ recast }) => recast === 1));
    assert.ok(projectState(cooling, 5).skills.every(({ recast }) => recast === 0));
    assert.deepEqual([readySummons(cooling).length, readySummons(later).map(({ key }) => key)], [0, ['1', 'supporter']]);
    assert.equal(cooling.skills[0].recast, 3, '不改动原来的状态');
  });

  it('用过的支援召唤之后也不会再有', () => {
    const used = { ...state, summons: state.summons.map((summon) => ({ ...summon, recast: summon.key === 'supporter' ? null : summon.recast })) };
    assert.ok(!readySummons(projectState(used, 9)).some(({ key }) => key === 'supporter'));
  });

  it('在那之前会用掉的，从用掉的回合开始重新转 CD', () => {
    const spent = new Map([['skill:203', 2], [FATAL_CHAIN_KEY, 0]]);
    assert.equal(recastOf(projectState(state, 5, { spent }), '203'), 3, 'CD 6，第 2 回合用，过了 3 回合');
    assert.equal(isReady(projectState(state, 8, { spent }), 'skill:203'), true);
    assert.deepEqual([isReady(projectState(state, 1), FATAL_CHAIN_KEY), isReady(projectState(state, 1, { spent }), FATAL_CHAIN_KEY)], [true, false]);
  });

  it('奥义槽每回合涨一点；现在放掉的从零开始攒', () => {
    const charged = start({ player: { param: [member('剣士', { recast: '100' }), member('術士', { recast: '50' })] } }).state;
    const chargeOf = (turns, plans) => projectState(charged, turns, plans).members.map(({ charge }) => charge);
    assert.deepEqual([chargeOf(1), chargeOf(3)], [[100, 70], [100, 100]]);
    assert.deepEqual(chargeOf(2, { releaseNow: true }), [40, 90]);
  });
});

describe('可用判断', () => {
  it('CD 未到、被封印、不在前排、已死亡的技能不可用', () => {
    const { state } = start({
      player: {
        param: [
          member('剣士', { leader: 1, condition: { ability_available_list: { 1: false, 2: true, 3: true, 4: true } } }),
          member('術士', { alive: 0 }),
          member('歌姫'),
          member('盾騎士'),
        ],
      },
      formation: ['0', '1', '2'],
    });
    const ready = state.skills.filter((skill) => isSkillReady(state, skill)).map(({ abilityId }) => abilityId);
    assert.deepEqual(ready, ['102', '103', '301', '302']);
  });

  it('要先攒够什么才能用的技能，没攒够时不可用', () => {
    const ability = abilities();
    const [{ ...locked }] = ability[1].list[1];
    ability[1].list[1] = [{ ...locked, requirement_result_flag: false }];
    ability[1].list[2] = [{ ...ability[1].list[2][0], requirement_result_flag: true }];
    const { state } = start({ ability });
    const readyOf = (wanted) => isSkillReady(state, state.skills.find(({ abilityId }) => abilityId === wanted));
    assert.deepEqual(['101', '102', '103'].map(readyOf), [false, true, true]);
  });

  it('召唤看 CD、每回合次数和主角状态，用过的支援石不可用', () => {
    const { state } = start();
    assert.deepEqual(readySummons(state).map(({ key }) => key), ['1', 'supporter']);
    assert.deepEqual(readySummons({ ...state, summonEnabled: false }), []);
    const used = start({ supporter: { id: '1', name: 'x', recast: '' } }).state;
    assert.deepEqual(readySummons(used).map(({ key }) => key), ['1']);
    const sealed = member('剣士', { condition: { summon_available_flag: false } });
    assert.deepEqual(readySummons(start({ player: { param: [sealed] } }).state), []);
  });

  it('FC 槽满 100 才能放，没有 FC 槽的副本不可用', () => {
    assert.equal(isFatalChainReady(start({ chain_burst_gauge: 100 }).state), true);
    assert.equal(isFatalChainReady(start({ chain_burst_gauge: 99 }).state), false);
    assert.equal(isFatalChainReady(start({ chain_burst_gauge: undefined }).state), false);
  });
});
