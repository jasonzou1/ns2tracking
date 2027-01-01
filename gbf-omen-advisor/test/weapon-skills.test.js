/** 武器技能的效果量：随技能等级、HP、回合和盘里的武器变化，以及几个技能怎么叠。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BONUSES } from '../src/core/damage/bonuses.js';
import { columnOf, labelOf, skillList, skillOf, ultimaGains } from '../src/core/damage/skill-kinds.js';
import { amountsOf, isKnownAt, SKILL_LEVELS, sumSkills } from '../src/core/damage/weapon-skills.js';
import { EXTRA_MODS } from '../src/core/practice/status-book.js';
import { SKILLS } from '../src/data/wiki/skills.js';

const NO_AURA = { normal: 0, magna: 0, odious: 0 };
const moment = (rest) => ({ level: 15, hpPercent: 100, aura: NO_AURA, ...rest });
const skill = (id) => skillList().get(id);
const amounts = (id, at) => amountsOf(skill(id), moment(at));
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} 应该接近 ${expected}（±${tolerance}）`);
/** 一把武器，用来数盘里有几把。 */
const weapon = (id, kind, rest) => ({ id, kind, element: 'fire', ...rest });
const copies = (count, make) => Array.from({ length: count }, (_, i) => make(i));

describe('武器技能：一个技能给多少', () => {
  it('随技能等级变；没有这一级的数据时用低一级的，并且说得出来', () => {
    assert.deepEqual([10, 15, 20].map((level) => amounts('normal-might-big', { level })), [{ normal: 15 }, { normal: 18 }, { normal: 20 }]);
    assert.deepEqual([isKnownAt(skill('normal-might-big'), 20), isKnownAt(skill('normal-might-big'), 25)], [true, false]);
    assert.deepEqual(amounts('normal-might-big', { level: 25 }), { normal: 20 });
  });

  it('浑身和背水随 HP 变化，和社区的实测表一致', () => {
    const stamina = { 100: 15, 75: 7.7, 50: 3.82, 25: 2.33, 24: 0 };
    for (const [hpPercent, expected] of Object.entries(stamina)) near(amounts('normal-stamina-big', { hpPercent: Number(hpPercent) }).normalStamina, expected, 0.011);
    near(amounts('normal-stamina-big', { level: 10 }).normalStamina, 11.37, 0.01);
    near(amounts('normal-stamina-big', { level: 20 }).normalStamina, 16.99, 0.01);
    const enmity = { 100: 0, 50: 12.5, 25: 23.4, 0: 37.5 };
    for (const [hpPercent, expected] of Object.entries(enmity)) near(amounts('normal-enmity-big', { hpPercent: Number(hpPercent) }).normalEnmity, expected, 0.04);
  });

  it('加护只增强对应的一系，附带的坏处和固定的加成不受影响', () => {
    const aura = { normal: 300, magna: 0, odious: 100 };
    assert.deepEqual(amounts('normal-verity-big', { aura }), { crit: 40 });
    assert.deepEqual(amounts('magna-verity-big', { aura }), { crit: 10 });
    assert.deepEqual(amounts('ex-might-big', { aura }), { ex: 18 });
    assert.deepEqual(amounts('odious-tyranny-big', { aura }), { odious: 43.2, hp: -10 });
    assert.deepEqual(amounts('fixed-pact', { aura }), { supplement: 50_000 });
  });

  it('进境每过一回合涨一次，涨到上限为止；前几回合才有的到时候就没了', () => {
    const at = (turn) => amounts('normal-progression-big', { turn }).element;
    assert.deepEqual([at(1), at(2), at(100)], [0, 1.2, 15]);
    const early = skillOf('Preemptive Blade', { frame: 'normal' });
    assert.ok(amountsOf(early, moment({ turn: 8 })).normal > 0);
    assert.equal(amountsOf(early, moment({ turn: 9 })).normal, 0);
  });

  it('按 HP 比例变的、按最大 HP 算的', () => {
    const at = (hpPercent) => amounts('fortitude', { hpPercent }).supplement;
    assert.deepEqual([at(0), at(50), at(100)], [60_000, 35_000, 10_000]);
    assert.deepEqual(amounts('vitality', { hpMax: 40_000 }), { ex: 18, defense: 10, specialCap: 4 });
    assert.deepEqual(amounts('vitality', { hpMax: 200_000 }), { ex: 40, defense: 25, specialCap: 7 });
  });

  it('看盘里有几把什么武器；同属性的方阵武器才算数', () => {
    const voltage = skillOf('Voltage', { words: { weapon: 'sword' } });
    const swords = copies(3, (i) => weapon(`s${i}`, 'sword'));
    assert.deepEqual(amountsOf(voltage, moment({ grid: [...swords, weapon('a', 'axe')] })), { ex: 12 });
    const grid = [weapon('m1', 'axe', { series: ['magna'] }), weapon('m2', 'axe', { series: ['magna'] }), weapon('m3', 'axe', { series: ['magna'], element: 'water' })];
    assert.deepEqual(amountsOf({ ...skill('vivification'), element: 'fire' }, moment({ grid })), { ex: 4, cap: 2 });
  });

  it('要满足条件才有用的：同种武器几把、同一把几把、技能几种、加护多高', () => {
    const great = { ex: 40, defense: 25, specialCap: 7 };
    const swords = (count) => copies(count, (i) => weapon(`s${i}`, 'sword'));
    assert.deepEqual([amounts('convergence', { grid: swords(3) }), amounts('convergence', { grid: swords(4) })], [{}, great]);
    assert.deepEqual([amounts('resonator', { grid: swords(3) }), amounts('resonator', { grid: copies(3, () => weapon('same', 'bow')) })], [{}, great]);
    assert.deepEqual([amounts('valuables', { types: 14 }), amounts('valuables', { types: 15 })], [{}, great]);
    const strong = (magna) => amounts('enforcement', { aura: { ...NO_AURA, magna } });
    assert.deepEqual([strong(279), strong(280)], [{}, { ex: 20, defense: 15 }]);
    assert.deepEqual([amounts('aramis').skillCap, amounts('aramis', { aura: { ...NO_AURA, normal: 280 } }).skillCap], [15, 30]);
  });
});

describe('武器技能：几个叠在一起', () => {
  const sum = (skills, at, base) => sumSkills(skills.map((each) => (typeof each === 'string' ? skill(each) : each)), moment(at), base);

  it('同一项相加，压到上限；伤害公式以外的另外放', () => {
    assert.deepEqual(sum(['normal-majesty-big', 'normal-might-big', 'quintessence', 'quintessence', 'quintessence']), { bonuses: { normal: 36, cap: 20 }, others: { hp: 18 } });
    assert.deepEqual(sum(['normal-might-big'], {}, { normal: 10, defense: 5 }), { bonuses: { normal: 28 }, others: { defense: 5 } });
  });

  it('每个技能可以有自己的等级', () => {
    assert.deepEqual(sum([{ ...skill('normal-might-big'), level: 10 }, { ...skill('normal-might-big'), level: 20 }]).bonuses, { normal: 35 });
  });

  it('暴君扣的 HP 最多 70%，几个只算最高的不会相加', () => {
    assert.equal(sum(copies(9, () => 'normal-tyranny-big')).others.hp, -70);
    const blessing = (value) => skillOf('Blessing', { words: { numbers: [value] } });
    assert.deepEqual(sum([blessing(10), blessing(23)]).others, { strongAmplify: 23 });
  });

  it('电压系共用 80% 的上限，种类不同也一样', () => {
    const grid = copies(10, (i) => weapon(`s${i}`, 'sword'));
    const voltage = (isSecond) => skillOf('Voltage', { words: { weapon: 'sword', isSecond } });
    assert.equal(sum([voltage(true), voltage(true)], { grid }).bonuses.ex, 80);
    // 别的 EX 攻刃照样能加上去。
    assert.equal(sum([voltage(true), voltage(true), 'ex-might-big'], { grid }).bonuses.ex, 98);
  });

  it('暴击时的与伤加算和平常的共用上限，第三下的追击和平常的只算高的', () => {
    assert.deepEqual(sum(['fixed-pact', 'impulse', 'impulse']), { bonuses: { supplement: 50_000 }, others: { critSupplement: 50_000 } });
    const { bonuses, others } = sum(['normal-deathstrike-big', 'blow']);
    assert.deepEqual([bonuses.echo, others.thirdEcho], [4.5, 15.5]);
  });
});

describe('武器技能：有哪些', () => {
  it('编号不重复，加的都是认得的项目，每一级都算得出数', () => {
    const inner = ['startShield', 'startLoss', 'turnLoss', 'normalAura', 'magnaAura', 'odiousAura'];
    const at = { hpMax: 50_000, turn: 3, grid: [weapon('a', 'sword', { series: ['magna', 'militis', 'epic'] })], types: 20, aura: { normal: 300, magna: 0, odious: 0 } };
    for (const [id, each] of skillList()) {
      assert.match(id, /^[a-z-]+$/);
      for (const level of SKILL_LEVELS) {
        for (const [key, value] of Object.entries(amountsOf({ ...each, element: 'fire' }, moment({ ...at, level })))) {
          assert.ok(BONUSES[key] || EXTRA_MODS[key] || inner.includes(key), `${id}：${key}`);
          assert.ok(Number.isFinite(value), `${id}：${key} = ${value}`);
        }
      }
    }
    assert.ok(skillList().size > 200);
  });

  it('叫什么：哪一系、多大；没有把握的用英文名', () => {
    const labels = { 'normal-might-big': '通常攻刃（大）', 'magna-stamina-big': '方阵浑身（大）', 'ex-might-unworldly': 'EX 攻刃（极大）', 'normal-might-ancestral': '通常攻刃（六龙特大）', quintessence: '伤害上限', 'normal-haunt-medium': '通常 Haunt（中）' };
    for (const [id, label] of Object.entries(labels)) assert.equal(labelOf(skill(id)), label);
    const all = [...skillList().values()].map(labelOf);
    assert.equal(new Set(all).size, all.length);
  });

  it('没有这种大小的用最接近的，标上是估计的；禁祸系是神石系的 1.2 倍', () => {
    assert.deepEqual([skillOf('Trium', { size: 'small', frame: 'normal' }).isGuess, skillOf('Deathstrike', { size: 'massive', frame: 'normal' }).isGuess], [false, true]);
    const odious = skillOf('Dual-Edge', { size: 'big', frame: 'odious' });
    assert.deepEqual([odious.aura, odious.isGuess, amountsOf(odious, moment())], ['odious', false, { da: 8.4 }]);
    assert.equal(skillOf('没有这种', { size: 'big' }), null);
  });

  it('只取其中一列，和究极武器的几项', () => {
    assert.deepEqual(columnOf('Sentence', 1, { size: 'big', frame: 'normal' }).gains.map(({ key }) => key), ['caCap']);
    assert.deepEqual(ultimaGains('max hp', 'big').map(({ key }) => key), ['hp']);
    assert.equal(ultimaGains('luck', 'big'), null);
  });

  it('数据文件：每种技能每种大小一条，数值是递增的', () => {
    assert.equal(new Set(SKILLS.map(({ kind, frames, size }) => [kind, frames, size].join())).size, SKILLS.length);
    for (const { kind, size, values = [] } of SKILLS) {
      for (const line of values) {
        const known = line.filter((value) => value !== null);
        assert.ok(known.every((value, i) => i === 0 || value >= known[i - 1]), `${kind} ${size}：${line}`);
      }
    }
  });
});
