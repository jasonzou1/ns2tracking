import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adjust, BONUSES, combine } from '../src/core/damage/bonuses.js';
import { assumedDamage, calculate, rankSkills, solveEstimate } from '../src/core/damage/calculator.js';
import { BOSS_CEILING } from '../src/data/boss-ceiling.js';
import { BOSS_DEFENSE } from '../src/data/boss-defense.js';
import { LIBRARY } from '../src/data/library.js';

const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应该接近 ${expected}（±${tolerance}）`);
const member = (extra = {}) => ({ id: 'x', name: '角色', power: 100, da: 0, ta: 0, charge: 0, ca: { potency: { multiplier: 450, cap: 1_685_000 } }, skills: [], ...extra });
/** 只打伤害、没有别的作用的技能。 */
const slash = (potency) => ({ potency, damage: 0, recastMax: 9, charge: { self: 0, party: 0 }, ta: null, instantCa: null });
const CONDITIONS = { matchup: 'even', defense: 10, defenseDown: 0, buffs: {}, turns: 1 };
const run = (setup, conditions = {}) => calculate({ attack: 10_000, weapons: {}, members: [member()], ...setup }, { ...CONDITIONS, ...conditions });

describe('加成的合并', () => {
  it('只对普攻、奥义或技能有效的与伤提升和加算，不影响其他两种', () => {
    const parts = (weapons) => {
      const { hit, caHit, skillUses } = run({ weapons, members: [member({ skills: [slash({ multiplier: 100, cap: 700_000, hits: 1 })] })] }).members[0];
      return [hit, caHit, skillUses[0].damage].map(Math.round);
    };
    const [hit, ca, skill] = parts({});
    assert.deepEqual(parts({ attackSupplement: 500 }), [hit + 500, ca, skill]);
    assert.deepEqual(parts({ caAmplify: 20 }), [hit, Math.round(ca * 1.2), skill]);
    assert.deepEqual(parts({ skillAmplify: 20 }), [hit, ca, Math.round(skill * 1.2)]);
  });

  it('同一项相加，独立乘区之间相乘', () => {
    const total = combine({ normal: 100, others: 20 }, { normal: 30, others: 50, da: 10 });
    assert.deepEqual({ ...total, others: Math.round(total.others) }, { normal: 130, others: 80, da: 10 });
  });

  it('武器盘的奥义伤害和增益的相乘', () => {
    const [weapons, buffs] = [{ caDamage: 50 }, { caDamage: 20 }];
    assert.equal(run({ weapons }, { buffs }).members[0].caHit, 4_500 * 1.5 * 1.2);
  });

  it('叠到上限就不再增加，去掉时不会变成负数，已经超过的保持原样', () => {
    assert.deepEqual(adjust({ cap: 15 }, { cap: 7 }), { cap: 20 });
    assert.deepEqual(adjust({ cap: 27 }, { cap: 7 }), { cap: 27 });
    assert.deepEqual(adjust({ magna: 300 }, { magna: 68.4 }), { magna: 368.4 });
    assert.deepEqual(adjust({ da: 3 }, { da: -5 }), { da: 0 });
    assert.deepEqual(adjust(adjust({ magna: 236.1 }, { magna: 68.4 }), { magna: -68.4 }), { magna: 236.1 });
  });
});

describe('防御值、单次伤害封顶的数据', () => {
  it('编号都在策略库里', () => {
    const ids = new Set(LIBRARY.map(({ id }) => id));
    for (const id of [BOSS_DEFENSE, BOSS_CEILING].flatMap(Object.keys)) assert.ok(ids.has(id), id);
  });
});

describe('伤害计算', () => {
  it('没有任何加成时，一下就是攻击力除以防御值', () => {
    const { members, total, chain } = run();
    assert.equal(members[0].hit, 1_000);
    assert.equal(members[0].caHit, 4_500);
    near(total.average, 1_000, 10);
    assert.equal(chain, 0);
  });

  it('攻击力按角色的比例算，属性相性和防御 DOWN 都算进去', () => {
    const { members } = run({ members: [member(), member({ power: 50 })] }, { matchup: 'strong', defense: 20, defenseDown: 50 });
    assert.deepEqual(members.map(({ hit }) => hit), [1_500, 750]);
  });

  it('单次伤害封顶、敌人「受到的伤害增加」，普攻、奥义、技能都算', () => {
    const giant = { multiplier: 1_250, cap: 3_370_000 };
    const hits = (conditions, attack = 10_000) => {
      const [{ hit, caHit, skillUses }] = run({ attack, members: [member({ ca: { potency: giant }, skills: [slash({ multiplier: 300, cap: 635_000, hits: 1 })] })] }, conditions).members;
      return [hit, caHit, skillUses[0].damage].map(Math.round);
    };
    assert.deepEqual(hits({ taken: 20 }), [1_200, 15_000, 3_600]);
    // 衰减之后 337 万左右，敌人多吃 200% 就超过 660 万了。
    const [[hit, free, skill], capped] = ['none', 'low'].map((ceiling) => hits({ taken: 200, ceiling }, 5_000_000));
    assert.ok(free > 10_000_000, free);
    assert.deepEqual([capped[0], Math.round(capped[1] / 10_000), capped[2]], [hit, 660, skill]);
  });

  it('三连率先判定，剩下的部分才判定二连率', () => {
    const attacks = (da, ta) => run({ members: [member({ da, ta })] }).members[0].attack;
    near(attacks(100, 0), 2_000, 30);
    near(attacks(0, 100), 3_000, 40);
    // 一半三连，剩下一半里的一半二连：3 × 0.5 + 2 × 0.25 + 1 × 0.25 = 2.25 下。
    near(attacks(50, 50), 2_250, 120);
    assert.equal(run({ members: [member({ da: 50, ta: 50 })] }).members[0].round, 2_250);
  });

  it('暴击只对有利属性或无属性的敌人生效', () => {
    const setup = { weapons: { crit: 100 } };
    near(run(setup, { matchup: 'plain' }).total.average, 1_500, 15);
    near(run(setup).total.average, 1_000, 10);
    assert.equal(run(setup).members[0].hit, 1_000);
    assert.equal(run({ weapons: { crit: 40 } }, { matchup: 'plain' }).members[0].hit, 1_200);
  });

  it('奥义槽满了就放，两个人一起放有连锁', () => {
    const ready = { members: [member({ charge: 100 }), member({ charge: 90 })] };
    const { members, chain } = run(ready);
    assert.ok(members.every(({ attack, ca }) => attack === 0 && ca > 0));
    near(chain, 9_000 / 4, 60);
  });

  it('到没到上限看衰减之前的伤害', () => {
    near(run({ attack: 3_000_000 }).members[0].hitReach, 0.5, 1e-9);
    // 上限提升 20% 之后，要多 20% 才到上限。
    near(run({ attack: 7_200_000, weapons: { cap: 10, attackCap: 10 } }).members[0].hitReach, 1, 1e-9);
    assert.equal(run({ attack: 6_000_000 }).members[0].hit, 445_000);
  });

  it('技能转好就用，不知道倍率时用给定的伤害，对攻击阶段的帮助也算', () => {
    const skill = { potency: null, damage: 5_000, recastMax: 2, charge: { self: 100, party: 0 }, ta: null, instantCa: null };
    const { members } = run({ members: [member({ skills: [skill] })] }, { turns: 3 });
    assert.equal(members[0].skill, 10_000);
    // 第 1、3 回合用技能充满奥义槽并放掉，第 2 回合普攻。
    near(members[0].ca, 9_000, 200);
    near(members[0].attack, 1_000, 20);
  });

  it('奥义和技能的追加伤害、固定伤害都算进一次里', () => {
    const more = [{ multiplier: 100, cap: 700_000, hits: 3 }];
    const potency = { multiplier: 200, cap: 700_000, hits: 1 };
    const useOf = (extra) => {
      const { caHit, skillUses } = run({
        members: [member({ ca: { potency: { multiplier: 450, cap: 1_685_000, ...extra } }, skills: [slash({ ...potency, ...extra })] })],
      }).members[0];
      return [caHit, skillUses[0].damage];
    };
    const [ca, use] = useOf({});
    // 普攻一下 1000（攻击力 1 万、防御 10），追加 3 下各 100%。
    assert.deepEqual(useOf({ more }), [ca + 3_000, use + 3_000]);
    assert.deepEqual(useOf({ flat: 99_999 }), [ca + 99_999, use + 99_999]);
  });

  it('知道倍率的技能按公式算，每一下各自衰减', () => {
    const skill = slash({ multiplier: 300, cap: 81_000, hits: 4 });
    const useOf = (attack, weapons = {}) => run({ attack, weapons, members: [member({ skills: [skill] })] }).members[0].skillUses[0];
    assert.equal(useOf(10_000).damage, 4 * 3_000);
    assert.equal(useOf(10_000, { skillDamage: 20 }).damage, 4 * 3_200, '技能伤害 UP 加在倍率上，300% 变成 320%');
    assert.equal(run({ members: [member({ skills: [skill] })] }).members[0].skill, 4 * 3_000);
    // 一下 81,000 就到上限，远远超出时也多不了多少。
    const capped = useOf(2_000_000);
    assert.ok(capped.reach > 1);
    near(capped.damage, 4 * 85_000, 8_000);
    near(useOf(2_000_000, { skillCap: 50 }).damage / capped.damage, 1.47, 0.03);
  });
});

describe('再加一个武器技能', () => {
  const setup = { attack: 60_000, weapons: { magna: 300, da: 30, ta: 20 }, members: [member(), member(), member(), member()] };
  const conditions = { ...CONDITIONS, matchup: 'strong', defense: 20, turns: 5 };
  const situation = { level: 15, hpPercent: 100, aura: { normal: 0, magna: 280 } };
  const gainOf = (ranking, id) => ranking.find((skill) => skill.id === id).gain;

  it('按提升从高到低排，没有效果的是 0', () => {
    const ranking = rankSkills(setup, conditions, situation);
    const gains = ranking.map(({ gain }) => gain);
    assert.deepEqual(gains, gains.toSorted((a, b) => b - a));
    assert.equal(gainOf(ranking, 'normal-enmity-big'), 0);
    // 方阵攻刃从 +300% 到 +368.4%，还没到衰减线，伤害正好按比例涨。
    near(gainOf(ranking, 'magna-might-big'), (468.4 / 400 - 1) * 100, 0.01);
  });

  it('到了上限之后，加攻击力没用，加上限才有用', () => {
    const ranking = rankSkills({ ...setup, attack: 3_000_000 }, conditions, situation);
    assert.ok(gainOf(ranking, 'magna-might-big') < 1);
    assert.ok(gainOf(ranking, 'quintessence') > 5);
  });

  it('只列这个技能等级有数据的；不影响伤害的 HP 另外写出来，加减时不算', () => {
    const at = (level) => rankSkills(setup, conditions, { ...situation, level });
    const has = (level, id) => at(level).some((skill) => skill.id === id);
    assert.deepEqual([has(20, 'normal-celere-big'), has(25, 'normal-celere-big'), has(25, 'fixed-pact')], [true, false, true]);
    const ranking = at(15);
    assert.equal(ranking.find(({ id }) => id === 'normal-tyranny-massive').hp, -10);
    near(ranking.find(({ id }) => id === 'magna-majesty-medium').hp, 14.5 * 3.8, 1e-9);
    for (const { amounts } of ranking) for (const key of Object.keys(amounts)) assert.ok(BONUSES[key], key);
  });

  it('进境按这几回合正中间的算', () => {
    const gains = [1, 5, 9].map((turns) => rankSkills(setup, { ...conditions, turns }, situation).find(({ id }) => id === 'magna-progression-big').amounts.element);
    // 大的每过一回合 +1.2%，第 1、3、5 回合分别过了 0、2、4 回合。
    gains.forEach((value, i) => near(value, 1.2 * 2 * i * 3.8, 1e-9));
  });
});

describe('编成页的预测伤害', () => {
  const weapons = { normal: 120, magna: 300, ex: 60, cap: 10, supplement: 5_000 };
  const shown = (attack, element, extra = {}) => {
    const setup = { attack, weapons: { ...weapons, ...extra, element } };
    return { strong: assumedDamage(setup, 'strong'), even: assumedDamage(setup, 'even') };
  };

  it('从两个数字反推攻击力和属性攻击', () => {
    for (const [attack, element, extra] of [[30_000, 140], [9_000, 80], [50_000, 250], [20_000, 40, { crit: 100 }]]) {
      const solved = solveEstimate(shown(attack, element, extra), { ...weapons, ...extra });
      near(solved.attack, attack, attack / 1000);
      near(solved.element, element, 0.5);
    }
    assert.deepEqual(solveEstimate(shown(36_000, 80), weapons), { attack: 36_000, element: 80 });
  });

  it('武器技能的合计没填时，差的部分算进攻击力，打出来的伤害不变', () => {
    const low = { normal: 40, magna: 60 };
    const setup = { attack: 20_000, weapons: { ...low, element: 50 } };
    const estimate = { strong: assumedDamage(setup, 'strong'), even: assumedDamage(setup, 'even') };
    const { attack, element } = solveEstimate(estimate, {});
    near(attack, 20_000 * 1.4 * 1.6, 30);
    const hit = (known) => run(known, { matchup: 'strong', defense: 25 }).members[0].hit;
    near(hit({ attack, weapons: { element } }), hit(setup), 5);
  });

  it('玩家填了属性攻击，就只反推攻击力', () => {
    const solved = solveEstimate(shown(30_000, 140), weapons, 100);
    assert.equal(solved.element, 100);
    near(solved.attack, 30_000 * (2.4 / 2), 40);
  });

  it('顶到上限的数字反推不出来', () => {
    assert.deepEqual(solveEstimate(shown(500_000, 140), weapons), { attack: null, element: null });
    assert.deepEqual(solveEstimate({ strong: 0, even: 0 }, weapons), { attack: null, element: null });
  });

  it('只有有利属性那个数字到了上限时，还能反推攻击力', () => {
    // 属性攻击为 0 时有利属性多 50%：普通 50 万没到上限，有利 75 万到了。
    const setup = { attack: 5_000_000, weapons: {} };
    const solved = solveEstimate({ strong: assumedDamage(setup, 'strong'), even: assumedDamage(setup, 'even') }, {});
    assert.equal(solved.element, null);
    near(solved.attack, 5_000_000, 3_000);
  });
});
