import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { forecastHurt, forecastNormalTurn, rawDamage } from '../src/core/incoming.js';
import { fixedRandom, fixedSingle, fixedToAll, harmless, maxHpToAll, currentHpToAll, pierce, random, single, toAll, wipe } from '../src/data/notation.js';

/** 某一回合里挨的普攻，每一下一个数。 */
const struck = (...hits) => [{ turn: 1, hits }];
const fighter = (index, extra = {}) => ({
  index,
  name: `队员${index}`,
  alive: true,
  hp: 30_000,
  hpMax: 40_000,
  normalHits: struck(3_000),
  guarding: false,
  canGuard: true,
  statuses: [],
  ...extra,
});
const stateOf = (...changes) => ({ formation: [0, 1, 2, 3], members: [0, 1, 2, 3].map((i) => fighter(i, changes[i])) });
const forecast = (hurt, { state = stateOf(), targets = 'all', taken } = {}) => forecastHurt(state, { targets, hurt: [hurt].flat(), taken });
const numbers = ({ members: [{ expected, worst, guarded, outcome }] }) => [expected, worst, guarded, outcome];

describe('预估受到的伤害', () => {
  it('倍数乘以自己挨过的普攻，防御只受一成', () => {
    assert.deepEqual(numbers(forecast(toAll(5))), [15_000, 15_000, 1_500, 'safe']);
    assert.deepEqual(numbers(forecast(toAll(20))), [60_000, 60_000, 6_000, 'guard']);
    assert.deepEqual(numbers(forecast(toAll(120))), [360_000, 360_000, 36_000, 'down']);
    assert.equal(forecast(toAll(5)).basis, 'estimate');
  });

  it('几次普攻取平均；自己没挨过时参考队友', () => {
    const state = stateOf({ normalHits: struck(2_000, 4_000) }, { normalHits: [] });
    assert.deepEqual(forecast(toAll(1), { state }).members.map(({ expected }) => expected), [3_000, 3_000, 3_000, 3_000]);
  });

  it('谁都没挨过普攻时，按倍数的算不出来，固定伤害照样能算', () => {
    const state = stateOf(...Array(4).fill({ normalHits: [] }));
    const unmeasured = forecast(toAll(5), { state });
    assert.deepEqual([unmeasured.basis, unmeasured.outcome, unmeasured.members[0].expected], ['unmeasured', 'unknown', null]);
    const fixed = forecast(fixedToAll(20_000), { state });
    assert.deepEqual([fixed.basis, ...numbers(fixed)], ['fixed', 20_000, 20_000, 20_000, 'safe']);
    assert.equal(forecast([fixedToAll(30_000), toAll(5)], { state }).outcome, 'down', '光是固定伤害就够打倒了');
  });

  it('固定伤害、按 HP 比例和无视防御的伤害，防御挡不住', () => {
    assert.deepEqual(numbers(forecast(fixedToAll(30_000))), [30_000, 30_000, 30_000, 'down']);
    assert.deepEqual(numbers(forecast(maxHpToAll(50))), [20_000, 20_000, 20_000, 'safe']);
    assert.deepEqual(numbers(forecast(currentHpToAll(99))), [29_700, 29_700, 29_700, 'safe']);
    assert.deepEqual(numbers(forecast(pierce(toAll(10)))), [30_000, 30_000, 30_000, 'down']);
  });

  it('随机多段按平均算，再留出运气不好的余量，最多也就是全中', () => {
    const [expected, worst] = numbers(forecast(random(8, 40)));
    assert.equal(expected, 30_000);
    assert.ok(worst > 60_000 && worst < 120_000, String(worst));
    assert.deepEqual(numbers(forecast(fixedRandom(1, 10_000))), [2_500, 10_000, 10_000, 'safe']);
  });

  it('全灭技能没有伤害也算倒下，主角除外的不算主角', () => {
    const killed = forecast(wipe);
    assert.deepEqual([killed.isKill, killed.outcome], [true, 'down']);
    const spared = forecast({ ...wipe, exceptLeader: true });
    assert.deepEqual(spared.members.map(({ outcome }) => outcome), ['safe', 'down', 'down', 'down']);
  });

  it('只算被点名的人，只打一个人的会说明', () => {
    assert.deepEqual(forecast(toAll(20), { targets: [1, 3] }).members.map(({ name }) => name), ['队员1', '队员3']);
    assert.equal(forecast(single(40)).picksSome, true);
    assert.equal(forecast(single(40), { targets: [2] }).picksSome, false, '已经知道打谁了');
  });

  it('倒下的人不算，已经在防御的算安全，不能防御的算会倒下', () => {
    const state = stateOf({ alive: false }, { guarding: true }, { canGuard: false });
    const { members, outcome } = forecast(toAll(20), { state });
    assert.deepEqual(members.map((member) => [member.name, member.outcome]), [['队员1', 'guard'], ['队员2', 'down'], ['队员3', 'guard']]);
    assert.equal(outcome, 'down');
    assert.equal(forecast(toAll(20), { state: stateOf(...Array(4).fill({ guarding: true })) }).outcome, 'safe');
  });

  it('以前挨过的话，用当时的伤害，不再按倍数算', () => {
    const taken = [{ average: 10_000, max: 14_000 }, { average: 20_000, max: 32_000 }];
    const recorded = forecast(toAll(120), { taken });
    assert.deepEqual([recorded.basis, ...numbers(recorded)], ['record', 15_000, 32_000, 3_200, 'guard']);
    assert.deepEqual(numbers(forecast([], { taken })), [15_000, 32_000, 3_200, 'guard'], '没有资料也能用');
    assert.deepEqual(numbers(forecast(fixedToAll(1), { taken })).slice(2), [32_000, 'down'], '固定伤害防御没用');
  });

  it('没有任何资料时不下结论；不打人的技能是安全的', () => {
    const unknown = forecast([]);
    assert.deepEqual([unknown.basis, unknown.outcome], ['unknown', 'unknown']);
    assert.deepEqual(numbers(forecast(harmless)), [0, 0, 0, 'safe']);
  });

  it('写明打几个人的，人数够了就不是只打其中几个', () => {
    assert.equal(forecast(fixedSingle(1_000, 4)).picksSome, false);
    assert.equal(forecast(fixedSingle(1_000, 2)).picksSome, true);
  });
});

describe('敌人的每一下有固定加上的一截', () => {
  /** 按攻击力算的部分浮动 ±5%，固定的部分不变。 */
  const mixed = (scaled, flat, count) => Array.from({ length: count }, (_, i) => Math.round(flat + scaled * (0.95 + (0.1 * (i + 0.5)) / count)));
  const withHits = (...hits) => stateOf(...Array(4).fill({ normalHits: struck(...hits) }));

  it('浮动小得反常时，预兆的倍数只乘按攻击力算的部分', () => {
    const [expected, worst] = numbers(forecast(toAll(30), { state: withHits(...mixed(500, 3_000, 6)) }));
    assert.ok(Math.abs(expected - 18_000) < 1_500, `${expected} 应该约等于 30 × 500 + 3000`);
    assert.ok(worst > expected && worst < 24_000, String(worst));
  });

  it('浮动正常、或者见过的不够多时，当作全部按攻击力算', () => {
    const plain = forecast(toAll(30), { state: withHits(...mixed(3_500, 0, 6)) });
    assert.ok(Math.abs(plain.members[0].expected - 105_000) < 200);
    const few = stateOf({ normalHits: struck(3_500, 3_501) }, { normalHits: [] }, { normalHits: [] }, { normalHits: [] });
    assert.equal(forecast(toAll(10), { state: few }).members[0].expected, 35_005);
  });

  it('近的回合够多就只看近的，敌人的攻击力变过也不影响', () => {
    const normalHits = [{ turn: 1, hits: [1_000, 1_001] }, { turn: 2, hits: mixed(3_500, 0, 6) }];
    const [expected] = numbers(forecast(toAll(10), { state: stateOf(...Array(4).fill({ normalHits })) }));
    assert.ok(Math.abs(expected - 35_000) < 100, String(expected));
  });
});

describe('敌人照常攻击时谁会倒下', () => {
  const NAMES = { dodge: { name: '完全回避' }, 1028: { name: '無敵' }, 10281: { name: '無敵' }, cut: { name: '全属性ダメージカット(50%)' }, cover: { name: 'かばう' } };
  const turnOf = (extra = {}) => ({ turn: 1, hits: 12, isAll: false, actions: 1, sureHit: false, end: {}, ...extra });
  const facing = (enemyTurn, ...changes) => ({ ...stateOf(...changes), bosses: [{ element: 1, alive: true }], enemyTurns: [turnOf(enemyTurn)] });
  const chances = (state) => forecastNormalTurn(state, NAMES).members.map(({ chance }) => Number(chance.toFixed(3)));

  it('没见过敌人普攻就不说', () => assert.equal(forecastNormalTurn({ ...facing(), enemyTurns: [] }, NAMES), null));

  it('随机打人时，按挨到几下的机会算，回合结束固定掉的血也算上', () => {
    // 12 下、每下 1/4 的机会打中他、每下 3,000：剩 9,000 要挨 3 下，剩 4,000 + 固定 5,000 也是。
    const state = facing({ end: { 1: 5_000, 2: 5_000 } }, { hp: 9_000 }, { hp: 14_000 }, { hp: 5_000 }, { hp: 41_000 });
    const atLeast3 = 1 - 0.75 ** 12 - 12 * 0.25 * 0.75 ** 11 - 66 * 0.25 ** 2 * 0.75 ** 10;
    assert.deepEqual(chances(state), [0.842, Number(atLeast3.toFixed(3)), 1, 0], '主角上次没掉固定的血，大家掉得一样多，所以也有他的份');
  });

  it('打全体的每一轮都会中', () => {
    assert.deepEqual(chances(facing({ hits: 2, isAll: true }, { hp: 6_000 }, { hp: 6_001 })), [1, 0, 0, 0]);
  });

  it('防御只受一成，减伤照算；有人援护时都由他挨', () => {
    const low = { hp: 3_000 };
    assert.deepEqual(chances(facing({ hits: 2, isAll: true }, { ...low, guarding: true }, { ...low, statuses: ['cut'] }, { hp: 3_001, statuses: ['cut'] })), [0, 1, 0, 0]);
    assert.deepEqual(chances(facing({ hits: 4 }, { hp: 12_000, statuses: ['cover'] }, { hp: 1 })), [1, 0, 0, 0]);
  });

  it('整回合的无敌全挡住；只有一次的挡得住一整次行动，敌人行动两次就剩一半', () => {
    const everyone = (statuses, turn) => chances(facing(turn, ...Array(4).fill({ hp: 1, statuses })))[0];
    assert.deepEqual([everyone(['1028'], { actions: 2 }), everyone(['10281']), everyone(['dodge'])], [0, 0, 0]);
    assert.equal(everyone(['10281'], { actions: 2 }), Number((1 - 0.75 ** 6).toFixed(3)));
  });

  it('知道他的攻击躲不掉，就不靠回避', () => {
    assert.ok(chances(facing({ sureHit: true }, { hp: 1, statuses: ['dodge'] }))[0] > 0.9);
    assert.equal(chances(facing({ sureHit: true }, { hp: 1, statuses: ['1028'] }))[0], 0, '无敌照样有用');
  });
});

describe('身上的无敌、减伤算进去', () => {
  const FIRE = 1;
  const NAMES = {
    dodge: { name: '完全回避' },
    once: { name: '無敵' },
    fireCut: { name: '火属性ダメージカット(70%)' },
    cut: { name: '全属性ダメージカット(50%)' },
    cap: { name: '護封', detail: '火属性ダメージの最大値を10000に固定' },
    cover: { name: 'かばう' },
    coverAll: { name: 'かばう', detail: '敵の攻撃を味方の代わりに受ける状態(全体攻撃含む)' },
    other: { name: '攻撃UP' },
  };
  /** 每个人身上有哪些状态，没写的人什么都没有。 */
  const wearing = (...statuses) => stateOf(...[0, 1, 2, 3].map((i) => ({ statuses: statuses[i] ?? [] })));
  const under = (state, hurt, options) => forecastHurt(state, { targets: 'all', hurt: [hurt].flat(), element: FIRE, names: NAMES, ...options }).members;
  const worst = (members) => members.map((member) => member.worst);

  it('减伤只减对应的属性；次数有限的无敌挡掉几下，单次上限封顶', () => {
    const state = wearing(['fireCut'], ['once'], ['cap'], ['other']);
    assert.deepEqual(worst(under(state, toAll(5))), [4_500, 0, 10_000, 15_000]);
    assert.deepEqual(worst(under(state, { ...toAll(5), element: 2 })), [15_000, 0, 15_000, 15_000]);
    assert.deepEqual(under(state, toAll(5)).map(({ shields }) => shields), [['火属性ダメージカット(70%)'], ['無敵'], ['護封'], []]);
    // 随机 12 次、每次 1 倍：平均每人 3 下，无敌只挡掉 1 下。
    const [, blocked, , plain] = under(state, random(12, 12));
    assert.deepEqual([blocked.expected, plain.expected], [6_000, 9_000]);
  });

  it('按 HP 比例、没写属性的固定伤害不受减伤影响，但无敌挡得住', () => {
    const state = wearing(['cut', 'fireCut'], ['once']);
    assert.deepEqual(worst(under(state, maxHpToAll(50))).slice(0, 2), [20_000, 0]);
    assert.deepEqual(worst(under(state, fixedToAll(20_000))).slice(0, 2), [20_000, 0]);
    assert.deepEqual(worst(under(state, { ...fixedToAll(20_000), element: FIRE }))[0], 0, '70% + 50% 全挡掉');
  });

  it('攻略写明无视减伤、不能回避的照样挨打；即死什么都挡不住', () => {
    const state = wearing(['cut'], ['dodge']);
    assert.deepEqual(worst(under(state, toAll(5))).slice(0, 2), [7_500, 0]);
    assert.deepEqual(worst(under(state, toAll(5), { ignoresCut: true, sureHit: true })).slice(0, 2), [15_000, 15_000]);
    assert.deepEqual(under(state, wipe).map(({ outcome, shields }) => [outcome, shields.length]).slice(0, 2), [['down', 0], ['down', 0]]);
  });

  it('有人援护时，指定目标的都由他挨；打全体的要看援护写没写包括全体', () => {
    assert.deepEqual(worst(under(wearing(['cover']), random(8, 8))), [24_000, 0, 0, 0]);
    assert.deepEqual(worst(under(wearing(['cover']), toAll(2))), [6_000, 6_000, 6_000, 6_000]);
    const covered = under(wearing(['coverAll', 'dodge']), toAll(2));
    assert.deepEqual(worst(covered), [0, 0, 0, 0]);
    assert.deepEqual(covered[1].shields, ['队员0援护']);
    assert.deepEqual(worst(under(wearing(['coverAll']), toAll(2))), [24_000, 0, 0, 0], '四个人的都由他挨');
  });

  it('以前挨过的按现在的减伤折算', () => {
    const taken = [{ average: 10_000, max: 20_000 }];
    const [reduced, , , plain] = under(wearing(['cut']), toAll(5), { taken });
    assert.deepEqual([reduced.worst, plain.worst], [10_000, 20_000]);
    const unknown = under(wearing(['cut'], ['dodge'], ['once']), [], { taken });
    assert.deepEqual(worst(unknown), [10_000, 0, 20_000, 20_000], '不知道打几下时，只挡一下的无敌不算');
  });

  it('不给状态字典就不看身上的状态', () => {
    assert.deepEqual(worst(under(wearing(['once']), toAll(5), { names: null })), [15_000, 15_000, 15_000, 15_000]);
  });

  it('实际挨到的伤害还原成减伤之前的，被封顶的、全挡掉的还原不了', () => {
    const wearer = (...statuses) => ({ statuses });
    assert.equal(Math.round(rawDamage(wearer('fireCut'), 3_000, FIRE, NAMES)), 10_000);
    assert.equal(rawDamage(wearer('fireCut'), 3_000, 2, NAMES), 3_000);
    assert.equal(rawDamage(wearer('cap'), 10_000, FIRE, NAMES), null);
    assert.equal(rawDamage(wearer('cap'), 9_000, FIRE, NAMES), 9_000);
  });
});
