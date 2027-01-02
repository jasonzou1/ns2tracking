import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createEvidence } from '../src/core/damage/observe.js';
import { attack, bossTurn, chargeAttack, hit, member, omen } from './fixtures.js';
import { browse } from './page-fixtures.js';
import { deck, enter } from './party-fixtures.js';
import { bossWith, createSession } from './session.js';

const NAMES = ['剣士', '術士', '歌姫', '盾騎士'];
/** 主角在面板上不写昵称。 */
const SHOWN = ['主角', ...NAMES.slice(1)];
const party = (charges, extra = {}) => ({
  player: { param: NAMES.map((name, i) => member(name, { recast: String(charges[i]), leader: i === 0 ? 1 : 0, ...extra })) },
});
/** 四个人各普攻一轮，每一击的伤害相同。 */
const everyone = (swings, value) => [0, 1, 2, 3].map((pos) => attack(pos, swings, 1, value));
const conditionOf = (to, debuff, buff = []) => ({ cmd: 'condition', to, pos: 0, condition: { buff: buff.map((status) => ({ status })), debuff: debuff.map((status) => ({ status })) } });
/** 预测带随机浮动，和理论值差 1% 以内就算对。 */
function near(text, expected) {
  const [, number, unit] = /^([\d.]+) ?(万|亿)?$/.exec(text);
  const value = Number(number) * { 万: 1e4, 亿: 1e8 }[unit];
  assert.ok(Math.abs(value - expected) <= expected / 100, `${text} 应该约等于 ${expected}`);
}
/** 假 Boss 的最大 HP 是 10 亿，每次命中都把剩余 HP 报成 5 亿。 */
const HALF = 50;

describe('现在按攻击能打多少', () => {
  it('没有任何实战数据时不预测', () => {
    assert.equal(createSession().start(null).attack, null);
  });

  it('打过一回合就按打出来的数字预测', () => {
    const session = createSession();
    session.start(null);
    const { attack: view } = session.attack([...everyone(2, 1_000_000), bossTurn], { turn: 6 });
    assert.deepEqual([view.damage, view.hpAfter, view.chain, view.doubt], ['800 万', HALF, '', '']);
    assert.match(view.range, /^7\d\d 万～8\d\d 万$/);
    assert.deepEqual(view.members.map(({ name, move, basis }) => [name, move, basis]), SHOWN.map((name) => [name, '普攻', '实测 1 次']));
    assert.equal(view.other, null, '没有人能放奥义，开关奥义没有区别');
  });

  it('增减益和现在一样的记录说了算', () => {
    const session = createSession();
    session.start(null);
    // 上了一堆弱体的回合打 300 万，平时打 100 万。
    session.skill(201, [conditionOf('boss', ['1019', '1020_3', '7001', '7002', '7003', '7004', '7005', '7006', '7007', '7008'])]);
    session.attack([...everyone(1, 3_000_000), bossTurn, conditionOf('boss', [])], { turn: 6 });
    const plain = session.attack([...everyone(1, 1_000_000), bossTurn], { turn: 7 });
    assert.match(plain.attack.damage, /^4[0-9]\d 万$/, '参考价值差很多，但不会完全不看另一种');
    const weakened = session.skill(201, [conditionOf('boss', ['1019', '1020_3', '7001', '7002', '7003', '7004', '7005', '7006', '7007', '7008'])]);
    assert.match(weakened.attack.damage, /^11\d0 万$/);
    assert.equal(weakened.attack.doubt, '');

    const buffs = ['1', '2', '3', '4', '5', '6'];
    const strange = session.skill(301, [conditionOf('player', [], buffs), conditionOf('boss', ['8001', '8002', '8003'])]);
    assert.equal(strange.attack.doubt, '现在的增减益和记录里差得比较多，数字只供参考。');
  });

  it('换了武器盘，以前的记录就只当参考', () => {
    const session = createSession();
    const grid = (weapon, value, turn) => {
      session.start(null, { weapon: { weapon }, turn });
      return session.attack([...everyone(1, value), bossTurn], { turn: turn + 1 }).attack;
    };
    near(grid('1040000001', 1_000_000, 5).damage, 4_000_000);
    const changed = session.start(null, { weapon: { weapon: '1040000002' }, turn: 6 }).attack;
    near(changed.damage, 4_000_000);
    assert.equal(changed.doubt, '武器盘换过了，有的记录是带着以前那套打的，再打一回合就准了。');
    const after = grid('1040000002', 3_000_000, 6);
    assert.match(after.damage, /^11\d\d 万$/, '新的记录说了算');
    assert.equal(after.doubt, '');
    assert.match(session.start(null, { weapon: { weapon: '1040000001' }, turn: 7 }).attack.damage, /^4[5-9]\d 万$/, '换回来也一样');
  });

  it('一次都没打过时，按编队页上的武器盘算；打过就用实战的', () => {
    const { parties, current } = browse([deck(), enter()]);
    const calculator = { icons: { 'a.png': 'magna', 'b.png': 'cap' } };
    const session = createSession({ parties, current, calculator, roster: {}, evidence: createEvidence() });
    const { response } = enter();
    const before = session.start(null, response).attack;
    assert.deepEqual([...new Set(before.members.map(({ basis }) => basis))], ['按武器盘算']);
    assert.equal(before.doubt, '这队人还没有攻击记录，先按编队页上的武器盘算，没算增益和防御 DOWN。打过一回合就用实战的数字。');
    assert.ok(parties[0].estimate.strong > 0 && /万$/.test(before.damage));
    const { attack: after } = session.attack([...everyone(2, 1_000_000), bossTurn], { turn: 6 });
    assert.deepEqual([after.damage, after.doubt], ['800 万', '']);
    // 武器盘没读到过的，打过才知道。
    const unknown = browse([enter()]);
    assert.equal(createSession({ ...unknown, roster: {}, evidence: createEvidence() }).start(null, response).attack, null);
  });

  it('奥义：没放过的先粗估，放过之后用实际数字；开关奥义都算给你看', () => {
    const session = createSession();
    session.start(null, party([0, 0, 0, 0]));
    session.attack([...everyone(1, 1_000_000), bossTurn], { turn: 6 });
    const charged = session.start(null, { ...party([100, 90, 0, 0]), turn: 7 }).attack;
    assert.deepEqual(charged.members.map(({ move }) => move), ['奥义', '奥义', '普攻', '普攻']);
    assert.equal(charged.doubt, '还没见过主角的奥义、術士的奥义，先按大概的水平估计，打过一次就准了。');
    assert.deepEqual([charged.members[0].damage, charged.members[0].basis], ['400 万', '粗估'], '一次奥义约顶四击普攻');
    assert.deepEqual([charged.other.caOn, charged.other.damage], [false, '400 万']);

    const chain = [{ cmd: 'chain_cutin', chain_num: 2 }, { cmd: 'damage', to: 'boss', list: [hit(7_000_000)] }];
    session.attack([chargeAttack(0, 20_000_000), chargeAttack(1, 10_000_000), ...chain, attack(2, 1, 1, 1_000_000), attack(3, 1, 1, 1_000_000), bossTurn], { turn: 8 });
    const known = session.start(null, { ...party([100, 90, 0, 0]), turn: 9, special_skill_flag: 1 }).attack;
    assert.deepEqual([known.damage, known.other.caOn], ['400 万', true], '现在关着奥义');
    near(known.other.damage, 39_000_000);
    const open = session.start(null, { ...party([100, 90, 0, 0]), turn: 9 }).attack;
    assert.deepEqual([open.chain, open.doubt, open.members[0].basis], ['700 万', '', '实测 1 次']);
  });

  it('刚上场、没打过的角色参考队友', () => {
    const session = createSession();
    session.start(null);
    session.attack([attack(0, 1, 1, 2_000_000), attack(1, 1, 1, 2_000_000), bossTurn], { turn: 6 });
    const { attack: view } = session.start(null, { turn: 7 });
    assert.deepEqual(view.members.map(({ basis }) => basis), ['实测 1 次', '实测 1 次', '参考队友', '参考队友']);
    assert.equal(view.damage, '800 万');
    assert.equal(view.doubt, '还没见过歌姫的普攻、盾騎士的普攻，先参考队友的水平。');
  });

  it('防御的、倒下的不算；全员防御就没有预测', () => {
    const session = createSession();
    session.start(null);
    session.attack([...everyone(1, 1_000_000), bossTurn], { turn: 6 });
    const guard = (names) => ({ player: { param: NAMES.map((name) => member(name, { is_guard_status: names.includes(name) ? 1 : 0 })) }, turn: 7 });
    assert.equal(session.start(null, guard(['剣士', '術士'])).attack.damage, '200 万');
    assert.equal(session.start(null, guard(NAMES)).attack, null);
  });

  it('敌人行动之后才打出的伤害另外列一行，也算进合计', () => {
    const afterRound = (...late) => {
      const session = createSession();
      session.start(null);
      return session.attack([...everyone(1, 1_000_000), bossTurn, ...late], { turn: 6 }).attack;
    };
    const { damage, after } = afterRound({ cmd: 'damage', to: 'boss', list: [hit(2_000_000)] });
    assert.deepEqual([damage, after, afterRound().after], ['600 万', '200 万', '']);
  });

  it('身上带着让他不能普攻的状态时不算他的普攻；奥义会白送一次的写「×2」', () => {
    const session = createSession();
    session.start(null, party([0, 0, 0, 0]));
    const shroud = conditionOf('player', [], ['6278']);
    session.skill(301, [shroud]);
    const idle = session.attack([1, 2, 3].map((pos) => attack(pos, 1, 1, 1_000_000)).concat(bossTurn), { turn: 6 });
    assert.deepEqual([idle.attack.members[0].move, idle.attack.damage], ['不出手', '300 万']);
    const free = session.skill(302, [conditionOf('player', [], [])]);
    assert.equal(free.attack.members[0].move, '普攻');

    session.start(null, { ...party([100, 0, 0, 0]), turn: 7 });
    session.skill(301, [conditionOf('player', [], ['3321'])]);
    const emptied = { cmd: 'recast', to: 'player', pos: 0, value: 0 };
    session.attack([chargeAttack(0, 20_000_000), emptied, chargeAttack(0, 20_000_000), attack(1, 1, 1, 1_000_000), bossTurn], { turn: 8 });
    session.start(null, { ...party([100, 0, 0, 0]), turn: 9 });
    assert.equal(session.skill(301, [conditionOf('player', [], ['3321'])]).attack.members[0].move, '奥义 ×2');
  });

  it('可能会打到触发线时说明机会有多大', () => {
    const session = createSession();
    session.start(null);
    // 单次和三连各见过一次：主角一击 1000 万，三连就是 3000 万。
    const only = (swings, turn) => session.attack([attack(0, swings, 1, 10_000_000), bossTurn], { turn });
    only(1, 6);
    only(3, 7);
    const alone = { player: { param: NAMES.map((name, i) => member(name, { alive: i === 0 ? 1 : 0 })) } };
    const at = (hp, turn, shown = []) =>
      session.start(null, { ...alone, ...bossWith({ names: ['試練の竜'], hpMax: 1e9, hp }), turn, special_skill_indicate: shown });
    at(45, 8, [omen(['敵の強化効果を1つ消去'], { is_ct_max: false })]);

    // 上次在 45% 出现过。现在 47%，只有三连才打得到。
    const [line] = at(47, 9).attack.crossed;
    assert.equal(line.percent, 45);
    assert.ok(line.chance > 40 && line.chance < 60, String(line.chance));
    assert.deepEqual([line.names, line.isDangerous], [['カタストロフィ'], false]);
    assert.equal(at(45.5, 10).attack.crossed[0].chance, null, '一定会打到');
    assert.deepEqual(at(60, 11).attack.crossed, [], '还早');
  });
});

describe('照方案打完', () => {
  it('用到的技能和它带来的充能都算进去；方案就是直接攻击时不重复写', () => {
    const session = createSession();
    session.start(null, party([0, 0, 0, 0]));
    session.skill(203, [{ cmd: 'damage', to: 'boss', list: [hit(5_000_000)] }]);
    session.attack([...everyone(1, 1_000_000), bossTurn], { turn: 6 });
    const dispel = session.start(['敵の強化効果を1つ消去'], { ...party([0, 0, 0, 0]), turn: 7 });
    assert.deepEqual([dispel.attack.damage, dispel.outlook.hpAfter], ['400 万', 60]);
    near(dispel.outlook.damage, 9_000_000);
    const simple = session.start(['敵に4回ダメージを与える'], { ...party([0, 0, 0, 0]), turn: 8 });
    assert.deepEqual([simple.plan.steps.length, simple.outlook], [1, null]);
  });
});
