import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findPlan } from '../src/core/practice/plan.js';
import { describeCommand, describeScript, logOf, openSession, replay, summarizeReplays } from '../src/core/practice/session.js';
import { arena, omen, plainUnit } from './practice-arena.js';

const hits = (count, rest) => ({ type: 'damage', multiplier: 100, cap: 1e6, hits: count, ...rest });
const skill = (name, effects, rest) => ({ name, recast: 5, effects: [effects].flat(), ...rest });
const OPENING = { type: 'turn', turn: 1 };
const needs = (need, rest) => omen('大招', OPENING, { cancel: [{ kind: 'hits', need }], hurt: [{ target: 'all', times: 5 }], ...rest });
const SUMMON = { id: 'stone', name: '石头', element: 'water', attack: 0, hp: 0, call: { name: '落石', recast: 9, effects: [hits(1)] } };

/* ---------- 一局 ---------- */

const UNITS = [
  plainUnit('甲', { skills: [skill('五连斩', hits(5)), skill('治疗', { type: 'heal', target: 'ally', percent: 30 })] }),
  plainUnit('乙', {
    skills: [{ name: '变招', recast: 3, effects: [], choices: [{ name: '攻', effects: [hits(2)] }, { name: '守', effects: [{ type: 'status', status: 'defUp', target: 'self', value: 20, turns: 3 }] }] }],
  }),
  plainUnit('丙'),
  plainUnit('丁'),
];
const open = (parts = {}) => openSession(arena({ units: UNITS, summons: [SUMMON], ...parts }).setup, 5);
const slash = { type: 'skill', unit: 0, skill: 0 };
const ATTACK = { type: 'attack' };

describe('一局练习', () => {
  it('一步一步操作，撤销回到上一步', () => {
    const session = open();
    const before = session.state;
    const step = session.act(slash);
    assert.deepEqual([step.command, step.turn, session.steps.length], [slash, 1, 2]);
    assert.notEqual(session.state, before);
    session.undo();
    session.undo();
    assert.equal(session.state, before);
    assert.equal(session.steps.length, 1);
  });

  it('回到某个回合刚开始的时候', () => {
    const session = open();
    for (const command of [slash, ATTACK, ATTACK, { type: 'skill', unit: 1, skill: 0, choice: 0 }]) session.act(command);
    assert.equal(session.state.turn, 3);
    session.backTo(2);
    assert.deepEqual([session.state.turn, session.steps.length, session.steps.at(-1).command], [2, 3, ATTACK]);
    session.backTo(1);
    assert.equal(session.steps.length, 1);
  });

  it('同一步的记录只写一次', () => {
    const session = open();
    const step = session.act(slash);
    assert.equal(logOf(session.setup, step), logOf(session.setup, step));
    assert.equal(logOf(session.setup, step)[0].title, '五连斩');
  });
});

describe('操作顺序', () => {
  it('每种操作都能写成几个字', () => {
    const { setup } = open();
    const texts = [
      slash,
      { type: 'skill', unit: 0, skill: 1, to: 2 },
      { type: 'skill', unit: 1, skill: 0, choice: 1 },
      { type: 'summon', index: 0 },
      { type: 'fatalChain' },
      { type: 'potion', kind: 'green', to: 3 },
      { type: 'potion', kind: 'blue' },
      { type: 'guard', unit: null, on: true },
      { type: 'guard', unit: 1, on: false },
      { type: 'caOn', on: false },
      { type: 'target', foe: 0 },
      ATTACK,
      { type: 'revive' },
    ].map((command) => describeCommand(setup, command));
    assert.deepEqual(texts, ['甲「五连斩」', '甲「治疗」（给丙）', '乙「变招：守」', '召唤「石头」', 'FC', '绿药水（给丁）', '蓝药水', '全员防御', '乙取消防御', '关闭奥义', '瞄准木桩', '攻击', '全员复活']);
  });

  it('一回合一行；只有练习里才能做的不写', () => {
    const session = open({ boss: { omens: [omen('大招', { type: 'turn', turn: 9 })] } });
    for (const command of [slash, { type: 'summon', index: 0 }, ATTACK, { type: 'call', foe: 0, move: 0 }, ATTACK]) session.act(command);
    assert.equal(describeScript(session.setup, session.steps), '第 1 回合：甲「五连斩」 → 召唤「石头」 → 攻击\n第 2 回合：攻击');
  });
});

describe('换运气再打几次', () => {
  it('照同样的顺序打，合计每个预兆解掉几次', () => {
    const { setup } = open({ boss: { omens: [needs(9)] } });
    // 五连斩 5 下，四个人普攻 4 下，正好 9 下。
    const good = Array.from({ length: 10 }, (_, seed) => replay(setup, [slash, ATTACK], seed));
    const bad = Array.from({ length: 10 }, (_, seed) => replay(setup, [ATTACK], seed));
    assert.deepEqual(summarizeReplays(setup, [...good, ...bad]), { times: 20, won: 0, lost: 0, fallen: 0, omens: [{ turn: 1, name: '大招', times: 20, cancelled: 10 }] });
  });

  it('这次不能用的跳过；分出胜负就停', () => {
    const { setup } = open({ boss: { hp: 10_000 } });
    const { phase, turn } = replay(setup, [slash, slash, ...Array(30).fill(ATTACK)], 3);
    assert.equal(phase, 'won');
    assert.ok(turn < 30);
  });
});

/* ---------- 最省的办法 ---------- */

describe('解掉预兆最省的办法', () => {
  const plan = (parts) => {
    const { setup, state } = arena(parts);
    return findPlan(setup, state).then((found) => found && { ...found, names: found.commands.map((command) => describeCommand(setup, command)) });
  };

  it('直接攻击就够的，不用技能', async () => {
    assert.deepEqual(await plan({ units: UNITS, boss: { omens: [needs(4)] } }), { commands: [], chance: 1, names: [] });
  });

  it('没有能解的预兆时不用算', async () => {
    assert.equal(await plan({ units: UNITS }), null);
    assert.equal(await plan({ units: UNITS, boss: { omens: [omen('躲不掉', OPENING)] } }), null);
  });

  it('够用的组合里挑用得最少的，间隔短的优先', async () => {
    const units = [
      plainUnit('甲', { skills: [skill('长间隔', hits(6), { recast: 12 }), skill('短间隔', hits(6), { recast: 3 })] }),
      plainUnit('乙', { skills: [skill('三下', hits(3)), skill('也是三下', hits(3))] }),
      plainUnit('丙'),
      plainUnit('丁'),
    ];
    const { names, chance } = await plan({ units, boss: { omens: [needs(10)] } });
    assert.deepEqual([names, chance], [['甲「短间隔」'], 1]);
  });

  it('攻击时才看得出作用的技能也算进去，先强化再打', async () => {
    const units = [
      plainUnit('甲', { skills: [skill('打四下', hits(4)), skill('全员三连', { type: 'status', status: 'sureTa', target: 'party', turns: 1 }, { type: 'buff' })] }),
      plainUnit('乙'),
      plainUnit('丙'),
      plainUnit('丁'),
    ];
    assert.deepEqual((await plan({ units, boss: { omens: [needs(12)] } })).names, ['甲「全员三连」']);
    assert.deepEqual((await plan({ units, boss: { omens: [needs(16)] } })).names, ['甲「全员三连」', '甲「打四下」']);
  });

  it('要选队员的，挑给谁最有用', async () => {
    const units = [
      plainUnit('甲', { skills: [skill('给谁奥义', { type: 'charge', target: 'ally', amount: 50 }, { type: 'buff' })] }),
      plainUnit('乙'),
      plainUnit('丙', { ca: { name: '奥义', multiplier: 450, cap: 1e6, effects: [hits(3)] } }),
      plainUnit('丁'),
    ];
    const { names, chance } = await plan({ units, options: { startCharge: 50 }, boss: { omens: [omen('大招', OPENING, { cancel: [{ kind: 'caCount', need: 1 }] })] } });
    assert.match(names[0], /^甲「给谁奥义」（给.）$/);
    assert.equal(chance, 1);
  });

  it('怎么都不够的时候，说明把握有多大', async () => {
    assert.equal((await plan({ units: UNITS, boss: { omens: [needs(99)] } })).chance, 0);
  });

  it('不用再算的时候马上停', async () => {
    const { setup, state } = arena({ units: UNITS, boss: { omens: [needs(99)] } });
    let asked = 0;
    assert.equal(await findPlan(setup, state, async () => ((asked += 1), false)), null);
    assert.equal(asked, 1);
  });
});
