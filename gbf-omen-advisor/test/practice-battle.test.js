import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { act, refusal } from '../src/core/practice/battle/index.js';
import { weakTo } from '../src/core/elements.js';
import { libraryFoe } from '../src/core/practice/foes.js';
import { readPack } from '../src/core/practice/pack.js';
import { createSetup } from '../src/core/practice/setup.js';
import { LIBRARY } from '../src/data/library.js';
import { SAMPLE_PACK, sampleTeam } from '../src/data/practice-samples.js';
import { Arena, arena, byId, omen, plainBoss, plainUnit, STILL } from './practice-arena.js';

const status = (id, target, rest) => ({ type: 'status', status: id, target, ...rest });
const skill = (effects, rest) => ({ name: '技能', recast: 5, effects: [effects].flat(), ...rest });
const withSkill = (effects, rest) => plainUnit('甲', { skills: [skill(effects, rest)] });
const others = [plainUnit('乙'), plainUnit('丙'), plainUnit('丁')];

/** 伤害有 ±5% 的浮动。 */
const isAbout = (value, expected) => assert.ok(value >= expected * 0.949 && value <= expected * 1.051, `${value} 应该在 ${expected} 上下`);
const values = (pops) => pops.map(({ value }) => value);

describe('练习场：我方的行动', () => {
  it('普攻：攻击 10000、有利属性、防御值 10，一下 1500', () => {
    const battle = arena().attack();
    const hits = values(battle.pops('foe'));
    assert.equal(hits.length, 4);
    for (const hit of hits) isAbout(hit, 1_500);
    assert.equal(battle.foe.hp, 100_000_000 - hits.reduce((sum, hit) => sum + hit, 0));
  });

  it('普攻一下奥义槽 +10，满 100 放奥义，后面的人各 +10', () => {
    const battle = arena({ boss: STILL, options: { startCharge: 90 } });
    battle.attack();
    assert.deepEqual(battle.kinds().filter((kind) => kind === 'ca'), []);
    battle.attack();
    assert.deepEqual(battle.state.units.map(({ charge }) => charge), [0, 0, 0, 0]);
    assert.equal(battle.kinds().filter((kind) => kind === 'ca').length, 4);
    assert.ok(battle.kinds().includes('chain'));
    assert.equal(battle.state.chainGauge, 50);
  });

  const startingAt = (...charges) => charges.map((charge, i) => plainUnit(`${i}`, { passives: [{ on: 'battleStart', effects: [{ type: 'charge', target: 'self', amount: charge }] }] }));

  it('100/90/80/70 也能四连', () => {
    assert.equal(arena({ units: startingAt(100, 90, 80, 70) }).attack().kinds().filter((kind) => kind === 'ca').length, 4);
  });

  it('有人放奥义，这回合还没放过的人都 +10，已经普攻过的也涨', () => {
    assert.deepEqual(arena({ units: startingAt(0, 0, 100, 0), boss: STILL }).attack().state.units.map(({ charge }) => charge), [20, 20, 0, 20]);
  });

  it('关掉奥义就只普攻', () => {
    const battle = arena({ options: { startCharge: 100 } }).do({ type: 'caOn', on: false }).attack();
    assert.ok(!battle.kinds().includes('ca'));
  });

  it('技能用过之后要等，次数用完就不能再用', () => {
    const units = [plainUnit('甲', { skills: [skill({ type: 'damage', multiplier: 200, cap: 1e6 }, { recast: 2 }), skill({ type: 'heal', percent: 10 }, { uses: 1, recast: 1 })] }), ...others];
    const battle = arena({ units }).skill(0).skill(0, 1);
    assert.equal(battle.why({ type: 'skill', unit: 0, skill: 0 }), '还要等 2 回合');
    battle.attack();
    assert.equal(battle.why({ type: 'skill', unit: 0, skill: 1 }), '次数用完了');
    battle.attack();
    isAbout(values(battle.skill(0).pops('foe'))[0], 3_000);
  });

  it('强化和弱体进伤害公式：攻击 +50%、防御 -25%', () => {
    const battle = arena({ units: [withSkill([status('atkUp', 'self', { value: 50 }), status('defDown', 'foe', { value: 25 })]), ...others] });
    const [first, second] = values(battle.skill(0).attack().pops('foe'));
    isAbout(first, (1_500 * 1.5) / 0.75);
    isAbout(second, 1_500 / 0.75);
  });

  it('同一种强化留下强的，写明可叠加的逐级增加', () => {
    const units = [
      plainUnit('甲', { skills: [30, 20].map((value) => skill(status('atkUp', 'self', { value }))) }),
      plainUnit('乙', { skills: [skill(status('atkUp', 'self', { value: 10, stack: 3 }), { recast: 0 })] }),
      ...others.slice(1),
    ];
    const battle = arena({ units }).skill(0, 0).skill(0, 1).skill(1);
    assert.deepEqual(battle.state.units[0].statuses.map(({ value }) => value), [30]);
    battle.attack().skill(1);
    assert.equal(battle.state.units[1].statuses[0].level, 2);
  });

  it('强化按回合到期：3 回合的强化能管三次攻击', () => {
    const battle = arena({ units: [withSkill(status('atkUp', 'self', { value: 100, turns: 3 })), ...others] }).skill(0);
    const firstHits = [1, 2, 3, 4].map(() => values(battle.attack().pops('foe'))[0]);
    for (const hit of firstHits.slice(0, 3)) isAbout(hit, 3_000);
    isAbout(firstHits[3], 1_500);
  });

  it('必定三连、追击、再行动', () => {
    const battle = arena({ units: [withSkill([status('sureTa', 'self'), status('echo', 'self', { value: 50 }), status('again', 'self')])], boss: STILL }).skill(0).attack();
    const hits = values(battle.pops('foe'));
    assert.equal(hits.length, 12);
    isAbout(hits[1], 750);
    assert.equal(battle.state.units[0].charge, 74);
  });

  it('奥义的附加效果，给队友加奥义槽', () => {
    const units = [plainUnit('甲', { ca: { multiplier: 400, cap: 1e6, effects: [{ type: 'charge', target: 'others', amount: 50 }] } }), ...others];
    const battle = arena({ units, options: { startCharge: 40 } });
    battle.state.units[0].charge = 100;
    battle.attack();
    // 乙：40 + 50 + 前面有 1 个人放了奥义 10 = 100。
    assert.equal(battle.kinds().filter((kind) => kind === 'ca').length, 4);
  });

  it('召唤：每回合一次，用过要等；写 null 的一场一次', () => {
    const summon = (id, recast) => ({ id, name: id, element: 'water', call: { recast, effects: [{ type: 'heal', target: 'party', percent: 50 }] } });
    const battle = arena({ summons: [summon('一', 3), summon('二', null)] }).do({ type: 'summon', index: 0 });
    assert.equal(battle.why({ type: 'summon', index: 1 }), '这回合已经召唤过');
    battle.attack();
    assert.equal(battle.why({ type: 'summon', index: 0 }), '还要等 2 回合');
    battle.do({ type: 'summon', index: 1 }).attack(4);
    assert.equal(battle.why({ type: 'summon', index: 1 }), '这场已经召唤过');
    assert.equal(battle.why({ type: 'summon', index: 0 }), null);
  });

  it('FC：满 100 才能用，固定 225 万，打敌方全体，这回合敌人多受 20%', () => {
    const battle = arena({ bosses: [plainBoss(), plainBoss({ id: 'other' })] });
    assert.equal(battle.why({ type: 'fatalChain' }), 'FC 槽还没满');
    const fire = () => {
      battle.state.chainGauge = 100;
      battle.do({ type: 'fatalChain' });
      return [0, 1].flatMap((index) => values(battle.pops('foe', index)));
    };
    assert.deepEqual(fire(), [2_250_000, 2_250_000]);
    // 固定的伤害不吃上一次 FC 留下的「受到的伤害增加」。
    assert.deepEqual(fire(), [2_250_000, 2_250_000]);
    isAbout(values(battle.attack().pops('foe'))[0], 1_800);
    isAbout(values(battle.attack().pops('foe'))[0], 1_500);
  });

  it('FC 让敌人多受的伤害，打满 30 下就结束', () => {
    const battle = arena({ units: [withSkill({ type: 'damage', target: 'foe', multiplier: 100, cap: 1_000_000, hits: 29 }, { recast: 1 }), ...others] });
    battle.state.chainGauge = 100;
    battle.do({ type: 'fatalChain' }).skill(0);
    assert.equal(battle.foe.statuses[0].uses, 1);
    const [first, second] = values(battle.attack().pops('foe'));
    isAbout(first, 1_800);
    isAbout(second, 1_500);
  });

  it('FC 槽攒到 100 为止；有的队员站在前排时能攒到 200，还让 FC 更强', () => {
    const traits = [
      { target: 'party', mods: { gaugeMax: 100 } },
      { target: 'party', where: 'both', mods: { fatalDamage: 100, fatalTurns: 1 } },
      { target: 'party', where: 'both', flags: ['fatalEndless'] },
    ];
    const helper = (rest) => plainUnit('帮手', { traits, ...rest });
    const filler = withSkill({ type: 'gauge', amount: 250 });
    assert.equal(arena({ units: [filler, ...others] }).skill(0).state.chainGauge, 100);
    // 在后备时，上限不变，其余的仍然有效。
    const benched = arena({ units: [filler, ...others, helper()] }).skill(0);
    assert.equal(benched.state.chainGauge, 100);
    assert.deepEqual(values(benched.do({ type: 'fatalChain' }).pops('foe')), [4_500_000]);

    const battle = arena({ units: [filler, helper(), ...others.slice(1)] }).skill(0);
    assert.equal(battle.state.chainGauge, 200);
    battle.do({ type: 'fatalChain' });
    assert.equal(battle.state.chainGauge, 100);
    const [fatal] = battle.foe.statuses;
    assert.deepEqual([fatal.turns, fatal.uses], [2, null]);
    isAbout(values(battle.attack().pops('foe'))[0], 1_800);
    isAbout(values(battle.attack().pops('foe'))[0], 1_800);
    isAbout(values(battle.attack().pops('foe'))[0], 1_500);
  });

  it('被动：用 FC 之后、连放几次奥义之后、这回合没受伤或没攻击时', () => {
    const gain = (on, rest) => ({ on, limit: {}, effects: [{ type: 'charge', target: 'self', amount: 1 }], ...rest });
    const chargeWith = (passives, play, rest = {}) => play(arena({ units: [plainUnit('甲', { passives }), ...others], ...rest })).state.units[0].charge;
    const fatal = (battle) => {
      battle.state.chainGauge = 100;
      return battle.do({ type: 'fatalChain' });
    };
    assert.equal(chargeWith([gain('fatalChain')], fatal), 1);

    const burst = (count) => (battle) => {
      for (const unit of battle.state.units.slice(0, count)) unit.charge = 100;
      return battle.attack();
    };
    // 自己也放了奥义：只剩被动加的，和挨打涨的。
    const after = (count, when) => chargeWith([gain('chain', when && { when })], burst(count), { boss: STILL });
    assert.deepEqual([after(2), after(2, { chains: 3 }), after(3, { chains: 3 })], [1, 0, 1]);

    const guard = (battle) => battle.do({ type: 'guard', unit: null, on: true }).attack();
    const attack = (battle) => battle.attack();
    const all = { boss: { normal: { target: 'all' }, attack: 200 } };
    const none = { boss: STILL };
    // 普攻一下 +10；挨一下少掉 2% 的 HP，+1 到 +2。
    assert.equal(chargeWith([gain('turnEnd', { when: { unhurt: true } })], attack, none), 11);
    assert.ok(chargeWith([gain('turnEnd', { when: { unhurt: true } })], attack, all) >= 11);
    assert.equal(chargeWith([gain('turnEnd', { when: { unhurt: true }, effects: [{ type: 'charge', target: 'self', amount: 50 }] })], attack, all) < 50, true);
    assert.deepEqual([chargeWith([gain('turnEnd', { when: { idle: true } })], attack, none), chargeWith([gain('turnEnd', { when: { idle: true } })], guard, none)], [10, 1]);
  });

  it('被动写明在后备时有用的，换到前排就没用了', () => {
    const passives = [{ on: 'turnEnd', where: 'back', limit: {}, effects: [{ type: 'charge', target: 'self', amount: 7 }] }];
    const traits = [{ where: 'back', target: 'party', mods: { attack: 100 } }];
    const helper = plainUnit('后备', { passives, traits });
    const battle = arena({ units: [plainUnit('甲'), ...others, helper], boss: STILL });
    isAbout(values(battle.attack().pops('foe'))[0], 3_000);
    assert.equal(battle.state.units[4].charge, 7);
    const front = arena({ units: [helper, ...others], boss: STILL });
    isAbout(values(front.attack().pops('foe'))[0], 1_500);
    assert.equal(front.state.units[0].charge, 10);
  });

  it('被动：三连击之后发动，每回合最多一次', () => {
    const units = [plainUnit('甲', { ta: 100, passives: [{ on: 'ta', limit: { perTurn: 1 }, effects: [{ type: 'attack' }] }] })];
    assert.equal(arena({ units }).attack().kinds().filter((kind) => kind === 'attack').length, 2);
  });

  it('被动互相触发也会停下来', () => {
    const units = [plainUnit('甲', { ta: 100, passives: [{ on: 'ta', effects: [{ type: 'attack' }] }] })];
    const battle = arena({ units }).attack();
    assert.ok(battle.frames.some(({ pops }) => pops.some(({ kind, text }) => kind === 'note' && text.includes('不再处理'))));
  });

  it('消耗自己的 HP、清除弱体、复活', () => {
    const units = [
      plainUnit('甲', {
        skills: [
          skill({ type: 'damage', target: 'self', currentHp: 50 }),
          skill([status('burn', 'self'), status('poison', 'self', { fixed: true }), { type: 'cleanse', target: 'self', count: 99 }]),
          skill({ type: 'revive', percent: 40 }),
        ],
      }),
      ...others,
    ];
    const battle = arena({ units }).skill(0, 0);
    assert.equal(battle.hp(0), 5_000);
    assert.deepEqual(battle.skill(0, 1).statuses(0), ['poison']);
    battle.state.units[2].hp = 0;
    assert.equal(battle.skill(0, 2).hp(2), 4_000);
  });

  it('选择的队员：回复只给一个人', () => {
    const battle = arena({ units: [withSkill({ type: 'heal', target: 'ally', percent: 30 }), ...others] });
    battle.state.units[2].hp = 1_000;
    assert.equal(battle.skill(0, 0, 2).hp(2), 4_000);
    assert.equal(battle.do({ type: 'potion', kind: 'green', to: 2 }).hp(2), 9_000);
    assert.equal(battle.state.potions.green, 2);
  });

  it('蓝药水给全队回复 35%', () => {
    const battle = arena();
    for (const unit of battle.state.units) unit.hp = 1_000;
    battle.do({ type: 'potion', kind: 'blue' });
    assert.deepEqual([0, 1, 2, 3].map((unit) => battle.hp(unit)), [4_500, 4_500, 4_500, 4_500]);
  });
});

describe('练习场：我方受到伤害', () => {
  const all = { normal: { target: 'all' } };

  it('有利属性的队员按基准受伤，不利属性受两倍', () => {
    const units = [plainUnit('水'), plainUnit('火', { element: 'fire' }), plainUnit('风', { element: 'wind' })];
    const battle = arena({ units, boss: all }).attack();
    isAbout(10_000 - battle.hp(0), 1_000);
    isAbout(10_000 - battle.hp(1), 1_333);
    isAbout(10_000 - battle.hp(2), 2_000);
  });

  it('防御只受一成，而且这回合不攻击，下回合自动解除', () => {
    const battle = arena({ boss: all }).do({ type: 'guard', unit: 0, on: true }).attack();
    isAbout(10_000 - battle.hp(0), 100);
    assert.equal(battle.kinds().filter((kind) => kind === 'attack').length, 3);
    assert.equal(battle.state.units[0].guarding, false);
  });

  it('减伤、防御 UP；敌人无视全属性减伤时只有属性减伤有用', () => {
    const cuts = withSkill([status('cut', 'self', { value: 60 }), status('elementCut', 'self', { value: 30, element: 'fire' }), status('defUp', 'self', { value: 100 })]);
    isAbout(10_000 - arena({ units: [cuts], boss: all }).skill(0).attack().hp(0), 50);
    const rules = [{ on: 'battleStart', effects: [status('piercing', 'self', { turns: null })] }];
    isAbout(10_000 - arena({ units: [cuts], boss: { ...all, rules } }).skill(0).attack().hp(0), 350);
  });

  it('回避、伤害无效、幻影、护盾、免死、自动复活', () => {
    const units = ['dodge', 'nullify', 'mirror', 'shield'].map((id) => plainUnit(id, { skills: [skill(status(id, 'self', id === 'shield' ? { value: 600 } : {}))] }));
    const battle = arena({ units, boss: all });
    for (const unit of [0, 1, 2, 3]) battle.skill(unit);
    battle.attack();
    assert.deepEqual([battle.hp(0), battle.hp(1)], [10_000, 10_000]);
    // 幻影挡不住全体攻击，而且会消失。
    isAbout(10_000 - battle.hp(2), 1_000);
    assert.deepEqual(battle.statuses(2), []);
    isAbout(10_000 - battle.hp(3) + 600, 1_000);

    const strong = arena({ units: [withSkill(status('endure', 'self')), plainUnit('乙', { skills: [skill(status('revive', 'self', { value: 30 }))] })], boss: { ...all, attack: 50_000 } });
    strong.skill(0).skill(1).attack();
    assert.deepEqual([strong.hp(0), strong.hp(1)], [1, 3_000]);
  });

  it('写着 1 次的回避、伤害无效，敌人一次出手打几下都挡得住，出手结束才用掉', () => {
    for (const id of ['dodge', 'nullify']) {
      const battle = arena({ units: [withSkill(status(id, 'self', { uses: 1 }))], boss: { normal: { target: 'single', hits: 3, ta: 100 } } }).skill(0);
      assert.equal(battle.attack().hp(0), 10_000, id);
      assert.deepEqual(battle.statuses(0), []);
      isAbout(10_000 - battle.attack().hp(0), 9_000);
    }
  });

  it('援护：单体攻击都由援护的人挨', () => {
    const units = [withSkill(status('cover', 'self', { turns: null })), ...others];
    const battle = arena({ units }).skill(0).attack(5);
    assert.deepEqual([1, 2, 3].map((unit) => battle.hp(unit)), [10_000, 10_000, 10_000]);
    isAbout(10_000 - battle.hp(0), 5_000);
  });

  it('全体援护把全体攻击也接下来', () => {
    const battle = arena({ units: [withSkill(status('coverAll', 'self')), ...others], boss: all }).skill(0).attack();
    isAbout(10_000 - battle.hp(0), 4_000);
    assert.equal(battle.hp(1), 10_000);
  });

  it('每回合掉血、回复；强压时不能回复，不死族回复变成伤害', () => {
    const run = (...effects) => 10_000 - arena({ units: [withSkill(effects)], boss: { normal: null } }).skill(0).attack().hp(0);
    assert.equal(run(status('poison', 'self', { value: 10 })), 1_000);
    assert.equal(run(status('poison', 'self', { value: 10 }), status('regen', 'self', { value: 400 })), 600);
    assert.equal(run(status('noHeal', 'self'), status('poison', 'self', { value: 10 }), status('regen', 'self', { value: 400 })), 1_000);
    assert.equal(run(status('undead', 'self'), status('regen', 'self', { value: 400 })), 400);
  });

  it('不能行动的弱体：跳过攻击，也用不了技能', () => {
    const units = [withSkill(status('paralyze', 'self', { turns: 2 })), plainUnit('乙', { skills: [skill(status('noSkill', 'self'))] })];
    const battle = arena({ units }).skill(0).skill(1);
    assert.equal(battle.why({ type: 'skill', unit: 1, skill: 0 }), '还要等 5 回合');
    battle.state.units[1].recasts[0] = 0;
    assert.equal(battle.why({ type: 'skill', unit: 1, skill: 0 }), '技能封印中');
    assert.equal(battle.why({ type: 'guard', unit: 0, on: true }), '麻痹中');
    assert.ok(battle.attack().frames.some(({ title }) => title === '麻痹，不能行动'));
    assert.equal(battle.pops('foe').length, 1);
  });

  it('绝命：回合用完就倒下', () => {
    const battle = arena({ units: [withSkill(status('doom', 'self', { turns: 2 })), ...others], boss: { normal: null } }).skill(0).attack();
    assert.equal(battle.hp(0), 10_000);
    assert.equal(battle.attack().hp(0), 0);
  });

  it('最大 HP 增减', () => {
    const battle = arena({ units: [withSkill([status('hpUp', 'self', { value: 50, turns: 1 })])], boss: { normal: null } }).skill(0);
    assert.equal(battle.hp(0), 15_000);
    assert.equal(battle.attack().hp(0), 10_000);
  });

  it('前排倒下由后备补上，全部倒下就输了；可以复活再来', () => {
    const units = [...'甲乙丙丁戊'].map((id) => plainUnit(id));
    const battle = arena({ units, boss: { ...all, attack: 20_000 } }).attack();
    assert.deepEqual(battle.state.front, [4, 1, 2, 3]);
    battle.attack();
    assert.equal(battle.state.phase, 'lost');
    assert.equal(battle.why({ type: 'attack' }), '全队已经倒下');
    battle.do({ type: 'revive' });
    assert.equal(battle.state.phase, 'command');
    assert.deepEqual(battle.state.units.map(({ hp, charge }) => [hp, charge]), Array(5).fill([10_000, 100]));
  });
});

describe('练习场：预兆', () => {
  const hitsOmen = (need, rest) => omen('大招', { type: 'ct' }, { cancel: [{ kind: 'hits', need }], hurt: [{ target: 'all', times: 5 }], ...rest });

  it('CT 每回合 +1，满了就出预兆；放完重新开始攒', () => {
    const battle = arena({ boss: { ct: 2, normal: null, omens: [hitsOmen(99)] } });
    const seen = [battle.omen];
    for (let i = 0; i < 5; i += 1) seen.push(battle.attack().omen);
    assert.deepEqual(seen, [null, null, '大招', null, '大招', null]);
  });

  it('没解掉：按普攻的倍数受伤，并带上附加效果', () => {
    const battle = arena({ boss: { ct: 1, normal: null, omens: [hitsOmen(99, { effect: '灼热' })] } }).attack(2);
    isAbout(10_000 - battle.hp(0) - battle.pops('ally').find(({ note }) => note === '灼热').value, 5_000);
    assert.deepEqual(battle.statuses(0), ['burn']);
    assert.deepEqual(battle.foe.history, [{ turn: 2, move: 0, isCancelled: false, progress: [4] }]);
  });

  it('解掉之后不发动，改成普攻', () => {
    const battle = arena({ boss: { ct: 1, omens: [hitsOmen(4)] } }).attack();
    assert.equal(battle.omen, '大招');
    battle.attack();
    assert.ok(!battle.kinds().includes('special'));
    assert.ok(battle.kinds().includes('foeAttack'));
    assert.deepEqual(battle.foe.history, [{ turn: 2, move: 0, isCancelled: true, progress: [4] }]);
  });

  it('进度随行动增加，几条要求要全部满足', () => {
    const units = [plainUnit('甲', { skills: [skill([{ type: 'damage', multiplier: 100, cap: 1e6, hits: 6 }, status('defDown', 'foe'), { type: 'dispel' }])] })];
    const cancel = [{ kind: 'hits', need: 5 }, { kind: 'debuff', need: 1 }, { kind: 'dispel', need: 1 }, { kind: 'skillUse', need: 2 }];
    const battle = arena({ units, boss: { omens: [omen('开场', { type: 'turn', turn: 1 }, { cancel })] } }).skill(0);
    assert.deepEqual(battle.foe.omen.progress, [6, 1, 1, 1]);
    assert.equal(battle.foe.omen.cancelled, false);
  });

  it('不同属性、奥义次数、单次伤害的门槛', () => {
    const units = ['water', 'light', 'dark'].map((element) => plainUnit(element, { element }));
    const cancel = [{ kind: 'elements', need: 3 }, { kind: 'caCount', need: 3 }, { kind: 'hits', need: 1, threshold: 1e9 }];
    const battle = arena({ units, options: { startCharge: 100 }, boss: { normal: null, omens: [omen('开场', { type: 'turn', turn: 1 }, { cancel })] } });
    battle.state.caOn = true;
    battle.attack();
    assert.equal(battle.foe.history[0].isCancelled, false);
    const easy = arena({ units, options: { startCharge: 100 }, boss: { omens: [omen('开场', { type: 'turn', turn: 1 }, { cancel: cancel.slice(0, 2) })] } }).attack();
    assert.equal(easy.foe.history[0].isCancelled, true);
  });

  it('HP 预兆：一口气打过几个时，只出最低的那个', () => {
    const at = (name, percent) => omen(name, { type: 'hp', percents: [percent] });
    const battle = arena({ boss: { hp: 10_000_000, normal: null, omens: [at('七十', 70), at('五十', 50), at('三十', 30)] } });
    battle.foe.hp = 4_500_000;
    assert.equal(battle.attack().omen, '五十');
    battle.attack();
    assert.equal(battle.omen, null);
    battle.foe.hp = 2_900_000;
    assert.equal(battle.attack().omen, '三十');
  });

  it('接着上一个来的，优先于 CT；只在没解掉时才来的也一样', () => {
    const omens = [omen('一', { type: 'turn', turn: 1 }, { cancel: [{ kind: 'hits', need: 1 }] }), omen('二', { type: 'after', name: '一' }), omen('三', { type: 'after', name: '一', missed: true }), omen('平时', { type: 'ct' })];
    assert.equal(arena({ boss: { ct: 1, omens: [omens[0], omens[1], omens[3]] } }).attack().omen, '二');
    assert.equal(arena({ boss: { ct: 1, omens: [omens[0], omens[2], omens[3]] } }).attack().omen, '平时');
    assert.equal(arena({ boss: { ct: 1, omens: [omen('一', { type: 'turn', turn: 1 }), omens[2], omens[3]] } }).attack().omen, '三');
  });

  it('每几回合一次、解掉就不再来、越来越难', () => {
    const every = (rest) => arena({ boss: { normal: null, omens: [omen('定期', { type: 'every', turns: 2 }, { cancel: [{ kind: 'hits', need: 4 }], ...rest })] } });
    const turnsOf = (battle) => {
      const turns = [];
      for (let i = 0; i < 6; i += 1) if (battle.attack().omen) turns.push(battle.state.turn);
      return turns;
    };
    assert.deepEqual(turnsOf(every()), [2, 4, 6]);
    assert.deepEqual(turnsOf(every({ once: true })), [2]);
    const harder = every({ harderEvery: 1 }).attack(5);
    assert.equal(harder.foe.omen.times, 3);
    assert.equal(harder.attack().foe.history.at(-1).isCancelled, false);
  });

  it('打出的伤害、受到的伤害、计数、漏掉几次都能触发', () => {
    const next = (when, boss = {}) => arena({ boss: { ...boss, omens: [omen('特殊', when), ...(boss.omens ?? [])] } });
    assert.equal(next({ type: 'dealt', anyOf: [{ kind: 'damage', need: 5_000 }] }).attack().omen, '特殊');
    assert.equal(next({ type: 'dealt', anyOf: [{ kind: 'damage', need: 9_000 }] }).attack().omen, null);
    assert.equal(next({ type: 'hurt', amount: 3_000 }, { normal: { target: 'all' } }).attack().omen, '特殊');
    const rules = [{ on: 'turnEnd', effects: [{ type: 'level', name: '怒气', amount: 1 }] }];
    const byLevel = next({ type: 'level', name: '怒气', at: 2, resets: true }, { rules });
    assert.deepEqual([1, 2, 3, 4].map(() => byLevel.attack().omen), [null, '特殊', null, '特殊']);
    const missed = next({ type: 'missed', count: 2 }, { ct: 1, omens: [omen('平时', { type: 'ct' })] });
    assert.deepEqual([1, 2, 3].map(() => missed.attack().omen), ['平时', '平时', '特殊']);
  });

  it('手动指定下回合出现哪个预兆', () => {
    const battle = arena({ boss: { omens: [omen('平时', { type: 'special', text: '手动' })] } });
    assert.equal(battle.attack().omen, null);
    assert.equal(battle.do({ type: 'call', foe: 0, move: 0 }).attack().omen, '平时');
  });

  it('持续几回合的预兆：期间不攻击，每回合有事发生，到期才发动', () => {
    const lasting = { turns: 2, statuses: [status('takenCap', 'self', { value: 100, turns: null })], each: [{ type: 'damage', target: 'party', amount: 700 }], punish: { skills: ['damage'], effects: [{ type: 'damage', target: 'party', amount: 50 }] } };
    const units = [withSkill({ type: 'damage', multiplier: 100, cap: 1e6 }), ...others];
    const battle = arena({ units, boss: { omens: [omen('试炼', { type: 'turn', turn: 1 }, { cancel: [{ kind: 'hits', need: 99 }], hurt: [{ target: 'all', amount: 2_000 }], lasting })] } });
    assert.deepEqual(values(battle.skill(0).pops('foe')), [100]);
    assert.equal(battle.hp(1), 9_950);
    assert.equal(battle.attack().hp(1), 9_250);
    assert.equal(battle.omen, '试炼');
    battle.attack();
    assert.equal(battle.hp(1), 7_250);
    assert.deepEqual([battle.omen, battle.foe.statuses], [null, []]);
  });

  it('有的预兆结束之前，HP 打不下去', () => {
    const battle = arena({ boss: { hp: 100_000, normal: null, omens: [omen('最后', { type: 'hp', percents: [20] })], locks: [{ at: 20, until: '最后' }] } });
    battle.state.chainGauge = 100;
    battle.do({ type: 'fatalChain' });
    assert.equal(battle.foe.hp, 20_000);
    assert.equal(battle.attack().omen, '最后');
    battle.attack();
    battle.state.chainGauge = 100;
    assert.equal(battle.do({ type: 'fatalChain' }).state.phase, 'won');
  });

  it('旧战斗系统的 Boss 不能防御', () => {
    const battle = arena();
    battle.setup.foes[0].legacy = true;
    assert.match(battle.why({ type: 'guard', unit: 0, on: true }), /旧战斗系统/);
  });
});

describe('练习场：敌人的机制', () => {
  it('计数每级改变数值，到了指定级数触发效果', () => {
    const marks = [
      { name: '护甲', start: 2, max: 3, perLevel: { defense: 50 }, reach: [{ at: 0, effects: [status('defDown', 'self', { value: 50 })] }] },
      { name: '侵蚀', on: 'party', start: 1, perLevel: { attack: -50 } },
    ];
    const rules = [{ on: 'each', each: { kind: 'hits', need: 4 }, effects: [{ type: 'level', name: '护甲', amount: -1 }] }];
    const battle = arena({ boss: { marks, rules } }).attack();
    // 防御 +100%，我方攻击 -50%。
    isAbout(values(battle.pops('foe'))[0], (1_500 * 0.5) / 2);
    assert.equal(battle.foe.levels.护甲, 1);
    battle.attack();
    assert.deepEqual(battle.foe.statuses.map(({ id }) => id), ['defDown']);
  });

  it('HP 降到某个比例、一回合没做到要求', () => {
    const rules = [
      { on: 'hp', percents: [50], effects: [status('atkUp', 'self', { value: 100 })] },
      { on: 'turnEnd', when: { unless: { kind: 'hits', need: 5 } }, effects: [{ type: 'level', name: '不满' }] },
    ];
    const battle = arena({ boss: { hp: 10_000, rules, marks: [{ name: '不满' }] } }).attack();
    assert.deepEqual(battle.foe.statuses.map(({ id }) => id), ['atkUp']);
    assert.equal(battle.foe.levels.不满, 1);
  });

  it('形态轮流变换', () => {
    const marks = [{ name: '形态', start: 1, min: 1, max: 3, wraps: true, labels: { 1: '火', 2: '水', 3: '风' } }];
    const battle = arena({ boss: { marks, rules: [{ on: 'turnEnd', effects: [{ type: 'level', name: '形态', amount: 1 }] }] } });
    assert.deepEqual([1, 2, 3].map(() => battle.attack().foe.levels.形态), [2, 3, 1]);
    assert.ok(battle.pops('foe', 0, 'level').some(({ text }) => text === '形态：火'));
  });

  it('反射、单次伤害上限、属性免疫的弱体', () => {
    const rules = [{ on: 'battleStart', effects: [status('reflect', 'self', { value: 300, turns: null }), status('takenCap', 'self', { value: 1_000, turns: null })] }];
    const battle = arena({ units: [withSkill(status('blind', 'foe'))], boss: { rules, normal: null, immune: ['blind'] } }).attack();
    assert.deepEqual(values(battle.pops('foe')), [1_000]);
    assert.equal(battle.hp(0), 9_700);
    assert.equal(battle.skill(0).pops('foe', 0, 'status')[0].blocked, '免疫');
  });

  it('弱体耐性 100 时打不中，敌人的驱散无效挡一次', () => {
    const units = [plainUnit('甲', { skills: [skill(status('atkDown', 'foe')), skill({ type: 'dispel' }, { recast: 1 })] })];
    const rules = [{ on: 'battleStart', effects: [status('atkUp', 'self', { turns: null }), status('dispelGuard', 'self')] }];
    const battle = arena({ units, boss: { resist: 100, rules } }).skill(0);
    assert.equal(battle.pops('foe', 0, 'status')[0].blocked, 'MISS');
    battle.skill(0, 1);
    assert.deepEqual(battle.foe.statuses.map(({ id }) => id), ['atkUp']);
    battle.attack().skill(0, 1);
    assert.deepEqual(battle.foe.statuses, []);
  });

  it('减速让 CT 少一格，恐惧时 CT 不涨', () => {
    const units = [plainUnit('甲', { skills: ['slow', 'fear'].map((id) => skill(status(id, 'foe', { turns: 1 }))) })];
    const battle = arena({ units, boss: { ct: 5, immune: [] } }).attack(2);
    assert.equal(battle.foe.ct, 2);
    assert.equal(battle.skill(0, 0).foe.ct, 1);
    assert.equal(battle.skill(0, 1).attack().foe.ct, 1);
  });

  it('其他玩家每回合帮忙打', () => {
    const battle = arena({ units: [plainUnit('甲')], options: { othersDamage: 5 } }).do({ type: 'guard', unit: 0, on: true }).attack();
    assert.equal(battle.foe.hp, 95_000_000);
  });

  it('多个敌人：选中的倒下后自动换目标，全部倒下才算赢', () => {
    const small = (id) => ({ id, name: id, element: 'fire', hp: 3_000, attack: 100, ct: null });
    const battle = arena({ bosses: [small('左'), small('右')] }).do({ type: 'target', foe: 1 }).attack();
    assert.deepEqual([battle.state.foes[1].hp, battle.state.phase], [0, 'command']);
    battle.attack(2);
    assert.equal(battle.state.phase, 'won');
  });
});

describe('练习场：战况', () => {
  const units = [withSkill([{ type: 'damage', multiplier: 100, cap: 1e6, hits: 3 }, status('atkUp', 'party')]), ...others];

  it('执行指令不改动原来的战况，所以可以撤销', () => {
    const battle = arena({ units });
    const before = JSON.stringify(battle.state);
    const { state } = act(battle.setup, battle.state, { type: 'skill', unit: 0, skill: 0 });
    assert.equal(JSON.stringify(battle.state), before);
    assert.notEqual(JSON.stringify(state), before);
  });

  it('同一个种子结果一样，换种子就不一样', () => {
    const play = (seed) => JSON.stringify(arena({ units, seed }).skill(0).attack(3).state.foes);
    assert.equal(play(5), play(5));
    assert.notEqual(play(5), play(6));
  });

  it('战况能存成 JSON，读回来接着打结果一样', () => {
    const battle = arena({ units }).skill(0).attack();
    const saved = JSON.parse(JSON.stringify(battle.state));
    assert.deepEqual(saved, battle.state);
    assert.deepEqual(act(battle.setup, saved, { type: 'attack' }).state, act(battle.setup, battle.state, { type: 'attack' }).state);
  });

  it('不记录画面时结果相同', () => {
    const battle = arena({ units });
    const silent = act(battle.setup, battle.state, { type: 'attack' }, { record: false });
    assert.equal(silent.frames, null);
    assert.deepEqual(silent.state, act(battle.setup, battle.state, { type: 'attack' }).state);
  });

  it('记下每个人打了多少', () => {
    const battle = arena({ units, options: { startCharge: 100 } }).skill(0).attack();
    assert.ok(battle.state.units[0].dealt.skill > 0 && battle.state.units[1].dealt.ca > 0 && battle.state.shared.chain > 0);
    const total = [...battle.state.units.map(({ dealt }) => dealt), battle.state.shared].flatMap(Object.values).reduce((sum, value) => sum + value, 0);
    assert.equal(battle.foe.hp, 100_000_000 - total);
  });
});

describe('练习场：策略库的每个 Boss 都能从头打到尾', () => {
  const { pack } = readPack(SAMPLE_PACK);
  const catalog = { characters: byId(pack.characters), weapons: byId(pack.weapons), summons: byId(pack.summons) };
  /** 有利属性的示例队伍，能用的都用；全灭了就复活再来。 */
  function playThrough(foe, maxTurns) {
    const [element] = ['fire', 'water', 'earth', 'wind', 'light', 'dark'].filter((own) => weakTo(own) === foe.element).concat('dark');
    const battle = new Arena(createSetup({ team: sampleTeam(element), catalog, foes: [foe], options: { othersDamage: 3 } }), 3);
    const tryAll = (commands) => {
      for (const command of commands) if (battle.state.phase === 'command' && !refusal(battle.setup, battle.state, command)) battle.do(command);
    };
    while (battle.state.phase !== 'won' && battle.state.turn < maxTurns) {
      if (battle.state.phase === 'lost') battle.do({ type: 'revive' });
      tryAll(battle.state.front.flatMap((unit) => (unit === null ? [] : battle.setup.units[unit].skills.map((_, skill) => ({ type: 'skill', unit, skill })))));
      tryAll([...battle.setup.summons.map((_, index) => ({ type: 'summon', index })), { type: 'fatalChain' }, { type: 'attack' }]);
      check(battle);
    }
    return battle;
  }

  /** 任何时候战况都要说得通。 */
  function check({ state, setup, frames }) {
    const text = JSON.stringify([state, frames]);
    assert.ok(!/NaN|Infinity/.test(text) && !text.includes(':null,"hp"'), setup.foes[0].name);
    assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
    for (const { hp, charge } of state.units) assert.ok(Number.isInteger(hp) && hp >= 0 && charge >= 0 && charge <= 100);
    assert.ok(state.foes[0].hp >= 0 && state.foes[0].hp <= setup.foes[0].hp);
  }

  for (const guide of LIBRARY) {
    it(guide.zh, () => {
      const { state, setup } = playThrough(libraryFoe(guide), 80);
      assert.equal(state.phase, 'won');
      assert.ok(state.foes[0].history.length > 0, '一个预兆都没出现');
      // 每种伤害都打得出来，不会有谁一下都没打。
      assert.ok(setup.units.length === 6 && Object.keys(state.units[1].dealt).length >= 2);
    });
  }
});
