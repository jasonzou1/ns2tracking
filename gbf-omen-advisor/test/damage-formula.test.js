import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attenuate, CEILINGS, curveFor, CURVES, measuredCaps, softCap, unattenuate } from '../src/core/damage/curves.js';
import { chainDamage, hitBeforeCap, rawOf, strikeDamage } from '../src/core/damage/formula.js';
import { chargeStrike, normalStrike, reachOf, skillStrike } from '../src/core/damage/strikes.js';

const near = (actual, expected, tolerance = 0.5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应该约等于 ${expected}`);

describe('伤害衰减', () => {
  it('普攻：每一档的结果和两份公开的减衰表一致', () => {
    const table = [[300_000, 300_000], [400_000, 380_000], [500_000, 440_000], [600_000, 445_000], [700_000, 446_000]];
    for (const [raw, dealt] of table) near(attenuate(raw, CURVES.attack), dealt);
  });

  it('奥义和连锁的上限', () => {
    for (const [name, cap] of Object.entries({ chain2: 1_160_000, chain3: 1_410_000, chain4: 1_685_000 })) near(softCap(CURVES[name]), cap);
    assert.deepEqual(measuredCaps('ca'), [1_685_000, 2_020_000, 2_305_000, 2_420_000, 2_527_500, 2_900_000, 3_370_000]);
  });

  it('技能的上限从低到高排，没实测过的按最接近的一条缩放', () => {
    const caps = measuredCaps('skill');
    assert.deepEqual(caps, caps.toSorted((a, b) => a - b));
    assert.ok(caps.includes(635_000));
    for (const cap of [81_000, 90_000, 635_000, 3_000_000]) near(softCap(curveFor('skill', cap)), cap);
    assert.deepEqual(curveFor('ca', 1_685_000)[0], [1_500_000, 0.6]);
    // 90,000 离 81,000 和 104,000 一样远时也只会取其中一条，每一段保留的比例不变。
    const keeps = (cap) => curveFor('skill', cap).map(([, keep]) => keep);
    assert.deepEqual(keeps(84_000), keeps(81_000));
  });

  it('上限提升把开始打折的位置往上推', () => {
    assert.equal(attenuate(330_000, CURVES.attack, 0.1), 330_000);
    near(softCap(CURVES.attack, 0.2), 534_000);
  });

  it('由打出的伤害可以算回衰减之前', () => {
    for (const curve of [CURVES.attack, curveFor('skill', 104_000)]) {
      for (const raw of [0, 50_000, 320_000, 450_000, 580_000, 2_000_000]) near(unattenuate(attenuate(raw, curve, 0.1), curve, 0.1), raw, 1e-3);
    }
  });
});

describe('普攻、奥义、技能各套用哪些加成', () => {
  const bonuses = { cap: 10, attackCap: 5, caCap: 20, skillCap: 30, amplify: 10, attackAmplify: 20, supplement: 1_000, caSupplement: 50_000, skillSupplement: 7_000, caDamage: 50, skillDamage: 20 };
  const potency = { multiplier: 400, cap: 635_000 };

  it('普攻不吃奥义和技能的加成，各种与伤提升相加', () => {
    const { raw, capUp, amplify, supplement } = normalStrike(100_000, bonuses);
    assert.deepEqual([raw, capUp, amplify, supplement], [100_000, 15, 30, 1_000]);
  });

  it('奥义伤害和倍率相乘，技能伤害加在倍率上；上限和与伤加算各用各的', () => {
    const [ca, skill] = [chargeStrike(100_000, potency, bonuses), skillStrike(100_000, potency, bonuses)];
    assert.deepEqual([ca.raw, ca.capUp, ca.amplify, ca.supplement], [600_000, 30, 10, 51_000]);
    assert.deepEqual([skill.raw, skill.capUp, skill.amplify, skill.supplement], [420_000, 40, 10, 8_000]);
    near(softCap(skill.curve), 635_000);
  });

  it('到上限还差多少，把上限提升算在内', () => {
    near(reachOf(normalStrike(600_000, {})), 1, 1e-9);
    near(reachOf(normalStrike(600_000, { cap: 20 })), 1 / 1.2, 1e-9);
  });

  it('由打出的伤害反推衰减之前的数，三种都对得上，封了顶的也可以', () => {
    const foe = { ceiling: 'low', taken: 30 };
    const giant = { multiplier: 1_250, cap: 2_900_000 };
    for (const strike of [normalStrike(420_000, bonuses), chargeStrike(420_000, potency, bonuses), skillStrike(120_000, potency, bonuses, foe), chargeStrike(300_000, giant, { ...bonuses, amplify: 40 }, foe)]) {
      near(rawOf(strikeDamage(strike), strike) / strike.raw, 1, 1e-3);
    }
    assert.equal(rawOf(500, normalStrike(0, bonuses)), 0, '比与伤加算还少时当作 0');
  });
});

describe('单次伤害封顶', () => {
  // 衰减后 983 万，加上 10 万再乘 2，没有封顶时是 1986 万。
  const bonuses = { cap: 100, caCap: 100, amplify: 100, supplement: 100_000 };
  const hit = (ceiling, more = {}) => strikeDamage(chargeStrike(10_000_000, { multiplier: 1_250, cap: 2_900_000 }, { ...bonuses, ...more }, { ceiling }));

  it('分 660 万和 1310 万两种', () => {
    near(softCap(CEILINGS.low), 6_600_000);
    near(softCap(CEILINGS.high), 13_100_000);
  });

  it('与伤提升、与伤加算都算完之后才封；不知道有没有时不封', () => {
    assert.deepEqual(['none', undefined, 'high', 'low'].map((ceiling) => hit(ceiling)), [19_860_000, 19_860_000, 13_100_049, 6_600_119]);
  });

  it('特殊奥义上限只推封顶，没打到封顶就没有用', () => {
    // 1200 万、1400 万、1500 万三条线各乘 1.2。
    assert.equal(hit('high', { specialCaCap: 20 }), 15_720_019);
    assert.equal(hit('none', { specialCaCap: 20 }), 19_860_000);
  });

  it('普攻和技能也封，碰不到的不受影响', () => {
    for (const strikeOf of [(raw, foe) => normalStrike(raw, {}, foe), (raw, foe) => skillStrike(raw, { multiplier: 100, cap: 635_000 }, {}, foe)]) {
      assert.equal(strikeDamage(strikeOf(500_000, { ceiling: 'low' })), strikeDamage(strikeOf(500_000)));
      assert.ok(strikeDamage(strikeOf(2_000_000_000, { ceiling: 'low' })) < 6_601_000);
    }
  });
});

describe('伤害公式', () => {
  /** 打训练木人（防御值 10），属性不影响。 */
  const onDummy = (attack, bonuses) => hitBeforeCap({ attack, bonuses, matchup: 'even', defense: 10 });

  it('和游戏编成页显示的预测伤害核对过的算例', () => {
    // 武器攻刃 18%，神石加护合计 +300%。
    near(onDummy(36_951, { normal: 18 * 4 }), 6_357.12, 0.01);
    near(onDummy(41_222, { normal: 40 * 4, normalStamina: 9.56 * 4 }), 14_819.05, 0.05);
    near(onDummy(65_732, { normal: 180 * 4, normalStamina: 45.692 * 4 }), 152_431.18, 0.05);
  });

  // 公开算例：火属性主角打训练木人，带 25% 防御 DOWN；给出的范围是 142,542.6～157,547.1。
  const burning = { attack: 72_080, bonuses: { normal: 30, magna: 132, ex: 78.5, element: 140 }, matchup: 'strong', defense: 10, defenseDown: 25 };

  it('普攻算例：从攻击力算到最后的数字', () => {
    const raw = hitBeforeCap(burning);
    near(raw * 0.95, 142_542.6);
    near(raw * 1.05, 157_547.1);
    // 天司武器和召唤石合计与伤提升 33%，虚空杖与伤加算 3,000。
    const strike = { raw, curve: CURVES.attack, amplify: 33, supplement: 3_000 };
    assert.equal(strikeDamage(strike, 0.95), Math.ceil(142_542.612 * 1.33 + 3_000));
  });

  // 公开算例：防御值 11 的敌人，14 次伤害的技能；给出的单次最低伤害是 220,231。
  it('技能算例：上限提升、与伤加算和取整都对得上', () => {
    const distream = [[60_000, 0.5], [80_000, 0.3], [100_000, 0.05], [200_000, 0.01]];
    const strike = { raw: 145_260.4, curve: distream, capUp: 104, supplement: 86_400, supplementFirst: true };
    assert.equal(strikeDamage(strike), 220_231);
  });

  it('属性相性和属性攻击的加成相加', () => {
    const at = (matchup) => hitBeforeCap({ ...burning, matchup });
    near(at('strong') / at('even'), 2.9 / 2.4, 1e-9);
    near(at('weak') / at('even'), 2.15 / 2.4, 1e-9);
  });

  it('防御 DOWN 最多算到一半', () => {
    const at = (defenseDown) => hitBeforeCap({ ...burning, defenseDown });
    near(at(50) / at(0), 2, 1e-9);
    assert.equal(at(80), at(50));
  });

  it('敌人「受到的伤害增加」放大衰减之后的伤害，不放大与伤加算', () => {
    const strike = { raw: 100_000, curve: CURVES.attack, amplify: 10, taken: 20, supplement: 5_000 };
    assert.equal(strikeDamage(strike), 137_000);
    // 奥义和技能的与伤加算也吃与伤提升。
    assert.equal(strikeDamage({ ...strike, supplementFirst: true }), 137_500);
  });

  // 实战记录里量到的：追击每一下是本体（不含与伤加算）的百分之几，再加上全额的与伤加算。
  it('普攻的追击各打一下，每一下都加满与伤加算', () => {
    const strike = { raw: 100_000, curve: CURVES.attack, supplement: 5_000 };
    assert.equal(strikeDamage(strike), 105_000);
    assert.equal(strikeDamage({ ...strike, echoes: [20] }), 105_000 + 25_000);
    assert.equal(strikeDamage({ ...strike, echoes: [20, 30] }), 105_000 + 25_000 + 35_000);
  });

  it('奥义的追击是整个奥义伤害的百分之几，不再另加', () => {
    const strike = { raw: 1_000_000, curve: CURVES.attack, supplement: 50_000, supplementFirst: true };
    const main = strikeDamage(strike);
    assert.equal(strikeDamage({ ...strike, echoes: [20] }), main + Math.ceil(main / 5));
  });

  it('奥义连锁：按人数取不同的比例和上限', () => {
    assert.equal(chainDamage([1_000_000], 'strong'), 0);
    assert.equal(chainDamage([1_000_000, 1_000_000], 'even'), 500_000);
    // 300 万 × 1/3 × 1.5 = 150 万，衰减后是 125 万 + 20 万 × 0.6 + 5 万 × 0.3。
    assert.equal(chainDamage([1_000_000, 1_000_000, 1_000_000], 'strong'), 1_385_000);
    // 第 5 次奥义不计入。
    assert.equal(chainDamage([1e6, 1e6, 1e6, 1e6, 9e6], 'weak'), chainDamage([1e6, 1e6, 1e6, 1e6], 'weak'));
    assert.equal(chainDamage([1e6, 1e6], 'even', { damageUp: 20 }), 600_000);
    // 与伤加算在最后加，不受相性影响。
    assert.equal(chainDamage([1e6, 1e6], 'even', { damageUp: 20, supplement: 30_000 }), 630_000);
    assert.equal(chainDamage([1e6, 1e6], 'even', { damageUp: 20, taken: 50, supplement: 30_000, amplify: 50 }), 1_395_000);
  });
});
