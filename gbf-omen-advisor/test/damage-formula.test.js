import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attenuate, CURVES, softCap } from '../src/core/damage/curves.js';
import { chainDamage, elementBonus, hitBeforeCap, strikeDamage } from '../src/core/damage/formula.js';

const near = (actual, expected, tolerance = 0.5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应该约等于 ${expected}`);

describe('伤害衰减', () => {
  it('普攻：每一档的结果和两份公开的减衰表一致', () => {
    const table = [[300_000, 300_000], [400_000, 380_000], [500_000, 440_000], [600_000, 445_000], [700_000, 446_000]];
    for (const [raw, dealt] of table) near(attenuate(raw, CURVES.attack), dealt);
  });

  it('奥义和连锁的上限', () => {
    const caps = { ca: 1_685_000, caEternal: 2_020_000, caTranscended: 2_320_000, chain2: 1_160_000, chain3: 1_410_000, chain4: 1_685_000 };
    for (const [name, cap] of Object.entries(caps)) near(softCap(CURVES[name]), cap);
  });

  it('上限提升把开始打折的位置往上推', () => {
    assert.equal(attenuate(330_000, CURVES.attack, 0.1), 330_000);
    near(softCap(CURVES.attack, 0.2), 534_000);
  });
});

describe('伤害公式', () => {
  // 公开算例一：火属性主角普攻训练木人（防御值 10，带 25% 防御 DOWN），算例给出的范围是 142,542.6～157,547.1。
  const power = 72_080 * 1.3 * 2.32;
  const estimate = { strong: (power * 1.785 * 2.9) / 10, even: (power * 1.785 * 2.4) / 10 };

  it('普攻算例：从推定伤害算到最后的数字', () => {
    const raw = hitBeforeCap(estimate, { defense: 10, defenseDown: 25, matchup: 'strong' });
    near(raw * 0.95, 142_542.6);
    near(raw * 1.05, 157_547.1);
    // 天司武器和召唤石合计与伤提升 33%，虚空杖与伤加算 3,000。
    const strike = { raw, curve: CURVES.attack, amplify: 0.33, supplement: 3_000 };
    assert.equal(strikeDamage(strike, 0.95), Math.ceil(142_542.612 * 1.33 + 3_000));
  });

  it('普攻算例：先不算那 10% 的 EX 攻刃增益，再把它加回来', () => {
    const without = { strong: (power * 1.685 * 2.9) / 10, even: (power * 1.685 * 2.4) / 10 };
    const raw = hitBeforeCap(without, { defense: 10, defenseDown: 25, matchup: 'strong', totals: { ex: 68.5 }, added: { ex: 10 } });
    near(raw * 0.95, 142_542.6);
  });

  // 公开算例二：防御值 11 的敌人，14 次伤害的技能，算例给出单次最低 220,231。
  it('技能算例：上限提升、与伤加算和取整都对得上', () => {
    const distream = [[60_000, 0.5], [80_000, 0.3], [100_000, 0.05], [200_000, 0.01]];
    const strike = { raw: 145_260.4, curve: distream, capUp: 1.04, supplement: 86_400, supplementFirst: true };
    assert.equal(strikeDamage(strike), 220_231);
  });

  it('由推定伤害的两个数反推属性加成', () => {
    near(elementBonus(estimate), 140, 1e-6);
    assert.equal(elementBonus({ strong: 100, even: 100 }), null);
    assert.equal(elementBonus({ strong: 0, even: 0 }), null);
  });

  it('不利属性和普通属性', () => {
    const at = (matchup) => hitBeforeCap(estimate, { defense: 10, matchup });
    near(at('even'), estimate.even);
    near(at('weak'), (estimate.even * (0.75 + 1.4)) / 2.4);
  });

  it('防御 DOWN 最多算到一半', () => {
    const at = (defenseDown) => hitBeforeCap(estimate, { defense: 20, defenseDown, matchup: 'strong' });
    near(at(50), estimate.strong);
    assert.equal(at(80), at(50));
  });

  it('追击按打出的伤害再打一份，不重复计算与伤加算', () => {
    assert.equal(strikeDamage({ raw: 100_000, curve: CURVES.attack, supplement: 5_000, echo: 0.2 }), 125_000);
  });

  it('奥义连锁：按人数取不同的比例和上限', () => {
    assert.equal(chainDamage([1_000_000], 'strong'), 0);
    assert.equal(chainDamage([1_000_000, 1_000_000], 'even'), 500_000);
    // 300 万 × 1/3 × 1.5 = 150 万，衰减后是 125 万 + 20 万 × 0.6 + 5 万 × 0.3。
    assert.equal(chainDamage([1_000_000, 1_000_000, 1_000_000], 'strong'), 1_385_000);
    // 第 5 个人的奥义不计入。
    assert.equal(chainDamage([1e6, 1e6, 1e6, 1e6, 9e6], 'weak'), chainDamage([1e6, 1e6, 1e6, 1e6], 'weak'));
  });
});
