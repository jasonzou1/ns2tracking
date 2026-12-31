import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { viewCheck, viewRanking, viewRecords, viewResult, viewTeams } from '../src/core/damage/report.js';
import { createLearned } from '../src/core/learner.js';

const skill = (name, extra = {}) => ({ name, damage: 0, recastMax: 5, charge: { self: 0, party: 0 }, ta: null, instantCa: null, isUnknown: false, ...extra });
const member = (name, extra = {}) => ({ id: name, pid: name, name, power: 100, da: 0, ta: 0, caMultiplier: 450, caCurve: 'ca', charge: 0, skills: [skill('技能')], ...extra });
const setupOf = (attack, extra = {}) => ({ attack, weapons: {}, members: [member('主角'), member('剑士')], ...extra });
const same = (setup) => ({ now: setup, next: setup, isChanged: false });
const CONDITIONS = { matchup: 'even', defense: 10, defenseDown: 0, buffs: {}, turns: 2 };

describe('计算结果的说明', () => {
  it('总伤害、每回合、占 Boss HP、每个人的份', () => {
    const view = viewResult(same(setupOf(1_000_000)), CONDITIONS, 100_000_000);
    assert.match(view.damage, /^(?:39|40)\S* 万$/);
    assert.match(view.range, /^3\d+\S* 万～4\d+\S* 万$/);
    assert.match(view.hpShare, /^0\.4%$/);
    assert.equal(view.change, null);
    assert.deepEqual(view.members.map(({ name, hit, share }) => [name, hit, share]), [['主角', '10 万', '50%'], ['剑士', '10 万', '50%']]);
    assert.equal(view.chain, null);
  });

  it('改动之后说清涨了还是跌了', () => {
    const [now, stronger] = [setupOf(1_000_000), setupOf(1_100_000)];
    assert.deepEqual(viewResult({ now, next: stronger, isChanged: true }, CONDITIONS, null).change, { text: '+10.0%', trend: 'up' });
    assert.deepEqual(viewResult({ now: stronger, next: now, isChanged: true }, CONDITIONS, null).change, { text: '-9.1%', trend: 'down' });
    assert.deepEqual(viewResult({ now, next: now, isChanged: true }, CONDITIONS, null).change, { text: '没有变化', trend: 'same' });
  });

  it('列出改了什么', () => {
    const now = setupOf(1_000_000, { weapons: { magna: 236, supplement: 0 } });
    const next = { ...now, attack: 990_000, weapons: { magna: 304.44, supplement: 50_000, cap: 7 } };
    assert.deepEqual(viewResult({ now, next, isChanged: true }, CONDITIONS, null).changes, [
      '主角攻击力 1,000,000 → 990,000',
      '方阵攻刃 236% → 304.4%',
      '与伤加算 0 → 50,000',
      '伤害上限 0% → 7%',
    ]);
    assert.deepEqual(viewResult(same(now), CONDITIONS, null).changes, []);
  });

  it('说明攻击力还有没有用', () => {
    const adviceFor = (attack, extra) => viewResult(same(setupOf(attack, extra)), CONDITIONS, null).advice;
    assert.equal(adviceFor(4_000_000), '普攻还没到上限，攻击力再提高 50%才到。');
    assert.equal(adviceFor(1_000_000), '普攻还没到上限，攻击力要到现在的 6.0 倍才到。');
    assert.equal(adviceFor(9_000_000), '普攻都到上限了，再加攻击力几乎没用，要加上限、与伤或连击。');
    assert.equal(adviceFor(9_000_000, { members: [member('主角'), member('剑士', { power: 10 })] }), '主角的普攻已经到上限，其他人还没有。');
  });

  it('没算进去的伤害要说出来', () => {
    const members = [member('主角'), member('剑士', { skills: [skill('斩击', { isUnknown: true })] }), member('射手', { skills: [] })];
    assert.deepEqual(viewResult(same(setupOf(1_000, { members })), CONDITIONS, null).missing, [
      '还不知道射手有什么技能，只算了普攻和奥义。带进战斗一次就能认出来。',
      '还没用过剑士「斩击」，伤害先按 0 算。',
    ]);
  });
});

describe('和实战对照', () => {
  it('只列有记录的角色，取全部记录的平均', () => {
    const learned = createLearned();
    const dealt = (value) => ({ hits: [{ value, source: 'attack' }] });
    learned.attacks.剑士 = { at: 1, samples: [dealt(100_000), dealt(140_000)] };
    assert.deepEqual(viewRecords(setupOf(1_000_000), CONDITIONS, learned), [
      { name: '剑士', round: { calculated: '10 万', recorded: { damage: '12 万', count: 2 } }, ca: { calculated: '45 万', recorded: null } },
    ]);
  });
});

describe('和编成页核对', () => {
  it('填的数值算出来和显示的一样才算对得上', () => {
    const setup = setupOf(100_000);
    assert.deepEqual(viewCheck(setup, { strong: 15_000, even: 10_000 }), { isMatch: true, mine: '15,000', shown: '15,000' });
    assert.equal(viewCheck(setup, { strong: 15_000, even: 9_000 }).isMatch, false);
    assert.equal(viewCheck(setup, { strong: 0, even: 0 }), null);
    assert.equal(viewCheck(setupOf(null), { strong: 1, even: 1 }), null);
  });
});

describe('比较', () => {
  it('有用的武器技能按提升排好，没用的只列名字', () => {
    const { useful, useless } = viewRanking(setupOf(1_000_000), CONDITIONS, { level: 15, hpPercent: 100, aura: { normal: 0, magna: 0 } });
    assert.ok(useful.length > 5);
    assert.match(useful[0].gain, /^\+\d+\.\d%$/);
    assert.match(useless, /通常背水（大）/);
    assert.ok(useful.every(({ amounts }) => Object.keys(amounts).length > 0));
  });

  it('各队放在同样的条件下比，缺攻击力的队伍算不了', () => {
    const teams = [
      { name: '火', setup: setupOf(1_000_000), isCurrent: true },
      { name: '水', setup: setupOf(2_000_000), isCurrent: false },
      { name: '土', setup: setupOf(null), isCurrent: false },
    ];
    const [fire, water, earth] = viewTeams(teams, CONDITIONS);
    assert.equal(fire.change, null);
    assert.deepEqual(water.change, { text: '+100.0%', trend: 'up' });
    assert.deepEqual([earth.damage, earth.change], [null, null]);
  });
});
