import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildView } from '../src/core/advisor.js';
import { reduceBattle } from '../src/core/battle-state.js';
import { createLearned, learn } from '../src/core/learner.js';
import { recordOmens } from '../src/core/omen-book.js';
import { abilityResponse, attack, bossTurn, hit, member, omen, startResponse } from './fixtures.js';

/** 和后台一样的流水线，返回每一步之后面板看到的内容。 */
function createSession(settings = {}) {
  const context = { state: null, learned: createLearned(), book: {}, rules: {}, anyModes: {}, preferences: {}, ...settings };
  let now = 0;
  const step = (endpoint, request, response) => {
    now += 1;
    const result = reduceBattle(context.state, { endpoint, request, response });
    if (result.outcome) learn(context.learned, result.outcome, now);
    if (result.state) recordOmens(context.book, result, now);
    context.state = result.state;
    const view = buildView(context);
    assert.deepEqual(JSON.parse(JSON.stringify(view)), view, '面板内容必须能存进 storage');
    return view;
  };
  return {
    context,
    start: (texts, overrides) =>
      step('start', null, startResponse({ special_skill_indicate: texts ? [omen(texts)] : [], ...overrides })),
    skill: (id, scenario, status) => step('ability_result', { ability_id: String(id) }, abilityResponse(scenario, status)),
    attack: (scenario, status) => step('normal_attack_result', {}, abilityResponse(scenario, status)),
  };
}

const names = (view) => view.plan.steps.map(({ name }) => name);
const damage = (count, value = 100_000) => ({ cmd: 'damage', to: 'boss', list: Array.from({ length: count }, () => hit(value)) });
const dispel = { cmd: 'message', data: { boss: { 0: [{ pos: 0, text: '強化効果無効化', dispel: 1 }] } } };

describe('面板内容', () => {
  it('没有战斗数据时等待', () => {
    assert.deepEqual(buildView({ state: null }), { phase: 'waiting' });
  });

  it('按「驱散 → 伤害 → 攻击」排好步骤，每做一步就更新', () => {
    const session = createSession();
    const texts = ['敵に14回ダメージを与える', '敵の強化効果を1つ消去'];
    const first = session.start(texts);
    assert.equal(first.plan.verdict, 'safe');
    assert.deepEqual(names(first), ['解呪', '乱れ雪', '攻击']);
    assert.deepEqual(first.plan.steps[0].gains, ['驱散强化 +1']);

    const second = session.skill(203, [dispel], { recasts: { 203: 6 } });
    assert.deepEqual(names(second), ['乱れ雪', '攻击']);
    assert.deepEqual(second.omens[0].goals.map(({ met }) => met), [false, true]);

    const third = session.skill(102, [damage(10)], { recasts: { 203: 6, 102: 8 } });
    assert.equal(third.plan.headline, '直接攻击就能解除');
    assert.equal(third.omens[0].goals[0].alternatives[0].done, '10');
  });

  it('技能就能满足条件时，提示攻击前已完成', () => {
    const view = createSession().start(['敵の強化効果を1つ消去']);
    assert.deepEqual(names(view), ['解呪', '条件已满足，照常攻击']);
  });

  it('需要切换奥义开关时写进步骤', () => {
    const charged = { player: { param: [100, 0, 0, 0].map((charge, i) => member(`队员${i}`, { recast: String(charge) })) } };
    const view = createSession().start(['トリプルアタックを1回発動'], charged);
    assert.deepEqual(names(view), ['集中', '关闭奥义', '攻击']);
    assert.ok(view.plan.steps.at(-1).gains.includes('队员0三连击'));
  });

  it('解不掉时给出承受攻击的手段，只列被点名的角色', () => {
    const session = createSession();
    const view = session.start(null, {
      special_skill_indicate: [omen(['敵に500回ダメージを与える'], { is_target_all: false, target_character_pos: [1, 3] })],
    });
    assert.equal(view.plan.verdict, 'impossible');
    assert.deepEqual(view.plan.steps, []);
    assert.deepEqual(view.plan.mitigation, {
      skills: [{ actor: '盾騎士', name: '城壁', labels: ['减伤'] }],
      guards: ['術士', '盾騎士'],
    });
    assert.equal(view.omens[0].targets, '術士、盾騎士');
  });

  it('没有实战数据时说明是估计，打过之后按实际算', () => {
    assert.equal(createSession().start(['敵に合計200万ダメージを与える']).plan.verdict, 'guess');
    assert.equal(createSession().start(['敵に4回ダメージを与える']).plan.verdict, 'safe', '普攻每人至少打一次');

    const session = createSession();
    const texts = ['敵に合計3000万ダメージを与える'];
    const guess = session.start(texts);
    assert.equal(guess.plan.verdict, 'impossible');
    assert.ok(guess.plan.notes.some((note) => note.includes('还缺你队伍的实战数据')));

    const strong = [0, 1, 2, 3].map((pos) => attack(pos, 3, 2, 2_000_000));
    const learned = session.attack([...strong, { cmd: 'super', pos: 0 }, bossTurn], { turn: 6, omens: [omen(texts)] });
    assert.equal(learned.plan.headline, '直接攻击就能解除');
    assert.equal(learned.plan.forecast[0].expected, '4800 万');
    assert.deepEqual(learned.plan.notes, []);
  });

  it('认不出的条件请玩家指定，指定后立刻可用', () => {
    const session = createSession();
    const view = session.start(['星の力を3つ集める']);
    assert.equal(view.plan.verdict, 'unknown');
    const [{ key, numbers, known }] = view.omens[0].goals;
    assert.deepEqual([numbers, known], [[3], false]);

    session.context.rules[key] = { condition: { kind: 'skillUse' }, numberIndex: 0 };
    const mapped = buildView(session.context);
    assert.equal(mapped.plan.verdict, 'safe');
    assert.equal(mapped.omens[0].goals[0].manual, true);
  });

  it('可以跨回合累计的条件，解不掉时会提醒', () => {
    const view = createSession().start(['6ターン以内にトリプルアタック18回']);
    assert.ok(view.plan.notes.some((note) => note.includes('限时 6 回合')));
  });

  it('战斗结束后不再给建议', () => {
    const session = createSession();
    session.start(['敵の強化効果を1つ消去']);
    const late = session.skill(203, [{ cmd: 'finished' }]);
    assert.deepEqual([late.phase, late.plan, late.omens, late.known], ['ended', null, [], []]);
    assert.equal(session.start(null, { raid_id: 90002 }).phase, 'battle', '下一场照常');
  });

  it('没有预兆时，提示为见过的预兆留技能', () => {
    const session = createSession();
    session.start(['敵の強化効果を1つ消去']);
    const quiet = session.attack([attack(0, 1), { cmd: 'super', pos: 0 }, bossTurn], { turn: 6, omens: [] });
    assert.deepEqual(quiet.resolved, [{ name: 'カタストロフィ', result: 'fired' }]);
    assert.equal(quiet.plan, null);
    const [known] = quiet.known;
    assert.deepEqual([known.name, known.cancelled, known.fired], ['カタストロフィ', 0, 1]);
    assert.deepEqual(known.keep, [{ actor: '術士', name: '解呪' }]);

    const next = session.start(null, { raid_id: 90002, turn: 1 });
    assert.equal(next.known.length, 1, '换一场打同一个敌人仍然记得');
  });

  it('离下一个预兆还远、CD 转得过来的技能不用留', () => {
    const session = createSession();
    const boss = (ct) => {
      const { boss: raw } = startResponse();
      return { boss: { ...raw, param: [{ ...raw.param[0], recast: String(ct), recastmax: '7' }] } };
    };
    session.start(['敵の強化効果を1つ消去'], boss(7));
    assert.equal(session.start(null, { ...boss(6), raid_id: 2 }).known[0].keep.length, 1, '下回合就可能要用');
    assert.equal(session.start(null, { ...boss(1), raid_id: 3 }).known[0].keep.length, 0, '6 回合后才来，CD 6 转得好');
  });
});
