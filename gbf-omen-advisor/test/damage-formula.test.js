import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attenuate, CURVES, softCap } from '../src/core/damage/curves.js';
import { chainDamage, hitBeforeCap, strikeDamage } from '../src/core/damage/formula.js';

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

  it('追击按打出的伤害再打一份，不重复计算与伤加算', () => {
    assert.equal(strikeDamage({ raw: 100_000, curve: CURVES.attack, supplement: 5_000, echo: 20 }), 125_000);
  });

  it('奥义连锁：按人数取不同的比例和上限', () => {
    assert.equal(chainDamage([1_000_000], 'strong'), 0);
    assert.equal(chainDamage([1_000_000, 1_000_000], 'even'), 500_000);
    // 300 万 × 1/3 × 1.5 = 150 万，衰减后是 125 万 + 20 万 × 0.6 + 5 万 × 0.3。
    assert.equal(chainDamage([1_000_000, 1_000_000, 1_000_000], 'strong'), 1_385_000);
    // 第 5 次奥义不计入。
    assert.equal(chainDamage([1e6, 1e6, 1e6, 1e6, 9e6], 'weak'), chainDamage([1e6, 1e6, 1e6, 1e6], 'weak'));
    assert.equal(chainDamage([1e6, 1e6], 'even', { damageUp: 20 }), 600_000);
  });
});
