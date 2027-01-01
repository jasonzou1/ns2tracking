import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chanceOf, createRandom, simulate, summarize } from '../src/core/damage/simulate.js';

const NO_EFFECT = { charge: { self: 0, party: 0 }, ta: null, instantCa: null };

/** 每次普攻固定 1 连 100，奥义 1,000。 */
const actor = (extra = {}) => ({
  charge: 0,
  chargeMax: 100,
  caCost: 100,
  caAllowed: true,
  attack: (_random, sureTa) => (sureTa ? { damage: 300, swings: 3 } : { damage: 100, swings: 1 }),
  ca: () => 1_000,
  ...extra,
});
const skill = (extra = {}) => ({ recast: 0, recastMax: 3, damage: () => 0, ...NO_EFFECT, ...extra });
const chain = (_random, chargeAttacks) => chargeAttacks.length * 10;
const moveOf = (cas, attacks, isTriple = false) => ({ cas, attacks, isTriple });
const totalsOf = (actors, options, extra) => simulate({ actors, chain, ...extra }, { runs: 1, ...options }).cumulative.map(([total]) => total);

describe('模拟引擎', () => {
  it('普攻攒奥义槽，攒满就放，放完清空', () => {
    // 80% 起步，每回合 +10%：第 3 回合放奥义，第 4 回合又是普攻。
    assert.deepEqual(totalsOf([actor({ charge: 80 })], { turns: 4 }), [100, 200, 1_200, 1_300]);
  });

  it('二连、三连多攒的槽', () => {
    const triple = actor({ attack: () => ({ damage: 1, swings: 3 }) });
    // 37 + 37 + 37 > 100：第 4 回合放奥义。
    assert.deepEqual(totalsOf([triple], { turns: 4 }), [1, 2, 3, 1_003]);
    const double = actor({ charge: 78, attack: () => ({ damage: 1, swings: 2 }) });
    assert.deepEqual(totalsOf([double], { turns: 2 }), [1, 1_001]);
  });

  it('100/90/80/70 正好四连，并触发奥义连锁', () => {
    const team = [100, 90, 80, 70].map((charge) => actor({ charge }));
    assert.deepEqual(totalsOf(team), [4_040]);
    assert.deepEqual(totalsOf([90, 90, 80, 70].map((charge) => actor({ charge }))), [400]);
  });

  it('关掉奥义、奥义被封时只普攻', () => {
    assert.deepEqual(totalsOf([actor({ charge: 100 })], { caOn: false }), [100]);
    assert.deepEqual(totalsOf([actor({ charge: 100, caAllowed: false })]), [100]);
  });

  it('技能转好就用，效果当回合生效', () => {
    const striker = actor({ skills: [skill({ damage: () => 50 })] });
    // CD 3：第 1、4 回合使用。
    assert.deepEqual(totalsOf([striker], { turns: 4 }), [150, 250, 350, 500]);
    const singer = actor({ skills: [skill({ charge: { self: 0, party: 30 } })] });
    assert.deepEqual(totalsOf([singer, actor({ charge: 70 })]), [1_100]);
    const hunter = actor({ skills: [skill({ ta: 'self' })] });
    assert.deepEqual(totalsOf([hunter, actor()]), [400]);
    const striker2 = actor({ skills: [skill({ instantCa: 'self' })] });
    assert.deepEqual(totalsOf([striker2, actor()]), [1_100]);
  });

  it('攻击前的行动和已经有的必定三连击只管第一回合', () => {
    const opener = (extra) => ({ damage: () => 5_000, owner: -1, ...NO_EFFECT, ...extra });
    assert.deepEqual(totalsOf([actor()], { turns: 2 }, { openers: [opener()] }), [5_100, 5_200]);
    assert.deepEqual(totalsOf([actor(), actor()], { turns: 2 }, { openers: [opener({ owner: 1, ta: 'self' })] }), [5_400, 5_600]);
    assert.deepEqual(totalsOf([actor({ sureTa: true })], { turns: 2 }), [300, 400]);
  });

  it('「再攻击」这回合出手几次：先放奥义再普攻，攒满了又能放', () => {
    assert.deepEqual(totalsOf([actor({ attackCount: 3 })], { turns: 2 }), [300, 400], '已经有的只管第一回合');
    const again = (reach, count = 2) => skill({ multiAttack: { reach, count } });
    assert.deepEqual(totalsOf([actor({ skills: [again('self')] }), actor()]), [300]);
    assert.deepEqual(totalsOf([actor({ skills: [again('others')] }), actor(), actor()]), [500]);
    assert.deepEqual(totalsOf([actor({ isLeader: true }), actor({ skills: [again('leader', 3), again('party')] })]), [500], '不叠加，取次数多的');
    assert.deepEqual(totalsOf([actor({ charge: 100, attackCount: 2 })], { turns: 1 }), [1_100]);
    assert.deepEqual(totalsOf([actor({ charge: 90, attackCount: 2 })], { turns: 1 }), [1_100], '第一次普攻攒满，第二次放奥义');
    const { moves } = simulate({ actors: [actor({ charge: 100, attackCount: 2 }), actor()], chain }, { runs: 1 });
    assert.deepEqual(moves, [moveOf(1, 1), moveOf(0, 1)]);
  });

  it('奥义槽攒到 200% 时，一次出手连放两次，也算连锁', () => {
    const full = (extra) => actor({ charge: 200, chargeMax: 200, ...extra });
    assert.deepEqual(totalsOf([full()], { turns: 2 }), [2_020, 2_120]);
    assert.deepEqual(totalsOf([full({ charge: 190 })], { turns: 1 }), [1_000], '不到 200% 只放一次');
    assert.deepEqual(totalsOf([full({ attackCount: 3 })], { turns: 1 }), [2_220], '后面两轮普攻');
    assert.deepEqual(totalsOf([full({ caCost: 200 })], { turns: 2 }), [1_000, 1_100], '要 200% 才能放的只放一次');
  });

  it('「奥义立刻可用」代替奥义槽，不扣', () => {
    const ready = { skills: [skill({ instantCa: 'self' })] };
    assert.deepEqual(totalsOf([actor({ charge: 50, ...ready })], { turns: 1 }), [1_000]);
    assert.deepEqual(totalsOf([actor({ charge: 100, attackCount: 2, ...ready })], { turns: 1 }), [2_020], '第二轮还能用奥义槽放');
  });

  it('奥义白送一次、不能普攻只管第一回合', () => {
    // 白送的那次不用奥义槽，也算进连锁；四次以上都一样。
    assert.deepEqual(totalsOf([actor({ charge: 100, repeats: 1 })], { turns: 2 }), [2_020, 2_120]);
    assert.deepEqual(totalsOf([actor({ charge: 200, chargeMax: 200, repeats: 1 })]), [3_030], '只送一次');
    assert.deepEqual(totalsOf([actor({ charge: 200, chargeMax: 200, repeats: Infinity })]), [4_040], '次次都送');
    const again = (reach) => actor({ charge: 100, skills: [skill({ caRepeat: reach })] });
    assert.deepEqual([totalsOf([again('self'), actor()]), totalsOf([again('others'), actor()])], [[2_120], [1_100]], '技能给的也只送一次');
    assert.deepEqual(totalsOf([actor({ canAttack: false })], { turns: 2 }), [0, 100]);
    assert.deepEqual(totalsOf([actor({ canAttack: false, charge: 100 })]), [1_000], '奥义照放');
  });

  it('有人放了奥义，其他人的奥义槽马上就涨；自己放过的不涨，涨得快的按自己的速度涨', () => {
    // 先普攻的人也会涨：第二回合凑满。
    const [first, second] = [actor({ charge: 80 }), actor({ charge: 100 })];
    assert.deepEqual(totalsOf([first, second], { turns: 2 }), [1_100, 2_200], '80 + 普攻 10 + 奥义 10');
    assert.deepEqual(totalsOf([actor({ charge: 100 }), actor({ charge: 85, chargeRate: 1.5 })]), [2_020], '85 + 15');
    assert.deepEqual(totalsOf([actor({ charge: 100 }), actor({ charge: 85 })]), [1_100]);
  });

  it('记下每个人打了多少、第一回合各做了什么', () => {
    const result = simulate({ actors: [actor({ charge: 100 }), actor({ sureTa: true }), actor()], chain }, { runs: 10 });
    assert.deepEqual(result.moves, [moveOf(1, 0), moveOf(0, 1, true), moveOf(0, 1)]);
    assert.deepEqual(result.actors, [
      { attack: 0, ca: 1_000, skill: 0 },
      { attack: 300, ca: 0, skill: 0 },
      { attack: 100, ca: 0, skill: 0 },
    ]);
  });

  it('同样的输入每次结果都一样，随机数分布均匀', () => {
    const noisy = actor({ attack: (random) => ({ damage: random() * 1_000, swings: 1 }) });
    const run = () => simulate({ actors: [noisy], chain }, { runs: 2_000 }).cumulative[0];
    assert.deepEqual(run(), run());
    const { low, average, high } = summarize(run());
    assert.ok(Math.abs(average - 500) < 20 && Math.abs(low - 100) < 20 && Math.abs(high - 900) < 20, `${low} ${average} ${high}`);
    assert.ok(Math.abs(chanceOf(run(), 750) - 0.25) < 0.03);
    const random = createRandom(7);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 10_000; i += 1) buckets[Math.floor(random() * 10)] += 1;
    assert.ok(buckets.every((count) => count > 880 && count < 1_120), buckets.join(' '));
  });
});
