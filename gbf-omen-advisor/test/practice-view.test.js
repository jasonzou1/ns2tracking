import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeMods } from '../src/core/practice/describe.js';
import { libraryFoes } from '../src/core/practice/foes.js';
import { previewAttack, previewSkills } from '../src/core/practice/hints.js';
import { describeFrames, summarize } from '../src/core/practice/log.js';
import { STATUS_BOOK } from '../src/core/practice/status-book.js';
import { thresholdsOf, viewBattle, viewMoves, viewStatus, viewTraits } from '../src/core/practice/view.js';
import { arena, omen, plainUnit } from './practice-arena.js';

const skill = (name, effects, rest) => ({ name, recast: 5, effects: [effects].flat(), ...rest });
const UNITS = [
  plainUnit('甲', { skills: [skill('五连斩', { type: 'damage', multiplier: 200, cap: 1e6, hits: 5 }), skill('治疗', { type: 'heal', target: 'ally', percent: 30 })] }),
  plainUnit('乙', { skills: [skill('鼓舞', [{ type: 'status', status: 'atkUp', target: 'party', value: 30, turns: 3 }, { type: 'note', text: '还有一段没模拟' }])] }),
  plainUnit('丙'),
  plainUnit('丁'),
];
const BOSS = {
  hp: 100_000,
  ct: 3,
  omens: [
    omen('烈焰', { type: 'hp', percents: [90] }, { cancel: [{ kind: 'hits', need: 12 }], hurt: [{ target: 'all', times: 3 }] }),
    omen('一击', { type: 'ct' }, { hurt: [{ target: 'single', amount: 3_000 }] }),
  ],
  marks: [{ name: '怒火', max: 3, perLevel: { attack: 10 } }],
  rules: [{ on: 'missed', omens: ['烈焰'], effects: [{ type: 'level', name: '怒火', amount: 1 }] }],
};
const start = () => arena({ units: UNITS, boss: BOSS });
const look = ({ setup, state }) => viewBattle(setup, state);

describe('练习场：战斗画面的内容', () => {
  it('预兆写清楚要做什么、做到哪了、不解会怎样', () => {
    const battle = start();
    assert.equal(look(battle).foes[0].omen, null);
    battle.skill(0).attack();
    const { omen: shown } = look(battle).foes[0];
    assert.deepEqual(
      { name: shown.name, conditions: shown.conditions, turnsLeft: shown.turnsLeft, outcome: shown.outcome },
      { name: '烈焰', conditions: [{ text: '命中 12 次', ratio: 0, progress: '0 / 12', isMet: false }], turnsLeft: 1, outcome: ['全体 3 倍'] },
    );
    // 没解掉，敌人的计数 +1，画面上能看到是什么意思。
    battle.attack();
    assert.deepEqual(look(battle).foes[0].marks.map(({ name, detail }) => [name, detail]), [['怒火', ['最多 3 级', '每级：攻击 +10%']]]);
  });

  it('技能写明效果、还要等几回合、要不要选人、哪些没模拟', () => {
    const battle = start().skill(0);
    const [first, second] = look(battle).front;
    assert.deepEqual(first.skills[0].lines, ['敌人：造成 5 次 200% 伤害（每次上限约 1,000,000）']);
    assert.equal(first.skills[0].reason, '还要等 5 回合');
    assert.deepEqual([first.skills[0].targets, first.skills[1].targets, first.skills[1].reason], [null, [0, 1, 2, 3], null]);
    assert.deepEqual([second.skills[0].lines, second.skills[0].unknown], [['我方全体：攻击 UP 30%，3 回合'], ['还有一段没模拟']]);
  });

  it('状态写出强度和剩余回合', () => {
    const [shown] = look(start().skill(1)).front[2].statuses;
    assert.equal(shown.detail, '攻击 UP 30%，还剩 3 回合');
    assert.equal(viewStatus(STATUS_BOOK, { id: 'elementCut', element: 'fire', value: 70, turns: null, uses: null }).name, '火属性减伤');
  });

  it('预兆一览：时机、解法、出现过几次、现在会不会出', () => {
    const { setup, state } = start().skill(0).attack();
    const moves = viewMoves(setup.foes[0], setup.statuses, state.foes[0]);
    assert.deepEqual(moves.map(({ name, when, cancel, seen, isPossible }) => [name, when, cancel, seen, isPossible]), [
      ['烈焰', ['HP 90%'], ['命中 12 次'], 1, false],
      ['一击', ['CT 满'], [], 0, true],
    ]);
    assert.deepEqual(viewTraits(setup.foes[0], setup.statuses).rules, ['没解掉「烈焰」时：「怒火」+1']);
    assert.deepEqual(thresholdsOf(setup.foes[0]), [{ percent: 90, text: 'HP 90%：烈焰' }]);
  });

  it('策略库里的每个 Boss 都能写成文字，没有漏掉的空格子', () => {
    for (const foe of libraryFoes().map(({ build }) => build())) {
      const texts = [...viewMoves(foe, STATUS_BOOK).flatMap(({ when, cancel, outcome }) => [...when, ...cancel, ...outcome]), ...viewTraits(foe, STATUS_BOOK).rules];
      for (const text of texts) assert.ok(text && !/undefined|NaN|\[object/.test(text), `${foe.name}：${text}`);
    }
  });

  it('数值的增减', () => assert.deepEqual(describeMods({ attack: -30, defense: 0 }), ['攻击 -30%']));
});

describe('练习场：战斗记录', () => {
  it('同一个目标身上的几下合成一句，几个人发生同样的事合成一行', () => {
    const { setup, frames } = start().skill(0);
    const [{ actor, title, lines }] = describeFrames(setup, frames);
    assert.deepEqual([actor, title, lines.length, lines[0].who], ['甲', '五连斩', 1, '木桩']);
    assert.match(lines[0].text, /^5 下共 1\d,\d{3}$/);
    const cheer = start().skill(1);
    assert.deepEqual(describeFrames(cheer.setup, cheer.frames)[0].lines, [
      { who: '全队', isFoe: false, text: '攻击 UP' },
      { who: '', isFoe: false, text: '没模拟：还有一段没模拟' },
    ]);
  });

  it('总结：每个人打了多少、预兆有没有解掉', () => {
    const { setup, state } = start().skill(0).attack(2);
    const { rows, total, omens } = summarize(setup, state);
    assert.equal(rows[0].name, '甲');
    assert.deepEqual(rows[0].parts.map(({ label }) => label), ['技能', '普攻']);
    assert.equal(rows.reduce((sum, row) => sum + row.total, 0), total);
    assert.equal(total, 100_000 - state.foes[0].hp);
    assert.deepEqual(omens, [{ turn: 2, name: '烈焰', isCancelled: false }]);
  });
});

describe('练习场：提示', () => {
  const ready = () => {
    const battle = start().skill(0).attack();
    battle.state.units[0].recasts[0] = 0;
    return battle;
  };

  it('试算不影响真正的战况', () => {
    const { setup, state } = ready();
    const before = structuredClone(state);
    previewSkills(setup, state);
    previewAttack(setup, state);
    assert.deepEqual(state, before);
  });

  it('算出每个技能能推进多少、现在攻击能不能解掉', () => {
    const { setup, state } = ready();
    assert.deepEqual(previewSkills(setup, state), [{ command: { type: 'skill', unit: 0, skill: 0 }, gains: [5], cancels: 0, text: '命中 +5', short: '+5', share: 5 / 12 }]);
    const { cancel, dealt, wins, units } = previewAttack(setup, state);
    assert.deepEqual([cancel, wins], [0, 0]);
    assert.ok(dealt > 5_500 && dealt < 6_500, String(dealt));
    assert.ok(units.every(({ lost, down }) => lost > 0.25 && lost < 0.35 && down === 0));
  });

  it('没有预兆时只算伤害', () => {
    const { setup, state } = start();
    assert.deepEqual(previewSkills(setup, state), []);
    assert.equal(previewAttack(setup, state).cancel, null);
  });
});
