import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { viewBattle } from '../src/core/practice/view.js';
import { arena, omen, plainUnit, STILL } from './practice-arena.js';

/* 攻击 10000、有利属性、防御值 10：普攻一下 1500（±5%）。 */
const status = (id, target = 'self', rest = {}) => ({ type: 'status', status: id, target, ...rest });
const strike = (multiplier, rest) => ({ type: 'damage', multiplier, cap: 1e9, ...rest });
const skill = (effects, rest) => ({ name: '技能', type: 'buff', recast: 1, effects: [effects].flat(), ...rest });
const unit = (name, skills, rest) => plainUnit(name, { skills: [skills].flat(), ...rest });
const mates = ['乙', '丙', '丁'].map((name) => plainUnit(name));
const near = (actual, expected, share = 0.06) => assert.ok(Math.abs(actual - expected) <= expected * share, `${actual} 应该接近 ${expected}`);

/** 一个人用一次技能之后，敌人掉了多少 HP。 */
const dealtBy = (battle, act) => {
  const before = battle.foe.hp;
  act(battle);
  return before - battle.foe.hp;
};
const solo = (skills, rest = {}, parts = {}) => arena({ units: [unit('甲', skills, rest)], ...parts });

describe('练习场效果：随 HP、随级数变化的伤害', () => {
  it('浑身在 HP 高时强，背水在 HP 低时强', () => {
    const strength = (id, hp) => {
      const battle = solo([skill(status(id, 'self', { value: 50, least: 10, turns: 9 })), skill(strike(1000))]);
      battle.skill(0);
      battle.state.units[0].hp = hp;
      return dealtBy(battle, (each) => each.skill(0, 1));
    };
    near(strength('stamina', 10_000), 22_500);
    near(strength('stamina', 1), 16_500);
    near(strength('enmity', 1), 22_500);
    near(strength('enmity', 10_000), 16_500);
  });

  it('攻击大幅 UP 只对下一次伤害有用', () => {
    const battle = solo([skill(status('sharp', 'self', { value: 100 })), skill(strike(1000), { recast: 0 })]);
    battle.skill(0);
    near(dealtBy(battle, (each) => each.skill(0, 1)), 30_000);
    assert.deepEqual(battle.statuses(0), []);
  });

  it('按级数、弱体个数增加次数或倍率', () => {
    const crest = { statuses: { stars: { label: '星', side: 'good', turns: null, max: 9 } } };
    const byLevel = solo([skill(status('stars', 'self', { levels: 3 })), skill(strike(100, { grow: { status: 'stars', hits: 8 } }))], {}, crest).skill(0).skill(0, 1);
    assert.equal(byLevel.pops('foe').length, 3);
    const byDebuffs = solo([skill([status('atkDown', 'foe'), status('burn', 'foe')]), skill(strike(100, { grow: { count: 'debuffs', times: 5 } }))]).skill(0);
    near(dealtBy(byDebuffs, (each) => each.skill(0, 1)), 3_000);
  });

  it('满足条件时换成另一种威力，后面的优先', () => {
    const variants = [{ when: { foeStatus: 'burn' }, multiplier: 300 }, { when: { hpBelow: 50 }, multiplier: 500 }];
    const battle = solo([skill(status('burn', 'foe', { turns: 9 })), skill(strike(100, { variants }), { recast: 0 })]);
    near(dealtBy(battle, (each) => each.skill(0, 1)), 1_500);
    battle.skill(0).attack();
    near(dealtBy(battle, (each) => each.skill(0, 1)), 4_500);
    battle.attack().state.units[0].hp = 4_000;
    near(dealtBy(battle, (each) => each.skill(0, 1)), 7_500);
  });

  it('一组效果共用条件；再发动把前面的都重复；按造成的伤害回复', () => {
    const chain = [strike(100), { type: 'group', when: { buffs: 1 }, effects: [strike(200), { type: 'encore', times: 2 }] }];
    const battle = solo([skill(status('atkUp', 'self', { value: 0 })), skill(chain, { recast: 0 }), skill([strike(100), { type: 'heal', target: 'self', ofDealt: 50 }])]);
    assert.equal(battle.skill(0, 1).pops('foe').length, 1);
    battle.attack().skill(0, 0);
    // 组里的「再发动」只重复组里写在它前面的。
    assert.equal(battle.skill(0, 1).pops('foe').length, 4);
    battle.state.units[0].hp = 100;
    battle.skill(0, 2);
    near(battle.hp(0), 850);
  });

  it('暴击时另加的伤害只在暴击时有', () => {
    const battle = solo([skill([status('critUp', 'self', { value: 100 }), status('keen', 'self', { value: 10_000 })]), skill(strike(100))]).skill(0);
    near(dealtBy(battle, (each) => each.skill(0, 1)), 12_250);
    const plain = solo([skill(status('keen', 'self', { value: 10_000 })), skill(strike(100))]).skill(0);
    near(dealtBy(plain, (each) => each.skill(0, 1)), 1_500);
  });
});

describe('练习场效果：攻击方式', () => {
  const rounds = (battle) => battle.kinds().filter((kind) => kind === 'attack').length;

  it('攻击三轮；乱击把每一下拆开，总伤害不变', () => {
    assert.equal(rounds(solo(skill(status('thrice'))).skill(0).attack()), 3);
    const split = solo(skill(status('flurry', 'self', { value: 3 }))).skill(0);
    const total = dealtBy(split, (each) => each.attack());
    assert.equal(split.pops('foe').length, 3);
    near(total, 1_500);
  });

  it('普攻打全体', () => {
    const boss = (id) => ({ id, name: id, element: 'fire', hp: 1e6, attack: 0, defense: 10, resist: 0, ct: null });
    const battle = solo(skill(status('attackAll')), {}, { bosses: [boss('一'), boss('二')] }).skill(0).attack();
    assert.deepEqual([battle.pops('foe', 0).length, battle.pops('foe', 1).length], [1, 1]);
  });

  const charged = (...effects) => skill([...effects, { type: 'charge', target: 'self', amount: 100 }]);

  it('奥义连放两次：第二次不消耗奥义槽，一样给队友涨奥义槽、算进连锁', () => {
    const battle = arena({ units: [unit('甲', charged(status('caAgain'))), ...mates], boss: STILL }).skill(0).attack();
    assert.deepEqual(battle.kinds().filter((kind) => kind === 'ca' || kind === 'chain'), ['ca', 'ca', 'chain']);
    assert.deepEqual(battle.state.units.map(({ charge }) => charge), [0, 30, 30, 30]);
    assert.equal(battle.state.chainGauge, 23);
  });

  it('再行动：每次出手都看奥义槽够不够，放完奥义接着普攻', () => {
    const battle = solo(charged(status('thrice')), {}, { boss: STILL }).skill(0).attack();
    assert.deepEqual(battle.kinds().filter((kind) => kind === 'ca' || kind === 'attack'), ['ca', 'attack', 'attack']);
    assert.equal(battle.state.units[0].charge, 20);
  });

  it('普攻不涨奥义槽', () => {
    assert.equal(solo(skill([]), { traits: [{ name: '沉默', flags: ['noAttackCharge'] }] }, { boss: STILL }).attack().state.units[0].charge, 0);
    assert.equal(solo(skill([]), {}, { boss: STILL }).attack().state.units[0].charge, 10);
  });

  it('奥义槽上升量：普攻、技能给的都算，零头进位；直接充满的不受影响', () => {
    const chargeBy = (effect, chargeGain) => solo(skill(effect), { traits: [{ name: '充能', mods: { chargeGain } }] }, { boss: STILL }).skill(0).state.units[0].charge;
    const charge = (amount, rest) => ({ type: 'charge', target: 'self', amount, ...rest });
    assert.deepEqual([chargeBy(charge(10), 55), chargeBy(charge(20), 55), chargeBy(charge(30), 40), chargeBy(charge(50), -35)], [16, 31, 42, 33]);
    assert.equal(chargeBy(charge(100, { fixed: true }), -35), 100);
    const quick = { traits: [{ name: '充能', mods: { chargeGain: 40 } }] };
    assert.equal(solo(skill(status('sureTa')), quick, { boss: STILL }).skill(0).attack().state.units[0].charge, 52);
  });

  it('挨打涨奥义槽：每少掉最大 HP 的 2% 涨 1，躲开和挡下的不涨', () => {
    /** 普攻涨的之外，挨这一下涨了多少。 */
    const gainFrom = (amount, chargeGain = 0, used = [], hurt = { amount }) => {
      const hitting = omen('重击', { type: 'turn', turn: 1 }, { cancel: [{ kind: 'hits', need: 99 }], hurt: [{ target: 'all', ...hurt }] });
      const rest = { traits: [{ name: '充能', mods: { chargeGain } }, { name: '沉默', flags: ['noAttackCharge'] }] };
      return solo(skill(used), rest, { boss: { ...STILL, omens: [hitting] } }).skill(0).attack().state.units[0].charge;
    };
    assert.deepEqual([gainFrom(140, 50), gainFrom(370, 55), gainFrom(370, 40), gainFrom(5_180, 55), gainFrom(5_350, 40)], [2, 4, 3, 41, 38]);
    // 固定的伤害是无属性的，回避和护盾都挡不住；按普攻倍数算的才挡得住。
    const shield = status('shield', 'self', { value: 9_000 });
    assert.deepEqual([gainFrom(5_000, 0, status('dodge')), gainFrom(5_000, 0, shield)], [25, 25]);
    const times = { times: 2 };
    assert.ok(gainFrom(0, 0, [], times) > 0);
    assert.deepEqual([gainFrom(0, 0, status('dodge'), times), gainFrom(0, 0, shield, times)], [0, 0]);
  });
});

describe('练习场效果：挨打的时候', () => {
  const heavy = { attack: 1_000 };

  it('回避率、有几率减伤、每下减少固定的数值', () => {
    const dodge = solo(skill(status('dodgeUp', 'self', { value: 100 })), {}, { boss: heavy }).skill(0).attack();
    assert.equal(dodge.hp(0), 10_000);
    const armored = solo(skill(status('armored', 'self', { value: 100, amount: 40 })), {}, { boss: heavy }).skill(0).attack();
    near(10_000 - armored.hp(0), 600);
    const softened = solo(skill(status('mitigation', 'self', { value: 700 })), {}, { boss: heavy }).skill(0).attack();
    near(10_000 - softened.hp(0), 300, 0.2);
  });

  it('吸收伤害、减伤并反射、反击', () => {
    const drinks = solo(skill(status('absorb', 'self', { value: 50 })), {}, { boss: heavy }).skill(0).attack();
    near(10_000 - drinks.hp(0), 500);
    const mirror = solo(skill(status('repel', 'self', { value: 40, uses: 1 })), {}, { boss: heavy }).skill(0).attack();
    near(10_000 - mirror.hp(0), 600);
    assert.ok(mirror.pops('foe').some(({ value }) => value > 350 && value < 450));
    const counter = solo(skill(status('counter', 'self', { value: 200, hits: 2, uses: 1 })), {}, { boss: heavy }).skill(0).attack(2);
    assert.deepEqual(counter.statuses(0), []);
    assert.equal(counter.state.units[0].dealt.other > 0, true);
  });

  it('单体攻击一定打自己；敌对心低的不容易被打', () => {
    const battle = arena({ units: [plainUnit('甲'), unit('乙', skill(status('fullHostility', 'self', { turns: 5 })))], boss: heavy }).skill(1).attack(4);
    assert.equal(battle.hp(0), 10_000);
    assert.ok(battle.hp(1) < 7_000);
  });

  it('活性：HP 没满时回复，满了涨奥义槽；按最大 HP 的比例回复时有上限', () => {
    const battle = solo(skill(status('revitalize', 'self', { value: 500 })), {}, { boss: { attack: 0 } }).skill(0);
    battle.state.units[0].hp = 9_000;
    battle.attack();
    assert.deepEqual([battle.hp(0), battle.state.units[0].charge], [9_500, 10]);
    battle.attack().attack();
    assert.equal(battle.state.units[0].charge, 40);
    const regen = solo(skill(status('regen', 'self', { value: 1_500, percent: 10 })), {}, { boss: { attack: 0 } }).skill(0);
    regen.state.units[0].hp = 5_000;
    assert.equal(regen.attack().hp(0), 6_000);
  });

  it('特殊技伤害下降；不能放特殊技时预兆留到下回合', () => {
    const omens = [omen('重击', { type: 'turn', turn: 1 }, { hurt: [{ target: 'all', times: 4 }] })];
    const plain = solo(skill([]), {}, { boss: { ...heavy, omens } }).attack();
    near(10_000 - plain.hp(0), 4_000);
    const weak = solo(skill(status('specialDown', 'foe', { value: 50 })), {}, { boss: { ...heavy, omens } }).skill(0).attack();
    near(10_000 - weak.hp(0), 2_000);
    const stiff = solo(skill(status('staredStiff', 'foe', { value: 0, turns: 1 })), {}, { boss: { ...heavy, omens } }).skill(0).attack();
    near(10_000 - stiff.hp(0), 1_000);
    assert.equal(stiff.omen, '重击');
    assert.ok(stiff.attack().hp(0) < 5_500);
  });
});

describe('练习场效果：计数、延长、技能间隔', () => {
  const book = { statuses: { stars: { label: '星', side: 'good', turns: null, max: 3 } } };

  it('计数有上限；消耗掉；看有几级；消耗了才有的效果', () => {
    const battle = solo(
      [
        skill(status('stars', 'self', { levels: 2 }), { recast: 0 }),
        skill({ ...status('atkUp'), when: { status: 'stars', level: { min: 3 } } }, { recast: 0 }),
        skill({ ...status('defUp'), when: { spend: { status: 'stars', count: 2 } } }, { recast: 0 }),
        skill({ type: 'spend', status: 'stars', count: 99 }, { recast: 0 }),
      ],
      {},
      book,
    );
    battle.skill(0).skill(0, 1);
    assert.deepEqual(battle.statuses(0), ['stars']);
    battle.attack().skill(0).skill(0, 1);
    assert.deepEqual(battle.state.units[0].statuses.map(({ id, level }) => [id, level]), [['stars', 3], ['atkUp', 1]]);
    battle.skill(0, 2);
    assert.deepEqual(battle.statuses(0), ['stars', 'atkUp', 'defUp']);
    battle.skill(0, 3);
    assert.deepEqual(battle.statuses(0), ['atkUp', 'defUp']);
  });

  it('延长、缩短某一个或全部', () => {
    const battle = solo([skill([status('atkUp', 'self', { turns: 3 }), status('defUp', 'self', { turns: 3 })]), skill({ type: 'extend', status: 'atkUp', turns: 2 }), skill({ type: 'extend', side: 'good', turns: -3 })]);
    battle.skill(0).skill(0, 1);
    assert.deepEqual(battle.state.units[0].statuses.map(({ turns }) => turns), [5, 3]);
    battle.skill(0, 2);
    assert.deepEqual(battle.state.units[0].statuses.map(({ id, turns }) => [id, turns]), [['atkUp', 2]]);
  });

  it('只缩短第几个技能，或者某一类技能的间隔', () => {
    const waits = (effect) => {
      const battle = solo([skill(effect), skill(strike(1), { type: 'damage', recast: 5 }), skill([], { recast: 5 })]);
      return battle.skill(0, 1).skill(0, 2).skill(0, 0).state.units[0].recasts;
    };
    assert.deepEqual(waits({ type: 'recast', amount: -99, skill: 2 }), [1, 0, 5]);
    assert.deepEqual(waits({ type: 'recast', amount: -2, kind: 'damage' }), [1, 3, 5]);
    assert.deepEqual(waits({ type: 'recast', amount: -1 }), [0, 4, 4]);
  });

  it('共用间隔的技能一起等', () => {
    const battle = solo([skill([], { recast: 4, linked: true }), skill([], { recast: 9, linked: true }), skill([], { recast: 2 })]).skill(0);
    assert.deepEqual(battle.state.units[0].recasts, [4, 4, 0]);
  });

  it('用过就变的依次轮换；写了条件的按条件变；要选的选哪个就是哪个', () => {
    const content = (name, effects, when) => ({ name, effects: [effects].flat(), ...(when && { when }) });
    const turns = solo(skill([], { recast: 0, states: [content('一', status('atkUp')), content('二', status('defUp'))] }));
    assert.deepEqual(turns.skill(0).statuses(0), ['atkUp']);
    assert.equal(viewBattle(turns.setup, turns.state).front[0].skills[0].name, '二');
    assert.deepEqual(turns.attack().skill(0).statuses(0), ['atkUp', 'defUp']);

    const byHp = solo(skill([], { recast: 0, states: [content('平时', status('atkUp')), content('危急', status('defUp'), { hpBelow: 50 })] }));
    byHp.state.units[0].hp = 2_000;
    assert.deepEqual(byHp.skill(0).statuses(0), ['defUp']);

    const picks = [{ name: '攻', effects: [status('atkUp')] }, { name: '守', effects: [status('defUp', 'ally')] }];
    const chosen = arena({ units: [unit('甲', skill(status('echo'), { choices: picks })), plainUnit('乙')] });
    const [shown] = viewBattle(chosen.setup, chosen.state).front[0].skills;
    assert.deepEqual(shown.choices.map(({ name, targets, command }) => [name, targets, command.choice]), [['攻', null, 0], ['守', [0, 1], 1]]);
    chosen.do({ type: 'skill', unit: 0, skill: 0, choice: 1, to: 1 });
    assert.deepEqual([chosen.statuses(0), chosen.statuses(1)], [['echo'], ['defUp']]);
  });

  it('按秒写的弱体换算成回合', () => {
    const lasts = (turnSeconds) => solo(skill(status('atkDown', 'foe', { seconds: 180 })), {}, { options: { turnSeconds } }).skill(0).foe.statuses[0].turns;
    assert.deepEqual([lasts(20), lasts(60)], [9, 3]);
  });
});

describe('练习场效果：对谁有用', () => {
  it('后一位、前后两位、只对一部分队员', () => {
    const on = (effect) => {
      const units = [plainUnit('甲', { kinds: ['sword'] }), unit('乙', skill(effect), { race: 'Draph' }), plainUnit('丙', { element: 'fire', kinds: ['sword'] }), plainUnit('丁')];
      const battle = arena({ units }).skill(1);
      return [0, 1, 2, 3].filter((i) => battle.statuses(i).length > 0);
    };
    assert.deepEqual(on(status('atkUp', 'next')), [2]);
    assert.deepEqual(on(status('atkUp', 'beside')), [0, 2]);
    assert.deepEqual(on(status('atkUp', 'party', { among: 'sword' })), [0, 2]);
    assert.deepEqual(on(status('atkUp', 'party', { among: 'water' })), [0, 1, 3]);
    assert.deepEqual(on(status('atkUp', 'party', { among: 'draph' })), [1]);
  });

  it('常驻的被动：给自己、给全队、看 HP、看有没有状态；倒下或在后备时没有用', () => {
    const traits = [
      { name: '自己', mods: { others: 100 } },
      { name: '全队', target: 'party', among: 'water', mods: { defense: 100 } },
      { name: '残血', when: { hpBelow: 50 }, flags: ['sureTa'] },
      { name: '多血', mods: { hp: 50 } },
    ];
    const battle = arena({ units: [unit('甲', skill(strike(1000)), { traits }), plainUnit('乙'), plainUnit('丙', { element: 'fire' })], boss: { attack: 1_000, normal: { target: 'all' } } });
    assert.equal(viewBattle(battle.setup, battle.state).front[0].hpMax, 15_000);
    near(dealtBy(battle, (each) => each.skill(0)), 30_000);
    battle.attack();
    // 火属性的队员不在范围里，而且被火属性的 Boss 打是普通相性。
    near(10_000 - battle.hp(1), 500);
    assert.ok(10_000 - battle.hp(2) > 900);
    battle.state.units[0].hp = 4_000;
    assert.equal(battle.attack().frames.find(({ kind }) => kind === 'attack').title, '三连击');
  });

  it('被动：战斗开始、受到伤害之后、回避之后、敌人放特殊技之后', () => {
    const traces = (on, boss, statuses = []) => {
      const battle = solo(skill(statuses), { passives: [{ name: '被动', on, effects: [status('hype', 'self', { stack: 9, turns: null })] }] }, { boss }).skill(0).attack();
      return battle.statuses(0).includes('hype');
    };
    const special = { attack: 100, omens: [omen('斩击', { type: 'turn', turn: 1 }, { hurt: [{ target: 'all', times: 1 }] })] };
    assert.equal(traces('battleStart', {}), true);
    assert.equal(traces('damaged', { attack: 100 }), true);
    assert.equal(traces('dodged', { attack: 100 }), false);
    assert.equal(traces('dodged', { attack: 100 }, [status('dodge')]), true);
    assert.deepEqual([traces('foeSpecial', special), traces('foeSpecial', { attack: 100 })], [true, false]);
  });
});
