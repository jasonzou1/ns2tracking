import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeBasis, viewCheck, viewKnown, viewRanking, viewRecords, viewResult, viewTeams } from '../src/core/damage/report.js';
import { createLearned } from '../src/core/learner.js';

const skill = (name, extra = {}) => ({ name, potency: null, damage: 0, basis: 'none', recastMax: 5, charge: { self: 0, party: 0 }, ta: null, instantCa: null, ...extra });
const member = (name, extra = {}) => ({ id: name, pid: name, name, power: 100, da: 0, ta: 0, charge: 0, ca: { potency: { multiplier: 450, cap: 1_685_000 } }, skills: [skill('技能')], ...extra });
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

  it('没算进去的、猜的都要说出来', () => {
    const members = [member('主角'), member('剑士', { skills: [skill('斩击', { basis: 'typical', potency: { multiplier: 540, cap: 700_000, hits: 1 } })] }), member('射手', { skills: [] })];
    assert.deepEqual(viewResult(same(setupOf(1_000, { members })), CONDITIONS, null).missing, [
      '还不知道射手有什么技能，只算了普攻和奥义。带进战斗一次，或者选好「资料里是」哪个角色，就能算上。',
      '还没用过剑士「斩击」，先按常见的倍率算。',
    ]);
  });
});

describe('倍率', () => {
  const FOUND = { multiplier: 480, low: 455.4, high: 523.9, cap: 1_685_000, isCapped: false, hits: 1, count: 3, isRough: false };

  it('说清倍率是怎么知道的、有多可信', () => {
    const cases = [
      [{ basis: 'inferred', found: FOUND }, '3 次实战反推 · 455～524% · 上限是猜的'],
      [{ basis: 'inferred', found: { ...FOUND, isCapped: true, isRough: true } }, '3 次实战反推 · 455～524% · 打满过上限 · 武器盘没认全'],
      [{ basis: 'typed', found: FOUND }, '自己填的 · 反推是 480%'],
      [{ basis: 'typed', found: null }, '自己填的'],
      [{ basis: 'measured', found: null }, '还反推不出来，先用实战平均'],
      [{ basis: 'typical', found: null }, '没有实战记录，按常见的猜'],
      [{ basis: 'none', found: null }, '不打伤害'],
      [{ basis: 'library', found: null, potency: { multiplier: 500, hits: 1 } }, '资料'],
      [{ basis: 'library', found: null, potency: { multiplier: 0, hits: 1 } }, '资料 · 不打伤害'],
      [{ basis: 'library', found: { multiplier: 470 }, potency: { multiplier: 100, hits: 5, more: [{ multiplier: 300, hits: 2 }], flat: 99_999 } }, '资料 · 打 5 下 · 另加 300% × 2 · 另加固定 99,999 · 反推是 470%'],
    ];
    for (const [strength, text] of cases) assert.equal(describeBasis(strength), text);
  });

  it('结果里列出每个技能打多少，不打伤害的不列', () => {
    const members = [member('主角'), member('剑士', { skills: [skill('斩击', { potency: { multiplier: 200, cap: 81_000, hits: 3 } }), skill('鼓舞')] })];
    const skillsAt = (attack) => viewResult(same(setupOf(attack, { members })), CONDITIONS, null).skills;
    assert.deepEqual(skillsAt(100_000), [{ owner: '剑士', name: '斩击', damage: '6 万', isCapped: false }]);
    assert.equal(skillsAt(10_000_000)[0].isCapped, true);
  });

  it('反推过的角色按最近用过的排，展开了才去算', () => {
    const roster = {
      leader: { name: '主角', skills: [{ id: 's1', name: '剑气' }] },
      7: { name: '老队员', skills: [{ id: 's7', name: '突刺' }, { id: 's8', name: '守护' }] },
      9: { name: '新角色', skills: [{ id: 's9', name: '连斩' }] },
      8: { name: '没打过的', skills: [] },
    };
    const evidence = { cas: { 'leader:p1': { at: 1 }, 7: { at: 2 } }, skills: { s7: { at: 1 }, s9: { at: 5 } } };
    const asked = [];
    const inferred = (book, key) => {
      asked.push(`${book}:${key}`);
      return key === 's9' ? { ...FOUND, multiplier: 78, hits: 7.5, cap: 81_000 } : FOUND;
    };
    const known = viewKnown({ parties: [{ id: 'p1', name: '火队' }, { id: 'p2', name: '水队' }], roster, evidence, inferred }, (id) => id === '9');
    assert.deepEqual(known.map(({ name, titles }) => [name, titles]), [['新角色', '连斩'], ['老队员', '奥义、突刺'], ['主角', '奥义（火队）']]);
    assert.deepEqual(asked, ['skills:s9']);
    assert.deepEqual(known.map(({ rows }) => rows), [[{ name: '连斩', multiplier: '78% × 7.5', cap: '8.1 万', basis: '3 次实战反推 · 455～524% · 上限是猜的', isRough: false }], null, null]);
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
