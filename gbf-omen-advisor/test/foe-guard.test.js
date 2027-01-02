import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accessTo, foeGuardsOf, missedLately, viewFoeGuards } from '../src/core/foe-guard.js';
import { gains, sealed } from '../src/data/notation.js';
import { abilities, attack, hit, omen, startResponse } from './fixtures.js';
import { createSession } from './session.js';

const NAMES = {
  1: { name: '無敵' },
  2: { name: '幻影(3回)' },
  3: { name: '回避率UP' },
  4: { name: 'カウンター' },
  5: { name: 'ディスペルガード' },
  6: { name: '火属性ダメージカット(70%)' },
  7: { name: '奥義ダメージ無効', detail: '奥義の被ダメージを無効化する状態' },
  8: { name: '攻撃UP' },
  9: { name: '無敵' },
};
const TURN = 5;
const none = { attack: [0, 0], ca: [0, 0], other: [0, 0] };
/** 带着这些状态的敌人；tests 是带着它的时候打中几下、落空几下。 */
const foe = (statuses, { marks = {}, tests = {}, latest = null, debuffs = [] } = {}) => ({
  statuses,
  debuffs,
  labels: {},
  marks,
  tests: Object.fromEntries(Object.entries(tests).map(([id, hits]) => [id, { ...none, ...hits }])),
  latest: latest && { ...none, ...latest },
});
const guardsOf = (boss) => foeGuardsOf(boss, NAMES, TURN);
const access = (boss, covers) => accessTo(boss, guardsOf(boss), covers);
const view = (boss, { dispellers = [], covers } = {}) => viewFoeGuards(boss, guardsOf(boss), dispellers, covers);
const lines = (...args) => view(...args).map(({ tone, name, time, text, removal }) => [tone, name, time, text, removal].filter(Boolean).join('|'));

describe('敌人身上挡我方的状态', () => {
  it('按要紧的程度排，别的增益、弱体不算', () => {
    const boss = foe(['8', '5', '4', '3', '1', '6'], { debuffs: [] });
    assert.deepEqual(guardsOf(boss).map(({ type }) => type), ['block', 'chance', 'hurt', 'weaken', 'dispel']);
    assert.deepEqual(guardsOf(foe(['1'], { debuffs: ['1'] })), []);
  });

  it('只对什么有效、挡几次、剩几回合、能不能驱散', () => {
    const [once] = guardsOf(foe(['2'], { marks: { 2: { isFixed: false } } }));
    assert.deepEqual([once.uses, once.turns, once.isRemovable, once.isLasting], [3, null, true, false]);
    const [timed] = guardsOf(foe(['1'], { marks: { 1: { endsAt: TURN + 2, isFixed: true } } }));
    assert.deepEqual([timed.uses, timed.turns, timed.isRemovable], [0, 2, false]);
    assert.deepEqual([guardsOf(foe(['7']))[0].scope, guardsOf(foe(['6']))[0].scope, guardsOf(foe(['1']))[0].scope], ['奥义', '火属性', '']);
  });
});

describe('打不打得进去', () => {
  it('没有这类状态、只挡奥义的，算打得进去', () => {
    assert.deepEqual([access(foe([])), access(foe(['8', '3'])), access(foe(['7']))], ['open', 'open', 'open']);
  });

  it('带着无敌还没打过：说不准；打中过就是打得进去，怎么打都空就是打不进去', () => {
    assert.equal(access(foe(['1'])), 'doubtful');
    assert.equal(access(foe(['1'], { tests: { 1: { attack: [1, 0] } } })), 'open');
    assert.equal(access(foe(['1'], { tests: { 1: { attack: [0, 2] } } })), 'doubtful', '一两下可能是碰巧');
    assert.equal(access(foe(['1'], { tests: { 1: { attack: [0, 2], other: [0, 1] } } })), 'shut');
  });

  it('一直都在的多半另有意思，没打过也先当作打得进去', () => {
    const marks = { 1: { isLasting: true } };
    assert.equal(access(foe(['1'], { marks })), 'open');
    assert.equal(access(foe(['1'], { marks, tests: { 1: { attack: [0, 5] } } })), 'shut');
  });

  it('认不出来的状态，也能从全部落空看出来', () => {
    const boss = foe([], { latest: { attack: [0, 4] } });
    assert.deepEqual([missedLately(boss), access(boss)], [4, 'shut']);
    assert.equal(missedLately(foe([], { latest: { attack: [1, 4] } })), 0);
    assert.match(lines(boss)[0], /^bad\|刚才 4 下全部落空/);
  });
});

describe('怎么写', () => {
  it('还没打过：按次数的先消掉，按回合的先试一下；能驱散时说用哪个技能', () => {
    assert.deepEqual(lines(foe(['2'], { marks: { 2: { isFixed: false } } }), { dispellers: ['「解呪」'] }), ['warn|幻影(3回)|挡 3 次|先用便宜的技能消掉，再放奥义|可以用「解呪」驱散']);
    assert.deepEqual(lines(foe(['1'], { marks: { 1: { endsAt: TURN + 1, isFixed: true } } })), ['warn|無敵|还剩 1 回合|打过去多半落空，先用便宜的技能试一下|驱散不掉']);
  });

  it('一直都在的不吓人，打过以后写结果', () => {
    const marks = { 1: { isLasting: true, isFixed: true } };
    assert.deepEqual(lines(foe(['1'], { marks })), ['muted|無敵|一直都在|还没打过。开场就有、一直都在的多半另有意思，先照常打']);
    assert.deepEqual(lines(foe(['1'], { marks, tests: { 1: { attack: [5, 1] } } })), ['muted|無敵|一直都在|实测打得进去，6 下中了 5 下']);
    assert.deepEqual(lines(foe(['1'], { marks, tests: { 1: { attack: [57, 3] } } })), ['muted|無敵|一直都在|实测打得进去，中了 95%']);
  });

  it('打不进去的、只有奥义打不中的', () => {
    assert.match(lines(foe(['1'], { tests: { 1: { attack: [0, 8] } } }))[0], /^bad\|無敵\|实测打不进去，8 下全部落空，奥义和攻击增益先留着/);
    assert.match(lines(foe(['1'], { tests: { 1: { attack: [8, 0], ca: [0, 2] } } }))[0], /^bad\|無敵\|实测奥义打不中，别的打得进去/);
  });

  it('不是无敌的，一句话说明白', () => {
    assert.deepEqual(lines(foe(['4', '6', '3'])), ['muted|回避率UP|有几率躲掉', 'muted|カウンター|打它会挨反击', 'muted|火属性ダメージカット(70%)|火属性伤害会变少']);
    assert.deepEqual(lines(foe(['3'], { tests: { 3: { attack: [6, 4] } } })), ['warn|回避率UP|实测10 下中了 6 下']);
  });
});

describe('预兆里的技能会让敌人打不进去', () => {
  const cover = (what, extra = {}) => ({ name: '白墙', cover: what, isFired: false, isCancellable: false, ...extra });

  it('发动后才得到的：这回合还打得进去，赶快用', () => {
    const covers = [cover(gains('无敌', 2))];
    assert.equal(access(foe([]), covers), 'open');
    assert.deepEqual(lines(foe([]), { covers }), ['warn|白墙|发动后敌人得到无敌 2 回合，奥义和攻击增益赶在这回合用']);
    assert.match(lines(foe([]), { covers: [cover(gains('幻影'), { isCancellable: true })] })[0], /没把握解掉的话，奥义和攻击增益赶在这回合用/);
  });

  it('预兆出来就不掉血的：这回合打不进去；发动完看还剩不剩回合', () => {
    assert.deepEqual([access(foe([]), [cover(sealed(1))]), access(foe([]), [cover(sealed(1), { isFired: true })]), access(foe([]), [cover(sealed(2), { isFired: true })])], ['shut', 'open', 'shut']);
    assert.deepEqual(lines(foe([]), { covers: [cover(sealed(1))] }), ['bad|白墙|这回合敌人不掉血，奥义和攻击增益先留着']);
    assert.deepEqual(lines(foe([]), { covers: [cover(sealed(1), { isFired: true })] }), []);
  });
});

describe('面板上', () => {
  const invincible = { buff: [{ status: '1028', is_unusable_harb: false }], debuff: [] };
  const withCondition = (condition) => {
    const { boss } = startResponse();
    return { boss: { ...boss, param: [{ ...boss.param[0], condition }] } };
  };
  const blank = { ...attack(0, 1), damage: { 0: [hit(0, { miss: 1 }), hit(0, { miss: 1 }), hit(0, { miss: 1 })] } };

  it('第一次遇到就认得；试过打不进去，攻击增益和奥义就先留着', () => {
    const session = createSession();
    const before = session.start(null, withCondition(invincible));
    assert.equal(before.bosses[0].guards[0].tone, 'warn');
    assert.match(before.bosses[0].guards[0].removal, /「解呪」驱散/);
    const verdictOf = (battle, name) => battle.buffs.find((buff) => buff.name === name)?.verdict;
    assert.equal(verdictOf(before, '集中'), 'wait');

    const after = session.attack([blank]);
    assert.deepEqual([after.bosses[0].guards[0].tone, after.attack.doubt], ['bad', '敌人现在打不进去，这是按打得进去算的。']);
    assert.match(after.buffs.find(({ name }) => name === '集中').lines[0].text, /敌人现在打不进去/);
  });

  it('靠命中解的预兆，提醒可能打了不算；靠弱体解的不用', () => {
    const notesFor = (text) => createSession().start(null, { ...withCondition(invincible), special_skill_indicate: [omen([text])] }).plan.notes.join('\n');
    assert.match(notesFor('あと20回攻撃を命中させる'), /敌人身上有无敌或回避，靠命中、伤害推进的条件可能打了不算/);
    assert.doesNotMatch(notesFor('あと1回弱体効果を付与する'), /无敌/);
  });

  it('游戏的说明里写着发动后会无敌，提前提醒', () => {
    const session = createSession();
    const comment = '次の行動で白壁が発動する状態\n効果：自身に無敵効果(2ターン)\n解除条件：あと20回攻撃を命中させる';
    const view = session.start(null, { special_skill_indicate: [omen(['あと20回攻撃を命中させる'], { special_skill_comment: comment })], ability: abilities() });
    assert.match(view.bosses[0].guards[0].text, /发动后敌人得到无敌 2 回合，没把握解掉的话/);
  });
});
