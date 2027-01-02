/** 练习场的武器盘：加护、哪些技能对谁有用、各项合计，以及在战斗里怎么起作用。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeAura, describeGridSkill, describeSum } from '../src/core/practice/grid-text.js';
import { aurasFor, changesIn, gridFor, heldBy, levelOf, passivesFrom } from '../src/core/practice/grid.js';
import { skillList } from '../src/core/damage/skill-kinds.js';
import { STATUS_BOOK } from '../src/core/practice/status-book.js';
import { arena, load, plainUnit, STILL } from './practice-arena.js';

const near = (actual, expected, tolerance = 0.005) => assert.ok(Math.abs(actual - expected) <= expected * tolerance, `${actual} 应该接近 ${expected}`);
const use = (id, rest) => ({ name: id, parts: [{ ...skillList().get(id), ...rest }], unread: [] });
const plain = (gains, rest) => ({ name: '', parts: [{ type: '自定义', aura: null, gains, ...rest }], unread: [] });
const weapon = (id, skills, rest) => ({ id, name: id, element: 'water', kind: 'sword', skills, ...rest });
const WATER = { element: 'water', kinds: ['sword'] };
const grid = (weapons, { unit = WATER, auras = [], skillLevel, ...moment } = {}) => gridFor(unit, { weapons, auras, skillLevel }).sumAt({ hpPercent: 100, turn: 1, hpMax: 20_000, ...moment });

describe('练习场：武器盘和加护', () => {
  it('加护按属性分开加，直接给的加成也是', () => {
    const lines = [{ element: 'water', magna: 120 }, { element: 'any', mods: { hp: 10 } }, { element: 'fire', magna: 100 }, { element: 'water', magna: 30, odious: 20, mods: { element: 80, hp: 5 } }];
    assert.deepEqual(aurasFor('water', lines), { aura: { normal: 0, magna: 150, odious: 20 }, mods: { hp: 15, element: 80 } });
  });

  it('技能等级：自动是每把武器练满时的，也可以统一指定', () => {
    assert.deepEqual([levelOf({ skillLevel: 20 }), levelOf({}), levelOf({ skillLevel: 20 }, 10), levelOf({ skillLevel: 20 }, 'auto')], [20, 15, 10, 20]);
    const weapons = [weapon('a', [use('normal-might-big')], { skillLevel: 20 }), weapon('b', [use('normal-might-big', { level: 10 })])];
    // 技能自己写了等级的用自己的。
    assert.deepEqual(grid(weapons).bonuses, { normal: 35 });
    assert.deepEqual(grid(weapons, { skillLevel: 15 }).bonuses, { normal: 33 });
  });

  it('同属性的队员才有份；写着对谁有用的看那个，主手技能只在第一把', () => {
    const shield = (rest) => plain([{ key: 'cap', value: 5 }], rest);
    const fire = { element: 'fire', kinds: ['bow'] };
    const weapons = [weapon('a', [shield(), shield({ among: [] }), shield({ among: ['sword'] }), shield({ isMainOnly: true })]), weapon('b', [shield({ element: 'fire' }), shield({ isMainOnly: true })])];
    assert.deepEqual([grid(weapons).bonuses, grid(weapons, { unit: fire }).bonuses], [{ cap: 20 }, { cap: 10 }]);
  });

  it('主手的「加强武器技能」先算进加护', () => {
    const lift = plain([{ key: 'magnaAura', value: 30 }], { isMainOnly: true, among: [] });
    const at = (first, second) => gridFor(WATER, { weapons: [weapon('a', [first]), weapon('b', [second])], auras: [{ element: 'water', magna: 100 }] });
    assert.equal(at(lift, use('magna-verity-big')).aura.magna, 130);
    assert.deepEqual(at(lift, use('magna-verity-big')).sumAt({ hpPercent: 100 }).bonuses, { crit: 23 });
    assert.deepEqual(at(use('magna-verity-big'), lift).aura.magna, 100);
  });

  it('数盘里有几把：同系列的、同一把的、技能有几种', () => {
    const epic = Array.from({ length: 3 }, (_, i) => weapon(`e${i}`, i === 0 ? [use('grand-epic')] : [], { series: ['epic'] }));
    assert.equal(grid(epic).bonuses.ex, 3 * grid(epic.slice(0, 1)).bonuses.ex);
    const same = (entry) => Array.from({ length: 3 }, (_, i) => weapon(`r${i}`, i === 0 ? [use('resonator')] : [], { entry: entry ?? `r${i}` }));
    assert.deepEqual([grid(same('one')).bonuses.ex, grid(same()).bonuses.ex], [40, undefined]);
    // 神石系和方阵系的同一种、同样大小的算一种。
    const sizes = ['small', 'medium', 'big', 'massive', 'ancestral'];
    const one = ['quintessence', 'strike', 'arts', 'excelsior', 'fixed-pact', 'fixed-crux', 'spectacle', 'impulse'].map((id) => use(id));
    const might = (frame, count) => sizes.slice(0, count).map((size) => use(`${frame}-might-${size}`));
    const cap = (...skills) => grid([weapon('v', [use('valuables'), ...skills])]).bonuses.specialCap;
    assert.deepEqual([cap(...one, ...might('normal', 5), ...might('magna', 3)), cap(...one, ...might('normal', 5), use('normal-aegis-big'))], [undefined, 7]);
  });

  it('开场的护盾、开场和每回合扣的 HP 换成被动，其余的是常驻的变化', () => {
    const others = { hp: 20, defense: 10, startShield: 1350, startLoss: 20, turnLoss: 5 };
    assert.deepEqual(changesIn(others), { defense: 10 });
    assert.deepEqual(passivesFrom(others).map(({ on, where }) => [on, where]), [['battleStart', undefined], ['battleStart', 'both'], ['turnEnd', undefined]]);
    assert.deepEqual(passivesFrom({ defense: 10 }), []);
  });

  it('像被动那样发动的，只有主手的和不限主手的算数', () => {
    const held = (name, isMainOnly) => ({ name, parts: [], unread: [], held: { passives: [{ name }], traits: [{ name }], isMainOnly } });
    const { passives, traits } = heldBy([weapon('a', [held('主手一', true)]), null, weapon('b', [held('主手二', true), held('都行', false)])]);
    assert.deepEqual([passives, traits].map((list) => list.map(({ name }) => name)), [['主手一', '都行'], ['主手一', '都行']]);
  });
});

describe('练习场：武器技能的说明', () => {
  const tell = (skill, rest) => describeGridSkill(skill, { element: 'water', level: 15, statuses: STATUS_BOOK, ...rest });
  const part = (id, rest) => tell({ parts: [{ ...skillList().get(id), ...rest }] });

  it('写出加多少、随什么变、受哪种加护增强', () => {
    assert.deepEqual(part('magna-might-big'), { lines: ['方阵攻刃 +18%'], remarks: [], unknown: [], note: '技能等级 15，受方阵系加护增强' });
    assert.deepEqual(part('normal-stamina-big').lines, ['通常浑身 +15%（HP 满时，越低越弱）']);
    assert.deepEqual(part('normal-enmity-big').lines, ['通常背水 +36.9%（HP 快没有时，越高越弱）']);
    assert.deepEqual(part('normal-progression-big').lines, ['属性攻击 +1.2%（每过一回合，最多 15%）']);
    assert.deepEqual(part('convergence').lines, ['盘里同一种武器有 4 把以上时，EX 攻刃 +40%、防御 +25%、特殊伤害上限 +7%']);
    assert.deepEqual(part('normal-tyranny-massive').lines, ['通常攻刃 +23%、最大 HP -10%']);
  });

  it('对谁有用的写在后面；几部分不一样时各写各的', () => {
    assert.equal(part('normal-might-big', { element: 'fire' }).note, '技能等级 15，受通常系加护增强，只对火属性的队员有效');
    assert.equal(part('normal-might-big', { among: ['sword'], isGuess: true }).note, '技能等级 15，受通常系加护增强，只对擅长剑的队员有效，数值是估计的');
    const mixed = tell({ parts: [{ type: '', aura: null, gains: [{ key: 'cap', value: 7 }] }, { type: '', aura: null, gains: [{ key: 'chargeGain', value: 20 }], among: ['leader'], isMainOnly: true }] });
    assert.deepEqual(mixed, { lines: ['伤害上限 +7%', '奥义槽上升量 +20%［只对主角有效，只在主手有效］'], remarks: [], unknown: [], note: '' });
  });

  it('没读懂的照写原文，空着的一格提示要装钥匙', () => {
    assert.deepEqual(tell({ parts: [], unread: ['Boost to something'] }).unknown, ['Boost to something']);
    assert.deepEqual(tell({ parts: [], text: 'Some text' }).unknown, ['Some text']);
    const gate = tell({ parts: [], isGate: true, text: 'A gate to …' });
    assert.deepEqual([gate.unknown, gate.remarks.length], [[], 1]);
  });

  it('合计的一项和加护的一条', () => {
    assert.deepEqual(describeSum('magnaAura', 170), { label: '方阵系武器技能的效果', text: '170%' });
    assert.deepEqual(describeSum('supplement', 50_000), { label: '与伤加算', text: '50,000' });
    assert.deepEqual(describeSum('hp', -10), { label: '最大 HP', text: '-10%' });
    assert.equal(describeAura({ element: 'fire', normal: 140, mods: { element: 20 } }), '火属性：通常系武器技能的效果 +140%、属性攻击 +20%');
    assert.equal(describeAura({ element: 'any', mods: { hp: 10 } }), '全部属性：最大 HP +10%');
  });
});

describe('练习场：武器技能在战斗里', () => {
  /** 一把水属性的剑，技能自己写加多少。 */
  const armed = (mods, { boss, unit, ...rest } = {}) => arena({ units: [plainUnit('甲', unit)], boss: { ...STILL, ...boss }, weapons: [{ id: 'w', name: '剑', element: 'water', attack: 10_000, hp: 0, skills: [{ name: '技能', mods }] }], ...rest });
  const dealt = (mods, play = (battle) => battle.attack(), rest = {}) => play(armed(mods, rest)).pops('foe').reduce((sum, { value }) => sum + value, 0);

  it('有利属性伤害、暴击伤害在衰减之后再乘；没有利就不算', () => {
    const base = dealt({});
    near(dealt({ strongAmplify: 20 }), base * 1.2);
    assert.equal(dealt({ strongAmplify: 20 }, undefined, { boss: { element: 'water' } }), dealt({}, undefined, { boss: { element: 'water' } }));
    const crit = dealt({ crit: 100 });
    near(dealt({ crit: 100, critAmplify: 10 }), crit * 1.1);
    near(dealt({ crit: 100, critSupplement: 30_000 }), crit + 30_000);
  });

  it('敌人「受到的伤害增加」放大衰减之后的伤害，不放大与伤加算', () => {
    const cursed = { boss: { rules: [{ on: 'battleStart', effects: [{ type: 'status', status: 'takenUp', target: 'self', value: 50, turns: null }] }] } };
    const base = dealt({});
    near(dealt({}, undefined, cursed), base * 1.5);
    near(dealt({ supplement: 30_000 }, undefined, cursed), base * 1.5 + 30_000);
  });

  it('单次伤害封顶看打的是谁，特殊奥义上限推的是它', () => {
    const charge = (battle) => { battle.state.units[0].charge = 100; return battle.attack(); };
    const huge = { attack: 50_000_000, ca: { multiplier: 1_250, cap: 3_370_000 } };
    const most = (mods, ceiling) => dealt({ caAmplify: 400, ...mods }, charge, { unit: huge, boss: { ceiling } }) / 10_000;
    near(most({}, 'low'), 660, 0.01);
    near(most({}, 'high'), 1_310, 0.01);
    near(most({ specialCaCap: 10 }, 'high'), 1_441, 0.01);
    assert.ok(most({}, 'none') > 1_500);
  });

  it('第三下的追击只加在三连击的第三下，奥义追击只加在奥义上', () => {
    const triple = { unit: { ta: 100 } };
    near(dealt({ thirdEcho: 60 }, undefined, triple), dealt({}, undefined, triple) * (1 + 0.6 / 3), 0.03);
    assert.equal(dealt({ thirdEcho: 60 }), dealt({}));
    const charged = (mods) => dealt(mods, (battle) => { battle.state.units[0].charge = 100; return battle.attack(); });
    // 武器技能给的奥义追击最多 20%。
    for (const caEcho of [20, 30]) near(charged({ caEcho }), charged({}) * 1.2, 0.03);
    assert.equal(dealt({ caEcho: 20 }), dealt({}));
  });

  it('连锁伤害也能在衰减之后再乘', () => {
    const chain = (mods) => {
      const battle = arena({ units: [plainUnit('甲'), plainUnit('乙')], boss: STILL, weapons: [{ id: 'w', name: '剑', element: 'water', attack: 10_000, hp: 0, skills: [{ mods }] }] });
      for (const unit of battle.state.units) unit.charge = 100;
      battle.attack();
      return battle.frames.filter(({ kind }) => kind === 'chain').flatMap(({ pops }) => pops).reduce((sum, { value = 0 }) => sum + value, 0);
    };
    near(chain({ chainAmplify: 50 }), chain({}) * 1.5, 0.02);
  });

  it('防御、受到治疗上限这些也起作用：挨打变轻', () => {
    const hurt = (mods) => { const battle = armed(mods, { boss: { normal: undefined, attack: 4_000 } }); battle.attack(); return battle.setup.units[0].hp - battle.hp(0); };
    near(hurt({ defense: 100 }), hurt({}) / 2, 0.08);
  });

  it('开场扣 HP、每回合扣 HP、开场护盾', () => {
    const battle = (id, unit) => arena({ units: [plainUnit('甲', { hp: 20_000, ...unit })], boss: STILL, weapons: [{ id: 'w', name: '剑', element: 'water', attack: 10_000, hp: 0, skills: [{ use: id }] }] });
    assert.equal(battle('normal-bloodshed-big').hp(0), 16_000);
    const insignia = battle('normal-insignia-big');
    assert.equal(insignia.hp(0), 20_000);
    assert.equal(insignia.attack().hp(0), 19_000);
    assert.deepEqual(battle('preemptive-barrier').statuses(0), ['shield']);
  });
});

describe('练习场：资料包里的武器技能', () => {
  const packed = (skill) => load({ weapons: [{ id: 'w', name: '剑', element: 'water', skills: [skill] }] }).weapons[0].skills[0];

  it('用现成的：名字和数值照表，等级没写的是 15', () => {
    const { name, parts } = packed({ use: 'magna-stamina-big' });
    assert.deepEqual([name, parts[0].level, parts[0].aura], ['方阵浑身（大）', 15, 'magna']);
  });

  it('自己写加多少：状态能改的项目都能用，可以写受哪种加护增强', () => {
    const { name, parts } = packed({ name: '守护', aura: 'odious', mods: { defense: 20, cap: 5 } });
    assert.deepEqual([name, parts], ['守护', [{ type: '守护', aura: 'odious', gains: [{ key: 'defense', value: 20 }, { key: 'cap', value: 5 }], level: 15 }]]);
  });

  it('编号写错时列出相近的，加成写错时列出能用的', () => {
    assert.throws(() => packed({ use: 'magna-stamina-large' }), /没有「magna-stamina-large」这种武器技能，相近的有：magna-stamina-/);
    assert.throws(() => packed({ mods: { luck: 1 } }), /没有这个项目，可以用：/);
  });

  it('单下的伤害不用写打几下', () => {
    const battle = arena({ units: [plainUnit('甲', { skills: [{ name: '斩', recast: 5, effects: [{ type: 'damage', target: 'foe', multiplier: 100, cap: 100_000 }] }] })], boss: STILL });
    assert.equal(battle.skill(0).pops('foe').length, 1);
  });
});
