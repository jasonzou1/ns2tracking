import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isFatalChainReady, isSkillReady, readySummons, reduceBattle } from '../src/core/battle-state.js';
import { measure } from '../src/core/contribution.js';
import { attack, abilityResponse, bossTurn, hit, member, omen, startResponse } from './fixtures.js';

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
      state.bosses.map(({ name, hp, ct, ctMax }) => ({ name, hp, ct, ctMax })),
      [{ name: '試練の竜', hp: 600_000_000, ct: 3, ctMax: 3 }],
    );
    assert.deepEqual(state.formation, [0, 1, 2, 3]);
    assert.equal(state.skills.length, 10);
    assert.equal(state.skills[0].member, 0);
    assert.equal(state.summons.length, 3);
    assert.deepEqual(state.omens, []);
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
    assert.equal(after.skills.find(({ id }) => id === '101').recast, 5);
    assert.equal(after.bosses[0].hp, 599_000_000);
    assert.equal(hits(after.omens[0].sinceShown), 5);
    assert.equal(after.omens[0].sinceShown.skillUse.total, 1);
    assert.equal(outcome.used.id, '101');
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
      { cmd: 'recast', to: 'boss', pos: 0, value: 1, max: 3 },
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
    const ready = state.skills.filter((skill) => isSkillReady(state, skill)).map(({ id }) => id);
    assert.deepEqual(ready, ['102', '103', '301', '302']);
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
