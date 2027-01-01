import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { createLearned } from '../src/core/learner.js';
import { recordOmens } from '../src/core/omen-book.js';
import { evaluateOmen } from '../src/core/progress.js';
import { assess, decide, planAhead } from '../src/core/strategy.js';
import { upcomingOmens } from '../src/core/upcoming.js';
import { after, atTurn, charge, ctMax, debuffs, dispel, either, fixedToAll, hits, skills, toAll, wipe } from '../src/data/notation.js';
import { guideWith, member, omen, startResponse } from './fixtures.js';

const TURN = 5;
const HITS = '敵に30回ダメージを与える';
const DISPEL = '敵の強化効果を1つ消去';

const partyWith = (charges, extra = {}) => ({
  param: ['剣士', '術士', '歌姫', '盾騎士'].map((name, i) => member(name, { recast: String(charges[i]), leader: i === 0 ? 1 : 0, ...extra })),
});
/** 敌人普攻每人 1,000，HP 30,000：30 倍以上要防御，300 倍以上防御也没用。 */
const NORMAL_HIT = 1_000;

/**
 * 第 5 回合的局面。
 * @param {object[]} shown  正在显示的预兆：[名字, 条件文字...]
 * @param {object[]} omens  攻略里的条目
 */
function scene(shown, omens = [], { charges = [20, 20, 20, 20], player, book = {}, priorities = {}, comment = '', measured = true, ...overrides } = {}) {
  const response = startResponse({
    turn: TURN,
    special_skill_indicate: shown.map(([name, ...texts], i) =>
      omen(texts, { special_skill_name: name, special_skill_type: String(i), special_skill_comment: comment }),
    ),
    player: player ?? partyWith(charges),
    ...overrides,
  });
  const result = reduceBattle(null, { endpoint: 'start', request: null, response });
  const { state } = result;
  if (measured) for (const each of state.members) each.normalHits = [{ turn: TURN - 1, hits: [NORMAL_HIT] }];
  recordOmens(book, result, 1);
  const context = { state, learned: createLearned(), book, rules: {}, anyModes: {}, preferences: {}, priorities };
  const found = { guide: guideWith(omens), sameDifficulty: true };
  const assessed = state.omens.map((each) => assess(context, found, evaluateOmen(each, context)));
  const ahead = planAhead(context, upcomingOmens(context, [found], 1));
  return { context, found, omens: assessed, ahead, upcoming: ahead.flatMap((group) => group.omens), decide: () => decide(context, assessed, ahead) };
}
const keysOf = ({ solution }) => solution.plan.keys.toSorted();
const now = (zh, extra = {}) => ({ zh, when: ctMax(), cancel: [dispel()], hurt: [toAll(5)], ...extra });
const later = (zh, turn, extra = {}) => ({ zh, when: atTurn(turn), cancel: [dispel()], level: 'must', ...extra });

describe('给后面的预兆留技能', () => {
  it('次要的预兆扛得住时，不动用下个必解要的技能', () => {
    const { decide: run, upcoming } = scene([['A', DISPEL]], [now('A'), later('B', 6)]);
    assert.deepEqual(upcoming.find(({ guide }) => guide.zh === 'B').keep.map(({ key }) => key), ['skill:203']);
    const decision = run();
    assert.deepEqual([decision.action, decision.reason, keysOf(decision)], ['endure', 'reserved', ['skill:203']]);
    assert.deepEqual(decision.rivals.map(({ guide, turns }) => [guide.zh, turns]), [['B', 1]]);
  });

  it('不解会死人时，留着也得用', () => {
    const decision = scene([['A', DISPEL]], [now('A', { hurt: [fixedToAll(99_999)] }), later('B', 6)]).decide();
    assert.deepEqual([decision.action, keysOf(decision)], ['solve', ['skill:203']]);
    assert.deepEqual(decision.rivals.map(({ guide }) => guide.zh), ['B']);
  });

  it('到时候 CD 已经转好的不用留', () => {
    const decision = scene([['A', DISPEL]], [now('A'), later('B', TURN + 6)]).decide();
    assert.deepEqual([decision.action, keysOf(decision), decision.rivals], ['solve', ['skill:203'], []]);
  });

  it('同样重要的，先解眼前这个；有别的办法就不碰后面要用的', () => {
    const same = scene([['A', DISPEL]], [now('A', { level: 'must' }), later('B', 6)]).decide();
    assert.deepEqual([same.action, keysOf(same)], ['solve', ['skill:203']]);
    // 10 段的最省，但留给后面；五連斬加上普攻也够。
    const other = scene([['A', '敵に9回ダメージを与える']], [now('A', { cancel: [hits(9)], level: 'must' }), later('B', 6, { cancel: [hits(14)] })]).decide();
    assert.deepEqual([other.action, keysOf(other)], ['solve', ['skill:101']]);
  });

  it('不重要的预兆不占用技能', () => {
    const { decide: run, upcoming } = scene([['A', DISPEL]], [now('A'), later('B', 6, { level: 'optional' })]);
    assert.deepEqual(upcoming.find(({ guide }) => guide.zh === 'B').keep, []);
    assert.equal(run().action, 'solve');
  });

  it('前面的先挑，后面的只能用剩下的和转好的', () => {
    const { upcoming } = scene([], [later('B', 6), later('C', 8), later('D', 12)]);
    assert.deepEqual(upcoming.map(({ guide, verdict }) => [guide.zh, verdict]), [['B', 'ready'], ['C', 'unmeasured'], ['D', 'ready']]);
  });

  it('条件会随机换的，几种都要准备', () => {
    const [omenPlan] = scene([], [later('B', 6, { cancel: either([dispel()], [debuffs(2)]) })]).upcoming;
    assert.deepEqual([omenPlan.verdict, omenPlan.keep.map(({ key }) => key).toSorted()], ['ready', ['skill:201', 'skill:203']]);
    assert.equal(scene([], [later('B', 6, { cancel: either([dispel()], [debuffs(99)]) })]).upcoming[0].verdict, 'partial');
  });
});

describe('留奥义槽', () => {
  const full = { charges: [100, 100, 100, 100] };
  const chain = later('B', 6, { cancel: [charge(4)] });

  it('下回合要靠奥义解时，这回合关掉奥义', () => {
    const { decide: run, upcoming } = scene([['A', '敵に4回ダメージを与える']], [now('A', { cancel: [hits(4)] }), chain], full);
    assert.equal(upcoming.find(({ guide }) => guide.zh === 'B').needsCharge, true);
    const { solution, hold } = run();
    assert.deepEqual([solution.plan.caOn, hold.guide.zh], [false, 'B']);
  });

  it('这回合非靠奥义不可时照放', () => {
    const { solution, hold } = scene([['A', '奥義を4回発動']], [now('A', { cancel: [charge(4)] }), chain], full).decide();
    assert.deepEqual([solution.plan.caOn, hold.guide.zh], [true, 'B']);
  });

  it('隔得久、或者反正来得及攒的不用留', () => {
    assert.equal(scene([], [later('B', 11, { cancel: [charge(4)] })], full).upcoming[0].needsCharge, false);
    assert.equal(scene([], [later('B', 6, { cancel: [charge(4)] })], { charges: [80, 80, 80, 80] }).upcoming[0].needsCharge, false, '没满，放不了');
  });
});

describe('值不值得解', () => {
  const eightSkills = (level) => [now('A', { cancel: [skills(8)], level })];

  it('扛得住的时候，花费超过预算就扛；必解的不看花费', () => {
    const run = (level) => scene([['A', 'アビリティを8回使用する']], eightSkills(level)).decide();
    assert.deepEqual([run('should').action, run('should').reason], ['endure', 'expensive']);
    assert.deepEqual([run('must').action, keysOf(run('must')).length], ['solve', 8]);
    assert.ok(run('should').solution.plan, '仍然给出「还是想解」的做法');
  });

  it('顺手解的最多用一个技能；不用解的一个也不用', () => {
    const run = (level, count) => scene([['A', `アビリティを${count}回使用する`]], [now('A', { cancel: [skills(count)], level })]).decide().action;
    assert.deepEqual([run('optional', 1), run('optional', 3), run('skip', 1)], ['solve', 'endure', 'endure']);
    const attackOnly = scene([['A', '敵に4回ダメージを与える']], [now('A', { cancel: [hits(4)], level: 'skip' })]).decide();
    assert.deepEqual([attackOnly.action, keysOf(attackOnly)], ['solve', []], '直接攻击就解掉的当然解');
  });

  it('怎么都解不掉时，重要的说明还差多少，不重要的直接扛', () => {
    const run = (level) => scene([['A', '敵に500回ダメージを与える']], [now('A', { cancel: [hits(500)], level })]).decide();
    assert.deepEqual([run('must').action, run('must').solution.verdict], ['solve', 'impossible']);
    assert.deepEqual([run('optional').action, run('optional').reason], ['endure', 'level']);
  });

  it('同时出现几个时，不为次要的花技能', () => {
    const shown = [['A', DISPEL], ['B', 'アビリティを3回使用する']];
    const { targets, solution } = scene(shown, [now('A', { level: 'must' }), now('B', { cancel: [skills(3)], level: 'optional' })]).decide();
    assert.deepEqual([targets.map(({ zh }) => zh), solution.plan.keys], [['A'], ['skill:203']]);
  });
});

describe('分几回合解', () => {
  const trial = (extra) => [now('A', { cancel: [hits(60)], level: 'must', pace: 3, ...extra })];

  it('跨回合累计的，这回合只要完成一份', () => {
    const { action, pace, solution } = scene([['A', '敵に60回ダメージを与える']], trial()).decide();
    assert.deepEqual([action, pace, solution.conditions[0].remaining], ['spread', 3, 20]);
  });

  it('一回合就能便宜地解完时直接解', () => {
    assert.equal(scene([['A', '敵に14回ダメージを与える']], trial({ cancel: [hits(14)] })).decide().action, 'solve');
  });

  it('按建议的节奏推不动时放慢，放慢也不行才算解不掉', () => {
    const slow = scene([['A', '敵に120回ダメージを与える']], trial({ cancel: [hits(120)] })).decide();
    assert.deepEqual([slow.action, slow.pace, slow.solution.conditions[0].remaining], ['spread', 6, 20]);
    const hopeless = scene([['A', '敵に9999回ダメージを与える']], trial({ cancel: [hits(9999)] })).decide();
    assert.deepEqual([hopeless.action, hopeless.solution.verdict], ['solve', 'impossible']);
  });
});

describe('重要程度从哪来', () => {
  const levelOf = (...args) => scene(...args).omens.map(({ level, source }) => [level, source])[0];

  it('玩家的设置最优先，其次是攻略', () => {
    const guide = [now('A', { level: 'must' })];
    assert.deepEqual(levelOf([['A', DISPEL]], guide), ['must', 'guide']);
    const { priority } = scene([['A', DISPEL]], guide).omens[0];
    assert.deepEqual(levelOf([['A', DISPEL]], guide, { priorities: { [priority]: 'skip' } }), ['skip', 'player']);
  });

  it('攻略说可以扛，但现在防御也扛不住时改成建议解', () => {
    const guide = [now('A', { level: 'optional', hurt: [fixedToAll(25_000)] })];
    assert.deepEqual(levelOf([['A', DISPEL]], guide), ['optional', 'guide']);
    assert.deepEqual(levelOf([['A', DISPEL]], guide, { player: partyWith([20, 20, 20, 20], { hp: 20_000 }) }), ['should', 'danger']);
    assert.deepEqual(levelOf([['A', DISPEL]], [now('A', { level: 'optional', hurt: [wipe] })]), ['optional', 'guide'], '攻略已经权衡过的全灭技能不改');
  });

  it('攻略里没有的，看说明和以前挨打的记录', () => {
    const recorded = (average, max = average) => ({
      9999001: { at: 1, omens: { '0|X': { name: 'X', type: '0', texts: [HITS], cancelled: 0, fired: 1, at: 1, taken: [{ average, max }] } } },
    });
    const shown = [['X', HITS]];
    assert.deepEqual(levelOf(shown), ['should', 'default']);
    assert.deepEqual(levelOf(shown, [], { comment: '敵全体を即死させる' }), ['must', 'text']);
    assert.deepEqual(levelOf(shown, [], { book: recorded(5_000) }), ['optional', 'record'], '不疼');
    assert.deepEqual(levelOf(shown, [], { book: recorded(5_000), comment: 'アビリティ封印' }), ['should', 'effect'], '不疼但会封印技能');
    assert.deepEqual(levelOf(shown, [], { book: recorded(20_000) }), ['should', 'record'], '扛得住，但很疼');
    assert.deepEqual(levelOf(shown, [], { book: recorded(400_000) }), ['must', 'record'], '防御也会倒下');
  });

  it('游戏的说明写着伤害数字时，按数字判断，比攻略优先', () => {
    const comment = (effects) => ({ comment: `次の行動でXが発動する状態<br>効果：${effects}<br>解除条件：あと30回攻撃を命中させる` });
    const shown = [['X', HITS]];
    assert.deepEqual(levelOf(shown, [], comment('4キャラに火属性99,999ダメージ/虚脱効果')), ['must', 'comment']);
    assert.deepEqual(levelOf(shown, [], comment('4キャラに火属性9,999ダメージ')), ['optional', 'comment']);
    assert.deepEqual(levelOf(shown, [], comment('全体に火属性特大ダメージ')), ['should', 'default'], '没写数字');
    assert.deepEqual(levelOf(shown, [], comment('全体に火属性特大ダメージ/即死効果')), ['must', 'text']);
    const guide = [now('X', { level: null, hurt: [fixedToAll(1_000)] })];
    const hurtOf = (effects) => scene(shown, guide, comment(effects)).omens[0].hurt;
    assert.deepEqual(hurtOf('全体に火属性20,000ダメージ'), [{ ...fixedToAll(20_000), element: 1 }]);
    assert.deepEqual(hurtOf('全体に火属性特大ダメージ'), [fixedToAll(1_000)]);
  });

  it('连续出现的下一个预兆，也按它自己的重要程度安排', () => {
    const { upcoming } = scene([['A', DISPEL]], [now('A'), { zh: 'B', when: after('A'), cancel: [dispel()], level: 'must' }]);
    assert.deepEqual(upcoming.map(({ guide, turns, level }) => [guide.zh, turns, level]).filter(([zh]) => zh === 'B'), [['B', 1, 'must']]);
  });
});
