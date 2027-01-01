import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { infer, typicalPotency } from '../src/core/damage/infer.js';
import { createInference } from '../src/core/damage/potency.js';
import { strikeDamage } from '../src/core/damage/formula.js';
import { skillStrike } from '../src/core/damage/strikes.js';
import { makeClues } from './clues.js';

const near = (actual, expected, share) =>
  assert.ok(Math.abs(actual / expected - 1) <= share, `${actual} 应该接近 ${expected}（±${share * 100}%）`);
const contains = ({ low, high }, value) => assert.ok(low <= value && value <= high, `${low}～${high} 应该包含 ${value}`);
/** 反推时知道的武器盘，默认和造数字时用的一样。 */
const inferFrom = (truth, raws, known = truth.bonuses ?? {}) => infer(makeClues(truth, raws), truth.book, () => known);

const LOW = [40_000, 55_000, 35_000, 60_000];
const HIGH = [900_000, 1_200_000, 1_500_000];

describe('反推倍率', () => {
  it('没到上限时，倍率看得很准', () => {
    for (const [multiplier, cap, times] of [[450, 635_000, 1], [300, 580_000, 1], [100, 104_000, 8], [200, 420_000, 3]]) {
      const found = inferFrom({ book: 'skills', multiplier, cap, times }, LOW);
      near(found.multiplier, multiplier, 0.06);
      contains(found, multiplier);
      assert.ok(found.high / found.low < 1.3, `范围 ${found.low}～${found.high} 太宽`);
      assert.deepEqual([found.isCapped, found.hits, found.count], [false, times, 4]);
    }
  });

  it('打满上限时，上限看得很准，倍率只给出范围', () => {
    for (const [multiplier, cap] of [[500, 635_000], [600, 1_160_000]]) {
      const found = inferFrom({ book: 'skills', multiplier, cap }, HIGH);
      near(found.cap, cap, 0.05);
      contains(found, multiplier);
      assert.equal(found.isCapped, true);
      assert.ok(found.high / found.low > 1.5);
    }
  });

  it('奥义的上限和倍率都能认出特别高的角色', () => {
    near(inferFrom({ book: 'cas', multiplier: 450, cap: 1_685_000 }, LOW).multiplier, 450, 0.04);
    // 「極大」的奥义：没到过上限时，看倍率就知道上限也高；打满了上限时，看上限就知道倍率也高。
    for (const raws of [LOW, HIGH]) {
      const { multiplier, cap } = inferFrom({ book: 'cas', multiplier: 1_250, cap: 2_900_000 }, raws);
      near(multiplier, 1_250, 0.06);
      assert.equal(cap, 2_900_000);
    }
    assert.equal(inferFrom({ book: 'cas', multiplier: 800, cap: 2_320_000 }, HIGH).cap, 2_320_000);
  });

  it('全都暴击、有的暴击，都不会把倍率看错 1.5 倍', () => {
    for (const crit of [100, 50]) near(inferFrom({ book: 'skills', multiplier: 400, cap: 635_000, bonuses: { crit } }, LOW).multiplier, 400, 0.1);
  });

  it('武器盘的加成会除掉；不知道武器盘时混在倍率里', () => {
    const truth = (bonuses) => ({ book: 'cas', multiplier: 450, cap: 1_685_000, bonuses });
    near(inferFrom(truth({ caDamage: 60, caCap: 20, cap: 10, supplement: 10_000 }), LOW).multiplier, 450, 0.04);
    near(inferFrom(truth({ caDamage: 60 }), LOW, {}).multiplier, 450 * 1.6, 0.06);
  });

  it('技能伤害 UP 加在倍率上，反推时减掉', () => {
    const truth = { book: 'skills', multiplier: 300, cap: 580_000, bonuses: { skillDamage: 150 } };
    near(inferFrom(truth, LOW).multiplier, 300, 0.06);
    near(inferFrom(truth, LOW, {}).multiplier, 450, 0.06);
  });

  it('不知道暴击率时，从普攻里看出来；倍率特别高也不会当成暴击', () => {
    const truth = (crit) => ({ book: 'cas', multiplier: 800, cap: 1_685_000, bonuses: { crit } });
    for (const crit of [0, 40, 100]) near(inferFrom(truth(crit), LOW, {}).multiplier, 800, 0.08);
  });

  it('一条怪线索不会带偏其他的', () => {
    const clues = makeClues({ book: 'skills', multiplier: 450, cap: 635_000 }, [...LOW, 50_000]);
    clues[4].hits = [clues[4].hits[0] * 3];
    near(infer(clues, 'skills', () => ({})).multiplier, 450, 0.1);
  });

  it('只有一条线索也给得出结果；增减益对不上时范围更宽', () => {
    const [clue] = makeClues({ book: 'skills', multiplier: 450, cap: 635_000 }, [50_000]);
    const [sure, unsure] = [clue, { ...clue, gap: 3 }].map((each) => infer([each], 'skills', () => ({})));
    contains(sure, 450);
    assert.ok(unsure.high / unsure.low > sure.high / sure.low);
  });

  it('用反推的结果算同样强度的伤害，和实际打出的一样', () => {
    const truth = { book: 'skills', multiplier: 120, cap: 111_250, times: 6, bonuses: { skillCap: 30 } };
    for (const raw of [50_000, 150_000, 1_000_000]) {
      const at = (potency) => strikeDamage(skillStrike(raw, potency, truth.bonuses));
      near(at(inferFrom(truth, [raw, raw, raw])), at(truth), 0.05);
    }
  });

  it('比与伤加算还小的数字也不会算出错来', () => {
    const found = infer([{ battle: '1', grid: null, normal: [5_000], hits: [9_000], times: 1, gap: 0 }], 'skills', () => ({ supplement: 20_000 }));
    for (const value of [found.multiplier, found.low, found.high, found.cap]) assert.ok(Number.isFinite(value) && value > 0);
  });
});

describe('常见的倍率', () => {
  it('打的次数越多，每一下的倍率和上限越低', () => {
    assert.deepEqual(typicalPotency('cas'), { multiplier: 450, cap: 1_685_000 });
    assert.deepEqual(typicalPotency('skills'), { multiplier: 540, cap: 700_000 });
    const many = typicalPotency('skills', 8);
    assert.ok(many.multiplier < 120 && many.cap < 120_000);
  });
});

describe('要用到才反推', () => {
  const ICONS = { 'ca.png': 'caDamage' };
  const truth = { book: 'cas', multiplier: 450, cap: 1_685_000, bonuses: { caDamage: 60 } };
  const evidence = { cas: { a: { at: 1, clues: makeClues(truth, LOW) } }, skills: {}, grids: { g: [{ icon: 'ca.png', value: 60 }] }, battle: null };

  it('没有线索的是 null', () => {
    const inferred = createInference()(evidence, ICONS);
    assert.equal(inferred('cas', 'b'), null);
    assert.equal(inferred('skills', 'a'), null);
  });

  it('线索和图标都没变就不重算', () => {
    const from = createInference();
    const first = from(evidence, ICONS)('cas', 'a');
    assert.equal(from(structuredClone(evidence), { ...ICONS })('cas', 'a'), first);
    const more = structuredClone(evidence);
    more.cas.a.at = 2;
    assert.notEqual(from(more, ICONS)('cas', 'a'), first);
  });

  it('指定了图标的含义之后，用新的武器盘合计重算', () => {
    const from = createInference();
    const [before, after] = [{}, ICONS].map((icons) => from(evidence, icons)('cas', 'a'));
    assert.deepEqual([before.isRough, after.isRough], [true, false]);
    near(after.multiplier, 450, 0.04);
    assert.ok(before.multiplier > 600);
    assert.equal(from({ ...evidence, grids: {} }, ICONS)('cas', 'a').isRough, false, '没变就不重算');
    assert.equal(createInference()({ ...evidence, grids: {} }, ICONS)('cas', 'a').isRough, true, '没读到过武器盘');
  });
});
