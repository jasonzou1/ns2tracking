/** wiki 资料库里的武器技能：效果量表、英文说明、要装钥匙的格子。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { alternatesIn, createSpreader } from '../src/core/library/alternates.js';
import { readRows } from '../src/core/library/entries.js';
import { readWeaponSkill } from '../src/core/library/read-weapons.js';
import { readSkillRows } from '../src/core/library/skill-rows.js';
import { slotsOf } from '../src/core/library/weapon-slots.js';

describe('武器技能的效果量表', () => {
  const row = (level, value, rest) => ({ skill_name: 'Might', frame: 'Normal', size: 'Big', skill_level: level, value_text: value, notes: '', ...rest });

  it('一行一个数值，合成每种技能每种大小一条；没有数据的是 null', () => {
    const { kind, entries, problems } = readRows([row('1', '6%'), row('10', '15%'), row('15', '18%Verification needed.'), row('20', '?'), row('25', '')]);
    assert.equal(kind, 'skills');
    assert.deepEqual(problems, []);
    assert.deepEqual(entries, [{ kind: 'Might', frames: ['normal'], size: 'big', values: [[6, 15, 18]] }]);
  });

  it('几种效果先后列出来的、交替列出来的都分得开', () => {
    const one = (size, cells) => readSkillRows(cells.map(([level, value]) => row(level, value, { skill_name: 'Majesty', size }))).entries[0].values;
    const expected = [[8, 17], [5, 10]];
    assert.deepEqual(one('Big', [['1', '8%'], ['10', '17%'], ['1', '5%'], ['10', '10%']]), expected);
    assert.deepEqual(one('Medium', [['1', '8%'], ['1', '5%'], ['10', '17%'], ['10', '10%']]), expected);
  });

  it('按 HP 列的、只有一把武器用的不收；浑身只要系数；不认识的乘区写进报告', () => {
    const { entries, problems } = readSkillRows([
      row('15', '15%', { skill_name: 'Stamina', notes: 'at HP 100%' }),
      row('', '56.4', { skill_name: 'Stamina', notes: 'Stamina coefficient; see formula' }),
      row('15', '30%', { notes: 'variant of one weapon' }),
      row('15', '30%', { frame: 'Strange' }),
      row('15', '105,000', { skill_name: 'Spectacle', frame: '', size: '' }),
    ]);
    assert.deepEqual(entries, [{ kind: 'Stamina', frames: ['normal'], size: 'big', coefficient: 56.4 }, { kind: 'Spectacle', frames: [], values: [[null, null, 105_000]] }]);
    assert.deepEqual(problems, ['Might：不认识的乘区「Strange」']);
  });
});

describe('武器技能的说明', () => {
  const read = (name, text, element = 'fire') => readWeaponSkill({ name, text }, element);
  /** 每一部分：对谁、加什么。 */
  const gainsOf = ({ parts }) => parts.map(({ gains }) => Object.fromEntries(gains.map(({ key, value, values }) => [key, value ?? values?.[2]])));

  it('前缀决定受哪种加护增强，大小看说明，没有的用最接近的', () => {
    const parts = [
      read("Hellfire's Might", "Big boost to fire allies' ATK"),
      read("Ironflame's Might", "Medium boost to fire allies' ATK"),
      read("Taboo Doomfire's Might II", "Medium boost to fire allies' ATK"),
      read("Sun's Might", "Big boost to fire allies' ATK"),
      read("Firestorm's Might", "Massive boost to Fire allies' ATK"),
    ].map(({ parts: [part] }) => [part.aura, part.gains[0].key, part.gains[0].values[2], part.isGuess ?? false]);
    assert.deepEqual(parts, [['normal', 'normal', 18, false], ['magna', 'magna', 14.5, false], ['odious', 'odious', 17.4, false], [null, 'ex', 18, false], ['normal', 'normal', 33, false]]);
  });

  it('罗马数字让「大」再大一级；只写了升级后的名字的也认得', () => {
    assert.deepEqual(gainsOf(read("Hellfire's Might II", "Big boost to fire allies' ATK")), [{ normal: 20 }]);
    assert.deepEqual(gainsOf(read("Fire's Verity", "Small boost to fire allies' critical hit rate. Upgraded at level 120 to Hellfire's Verity (Medium boost).")), [{ crit: 6.5 }]);
  });

  it('写着「N 级时升级成」的用最后的样子，「also」的再加上去', () => {
    const upgraded = read('Blade', "10% boost to fire allies' DMG cap. Upgraded at level 150 to Blade II: 15% boost to fire allies' DMG cap. Upgraded at level 240 to Blade III: Also 5% boost to fire allies' skill DMG cap.");
    assert.deepEqual(gainsOf(upgraded), [{ cap: 15 }, { skillCap: 5 }]);
    assert.deepEqual(upgraded.unread, []);
  });

  it('写明数值的照抄，攻击是 EX 乘区', () => {
    assert.deepEqual(gainsOf(read('Quiet Guard', "7% boost to fire allies' DMG cap")), [{ cap: 7 }]);
    assert.deepEqual(gainsOf(read('Edge', "40% boost to Fire allies' ATK (Multiplier: EX), 10% boost to DMG cap")), [{ ex: 40, cap: 10 }]);
    assert.deepEqual(gainsOf(read('Chain', "30% boost to Fire allies' charge bar gain and supplement CA DMG (DMG cap: 400000). Amplify chain DMG by 50%.")), [{ caSupplement: 400_000, chargeGain: 30 }, { chainAmplify: 50 }]);
    // 六龙武器的「每级 0.1%」写在括号里，不是补充说明。
    const [{ gains: [gain] }] = read("Wilnas's Firestorm", "Boost to Fire allies' ATK (0.1% per turn per skill level, Max: 25%, Modifier: EX) based on number of turns passed.").parts;
    assert.deepEqual([gain.key, gain.most], ['ex', 25]);
  });

  it('对谁有用：没写就是同属性的队员；写着别的属性、擅长武器、全体、主角的各自分开', () => {
    const whom = (text, name = 'Blessing') => { const { among, element } = read(name, text).parts[0]; return { among, element }; };
    assert.deepEqual(whom("7% boost to fire allies' DMG cap"), { among: undefined, element: undefined });
    assert.deepEqual(whom("Big boost to Water allies' ATK", "Tsunami's Might"), { among: undefined, element: 'water' });
    assert.deepEqual(whom("Big boost to sabre-specialty allies' ATK and max HP", 'Gladius Rubell'), { among: ['sword'], element: undefined });
    assert.deepEqual(whom("10% boost to all allies' DMG cap"), { among: [], element: undefined });
    assert.deepEqual(whom('When main weapon (MC only): 20% boost to charge bar gain.'), { among: ['leader'], element: undefined });
  });

  it('「When main weapon」管到后面的每一句，升级之后没重写的也还在', () => {
    const isMain = (text) => read('Oath', text).parts.map(({ isMainOnly }) => isMainOnly ?? false);
    assert.deepEqual(isMain("When main weapon: Amplify Fire allies' NA DMG by 30%. 200% hit to Fire allies' charge bar gain."), [true, true]);
    assert.deepEqual(isMain("7% boost to fire allies' DMG cap. When main weapon (MC only): 20% boost to charge bar gain."), [false, true]);
    assert.deepEqual(isMain('When main weapon (MC only): DMG skills activate twice. Upgraded at level 150 to Oath II: DMG skills activate twice. 40% boost to skill DMG.'), [true]);
  });

  it('还要别的条件的不算，写进没有模拟的；几率和强度不拆开', () => {
    for (const text of ['When main weapon and superior element, you have 20% / 100% boost to critical hit rate', 'When main weapon and foe is in Break: 20% boost to DMG cap', "20% boost to fire allies' DMG cap in Arcarum"]) {
      const { parts, unread } = read('Mastery', text);
      assert.deepEqual([parts, unread.length], [[], 1], text);
    }
  });

  it('升级的说明只写了变了的部分时，原来的效果也列进没有模拟的', () => {
    const { parts, unread } = read('Rite', 'When main weapon (MC only): CA activates twice when MC has 10 or more buffs. Upgraded at level 220 to Rite II: Hit number increases with each activation.');
    assert.deepEqual([parts, unread], [[], ['Hit number increases with each activation', 'CA activates twice when MC has 10 or more buffs']]);
  });

  it('一句里几种效果分开读，没读懂的那半句单独列出来', () => {
    const { parts, unread } = read("Inferno's Trium", "Medium boost to fire allies' multiattack rate / Small boost to healing of cats");
    assert.deepEqual([parts.length, unread], [1, ['Small boost to healing of cats']]);
    assert.deepEqual(read('Mystery Thing', 'Boost to something nobody knows.').unread, ['Boost to something nobody knows']);
  });

  it('究极武器的数值比同样大小的高，按擅长的武器给', () => {
    const { parts } = read('Gladius Ars', "Big boost to sabre-specialty allies' ATK and max HP / Big boost to sabre-specialty allies' critical hit rate when superior element.");
    assert.deepEqual(parts.map(({ gains }) => gains.map(({ key, values }) => [key, values[3]])), [[['ex', 25], ['hp', 20]], [['crit', 20]]]);
  });

  it('加护达到 280% 才有的；奥义多出来的效果另外放', () => {
    const { parts, ca } = read("Strife's Godstrike II", "10% boost to Fire allies' NA DMG cap, supplement NA DMG (Special) (DMG cap: 20000), amplify superior elemental DMG by 30%, and 30% reduced DMG taken from Wind. (Activates when any of Fire Omega, Fire Taboo, or Fire Optimus weapon skills have a boost of 280% or above.) Additional CA effect: All Fire allies gain 10% Bonus Fire DMG (Duration: 3.5 turns).");
    assert.deepEqual([parts[0].needs, parts[0].gains.map(({ key, value }) => [key, value])], [{ boost: 280 }, [['attackCap', 10], ['attackSupplement', 20_000], ['strongAmplify', 30]]]);
    assert.deepEqual(ca.effects.map(({ status, value }) => [status, value]), [['echo', 10]]);
  });

  it('像被动那样发动的：开场的、主手的', () => {
    assert.deepEqual(read('Starter', 'At start of battle: All allies gain Shield (3000).').held, { traits: [{ on: 'battleStart', effects: [{ type: 'status', status: 'shield', value: 3000, target: 'party' }] }], isMainOnly: false });
    const dodge = read('Step', 'When main weapon (MC only): Upon dodging, 4-hit, 200% superior elemental DMG to random foes (DMG cap: ~200000 per hit) at end of turn.');
    assert.deepEqual([dodge.held.isMainOnly, dodge.held.traits[0].on, dodge.unread], [true, 'dodged', []]);
  });

  it('空着的一格没有效果', () => {
    for (const text of ['A gate to the summits of power locked within ultima weapons.', 'A symbol of apocalyptic corruption. Empowered by a chosen pendulum.']) assert.deepEqual([read('Gate', text).isGate, read('Gate', text).parts], [true, []]);
  });
});

describe('武器技能的格子', () => {
  const skill = (name, text = '') => ({ name, text });
  const namesIn = (slots) => slots.map((slot) => slot.map(({ name }) => name));
  const gate = skill('Gate of Omnipotence', 'A gate to the summits of power locked within Ultima weapons.');

  it('说明后面列出的几种拆成单独的技能，不受括号和写法影响', () => {
    const listed = alternatesIn({ text: `${gate.text} (Unlocks at level 200. Alternate skills: Fulgor Fortis - 10% boost to DMG cap; Fulgor Sanatio - 50% boost to healing cap)` });
    assert.deepEqual(listed, [{ name: 'Fulgor Fortis', text: '10% boost to DMG cap', isAlternate: true }, { name: 'Fulgor Sanatio', text: '50% boost to healing cap', isAlternate: true }]);
    const emblems = alternatesIn({ text: "Gain its power by using emblems. Alternates: Saint's Humanity (Use Emblem of Humanity: When main weapon: 25% boost to debuff resistance (MC Only)); Saint's Divinity (Use Emblem of Divinity: When main weapon: Immunity.)." });
    assert.deepEqual(emblems.map(({ name, text }) => [name, text]), [["Saint's Humanity", 'When main weapon: 25% boost to debuff resistance (MC Only)'], ["Saint's Divinity", 'When main weapon: Immunity.']]);
    assert.deepEqual(alternatesIn({ text: '10% boost to DMG cap' }), []);
  });

  it('只列了名字的，说明从写得最全的武器搬来，属性换成自己的', () => {
    const full = { id: 'Ultima_A', element: 'fire', skills: [skill('Gladius Rubell', "Big boost to ATK (Alternate skills: Gladius Dominion - Big boost to sabre-specialty Fire allies' ATK, less from Wind)")] };
    const brief = { id: 'Ultima_B', element: 'water', skills: [skill('Gladius Rubell', 'Big boost to ATK (Alternate skills: Gladius Dominion)')] };
    const spread = createSpreader([full, brief]);
    assert.deepEqual(spread(brief).skills[1], { name: 'Gladius Dominion', text: "Big boost to sabre-specialty Water allies' ATK, less from Fire", isAlternate: true });
  });

  it('连名字也没列的格子，照装同一种钥匙的武器补全', () => {
    const listing = { id: 'Axe_(Fire)', element: 'fire', skills: [skill('Cut'), { ...gate, text: `${gate.text} Alternate skills: Fulgor Fortis - 10% boost to Fire allies' DMG cap; Fulgor Elatio - 10% boost to charge bar gain` }] };
    const blank = { id: 'Bow_(Dark)', element: 'dark', skills: [skill('Shot'), gate] };
    const plain = { id: 'Stick', element: 'dark', skills: [skill('Hit')] };
    const spread = createSpreader([listing, blank, plain]);
    assert.deepEqual(spread(blank).skills.map(({ name, text }) => [name, text]), [
      ['Shot', ''],
      [gate.name, gate.text],
      ['Fulgor Fortis', "10% boost to Dark allies' DMG cap"],
      ['Fulgor Elatio', '10% boost to charge bar gain'],
    ]);
    assert.equal(spread(plain), plain);
  });

  it('升级前后的归到一格，默认用升级之后的；能更换的跟在原来的后面', () => {
    const slots = slotsOf([skill("Inferno's Might"), skill("Inferno's Might II"), skill('Gate'), { ...skill('Key A'), isAlternate: true }, { ...skill('Key B'), isAlternate: true }, skill("Sun's Might")]);
    assert.deepEqual(namesIn(slots), [["Inferno's Might II", "Inferno's Might"], ['Gate', 'Key A', 'Key B'], ["Sun's Might"]]);
  });

  it('名字开头一样的许多种是能更换的，合成一格；练满才有第四格，再多的并进去', () => {
    const many = ['Azure', 'Golden', 'Emerald', 'White', 'Black'].map((color) => skill(`${color} Barrier`));
    assert.deepEqual(namesIn(slotsOf([skill("Wilnas's Firestorm"), ...many, skill('Calm')])), [["Wilnas's Firestorm"], many.map(({ name }) => name), ['Calm']]);
    assert.deepEqual(namesIn(slotsOf(['A', 'B', 'C', 'D', 'E'].map((name) => skill(name)))), [['A'], ['B'], ['C'], ['D', 'E']]);
  });

  it('升级之后名字全变了的，也归到一格：多出来的里面挨着的两个是同一种技能，或者写明了从哪个升级来', () => {
    assert.deepEqual(namesIn(slotsOf([skill("Water's Might"), skill("Water's Verity"), skill("Tsunami's Verity"), skill('Calm')])), [["Water's Might"], ["Tsunami's Verity", "Water's Verity"], ['Calm']]);
    // 只有三个的时候，就是三格。
    assert.equal(slotsOf([skill("Water's Verity"), skill("Tsunami's Verity"), skill('Calm')]).length, 3);
    assert.deepEqual(namesIn(slotsOf([skill('Dawn'), skill("Sun's Glory", 'Big boost (Upgraded at level 200 from Dawn)')])), [["Sun's Glory", 'Dawn']]);
  });
});
