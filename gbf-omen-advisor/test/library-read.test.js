import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readCooldown } from '../src/core/library/cooldowns.js';
import { bestVersion, readCa, readEffects } from '../src/core/library/read-effects.js';
import { readPassive } from '../src/core/library/read-passives.js';
import { readName } from '../src/core/library/names.js';
import { readDetails } from '../src/core/library/read-status.js';
import { readSummon, splitStages } from '../src/core/library/read-summons.js';
import { fold, listItems, sentences, tidy, unfold } from '../src/core/library/tokens.js';

const RIN = { name: 'Rin', skills: ['First Light', 'Second Wind', 'Third Rail'] };
const effectsOf = (text, context) => readEffects(text, { ...RIN, ...context }).effects;

describe('整理 wiki 的英文说明', () => {
  it('统一几种写法，去掉千位逗号和 wiki 自己加的注解', () => {
    assert.equal(tidy('Boost to C.A. damage  cap by 10,000'), 'Boost to CA DMG cap by 10000');
    assert.equal(tidy('ATK Up (Duration: 3.5 turns, applied during the attack phase. On the next turn, it\'ll have 3 turns remaining.)'), 'ATK Up (Duration: 3.5 turns)');
  });

  it('「lvl.」在句尾时还是句号，在数字前面才是缩写', () => {
    assert.deepEqual(sentences(tidy('Raise Hype lvl. After that, gain ATK Up at lvl. 3.')), ['Raise Hype lvl', 'After that, gain ATK Up at lvl 3']);
  });

  it('括号折叠再展开，和原来一样；里面的逗号和句号不影响拆分', () => {
    const text = '10% ATK Down (Stackable / Max: 40%) (Strength: 10%, Duration: 180 seconds. Local) and Blinded';
    const { line, groups } = fold(text);
    assert.equal(line, '10% ATK Down ⟦0⟧ ⟦1⟧ and Blinded');
    assert.equal(unfold(line, groups), text);
    assert.deepEqual(listItems(line), ['10% ATK Down ⟦0⟧ ⟦1⟧', 'Blinded']);
  });

  it('上限写在句子最后的，挪到它说的那一项后面', () => {
    assert.equal(tidy('300% Fire DMG to a foe upon normal attacks (DMG cap: 290,000).'), '300% Fire DMG to a foe (DMG cap: 290000) upon normal attacks.');
    assert.equal(tidy('Restore HP at end of turn (Healing cap: 500).'), 'Restore HP (Healing cap: 500) at end of turn.');
  });

  it('抄漏了右括号也读得下去', () => {
    assert.deepEqual(fold('ATK Up (Strength: 10% (Max: 30%)'), { line: 'ATK Up ⟦0⟧', groups: ['Strength: 10% (Max: 30%)'] });
  });
});

describe('一项状态', () => {
  it('数值写在名字前后都认得', () => {
    assert.deepEqual(readName('30% ATK Up'), { name: 'ATK Up', value: 30 });
    assert.deepEqual(readName('Charge Bar +20%'), { name: 'Charge Bar', value: 20 });
    assert.deepEqual(readName('100% / 20% Critical Hit Rate Up'), { name: 'Critical Hit Rate Up', value: 100, amount: 20 });
    assert.deepEqual(readName('2 Fil'), { name: 'Fil', count: 2 });
  });

  it('括号里的强度、上限、命中和持续时间', () => {
    const { value, max, rate, seconds } = readDetails(['Stackable / Max: 40%', 'Strength: 10%, Base Accuracy: 90%, Duration: 180 seconds']);
    assert.deepEqual([value, max, rate, seconds], [10, 40, 90, 180]);
  });

  it('攻击阶段附加的半回合进位：下回合开始时还剩整数', () => {
    assert.equal(readDetails(['Duration: 3.5 turns']).turns, 4);
    assert.equal(readDetails(['Duration: Indefinite']).turns, null);
  });
});

describe('技能说明', () => {
  it('伤害的倍率、次数、上限和属性', () => {
    assert.deepEqual(effectsOf('5-hit, 100% Fire damage to all foes (Damage cap: ~130,000 per hit).'), [
      { type: 'damage', target: 'foes', hits: 5, element: 'fire', multiplier: 100, cap: 130_000 },
    ]);
  });

  it('倍率和上限写成几下合计的，换算成一下', () => {
    const damage = (text) => effectsOf(text).filter(({ type }) => type === 'damage').map(({ hits, multiplier, cap }) => [hits, multiplier, cap]);
    assert.deepEqual(damage('12-hit Water damage to a foe (4800% total / Damage cap: ~4,600,000 total).'), [[12, 400, 383_333]]);
    assert.deepEqual(damage('24-hit Light damage to random foes (Damage cap: ~5,180,000 total).'), [[24, undefined, 215_833]]);
    assert.deepEqual(damage('6-hit, 300% Fire damage to a foe (Damage cap: ~100,000 per hit ~600,000 total).'), [[6, 300, 100_000]]);
  });

  it('说追击变强的句子不是另一份伤害', () => {
    const text = '300% Earth damage to a foe (Damage cap: ~400,000). Gain Urge (30% Bonus Earth DMG, 1 time, Duration: 1 turn). At level 55: Bonus Earth DMG effect increased to 50%.';
    assert.deepEqual(effectsOf(text).filter(({ type }) => type === 'damage'), [{ type: 'damage', target: 'foe', element: 'earth', multiplier: 300, cap: 400_000 }]);
    assert.deepEqual(effectsOf('Gain 10%-35% Bonus Earth DMG (Duration: 3 turns). (Boost to specs upon each cast. Bonus Earth DMG by casts: 1: 10%, 2: 15%.)').filter(({ type }) => type === 'damage'), []);
  });

  it('弱体接在伤害后面，对象和伤害一样；写明的命中率和秒数照抄', () => {
    const [, status] = effectsOf('300% Dark damage to all foes. Inflict 25% DEF Down (Strength: 25%, Base Accuracy: 80%, Duration: 180 seconds).');
    assert.deepEqual(status, { type: 'status', status: 'defDown', target: 'foes', value: 25, rate: 80, seconds: 180 });
  });

  it('伤害后面用「 / 」隔开的是另一种效果', () => {
    assert.deepEqual(effectsOf('300% Fire DMG to a foe / Remove 1 buff / Inflict 10% ATK Down (Duration: 3 turns).').map(({ type }) => type), ['damage', 'dispel', 'status']);
  });

  it('与伤加算只写了上限的，用上限', () => {
    assert.deepEqual(effectsOf('All allies gain Supplemental Skill DMG (DMG cap: 30,000, Duration: 3 turns).').map(({ status, value, turns }) => [status, value, turns]), [['skillSupplement', 30_000, 3]]);
  });

  it('「until end of turn」是一回合；升级后只换了名字的不算效果', () => {
    const effects = effectsOf('All other Dark allies gain Double Strike until end of turn. Upgraded at 5★ to Eklu Kurnugia; upgraded at Lvl 240 to Eklu Kurnugia +.');
    assert.deepEqual(effects, [{ type: 'status', status: 'again', target: 'others', among: 'dark', turns: 1 }]);
  });

  it('句尾的「for 6 turns」管前面所有的状态', () => {
    const effects = effectsOf('Gain 20% ATK Up, 10% TA Up, and 30% DEF Up for 6 turns.');
    assert.deepEqual(effects.map(({ status, value, turns, target }) => [status, value, turns, target]), [
      ['atkUp', 20, 6, 'self'],
      ['taUp', 10, 6, 'self'],
      ['defUp', 30, 6, 'self'],
    ]);
  });

  it('回复、奥义槽、驱散、清除弱体、缩短间隔', () => {
    assert.deepEqual(effectsOf("Restore 20% of all allies' HP (Healing cap: 2,000). All allies gain Charge Bar +10%."), [
      { type: 'heal', target: 'party', percent: 20, cap: 2_000 },
      { type: 'charge', target: 'party', amount: 10 },
    ]);
    assert.deepEqual(effectsOf("Remove 1 buff from a foe. Remove 1 debuff from all allies. 2-turn cut to Second Wind's cooldown."), [
      { type: 'dispel', target: 'foe', count: 1 },
      { type: 'cleanse', target: 'party', count: 1 },
      { type: 'recast', target: 'self', skill: 2, amount: -2 },
    ]);
  });

  it('有条件的效果放进 group，看不懂的条件照抄原文', () => {
    const [group] = effectsOf('When HP is 50% or below: Gain 30% ATK Up.');
    assert.deepEqual([group.type, group.when, group.effects[0].status], ['group', { hpBelow: 50 }, 'atkUp']);
    const [unknown] = effectsOf('When the moon is full: Gain 30% ATK Up.');
    assert.deepEqual(unknown.when, { text: 'When the moon is full' });
  });

  it('强化段落改动前面的伤害，不是再打一次', () => {
    assert.deepEqual(effectsOf('200% Light damage to a foe. At level 55: Damage increased to 300%.'), [{ type: 'damage', target: 'foe', element: 'light', multiplier: 300 }]);
  });

  it('只有英文名的状态也登记，读不懂的句子原样留着', () => {
    const { effects, own } = readEffects('Gain Moonlit Teacup (ATK is boosted, Strength: 15%, Duration: 2 turns). Swirl it three times.', RIN);
    const [status, note] = effects;
    assert.deepEqual([status.status, status.value, status.turns], ['w:Moonlit Teacup', 15, 2]);
    assert.deepEqual([own['w:Moonlit Teacup'].label, own['w:Moonlit Teacup'].mods], ['Moonlit Teacup', { attack: 1 }]);
    assert.deepEqual(note, { type: 'note', text: 'Swirl it three times' });
  });

  it('只能用一次、共用间隔、会变成别的技能记在附注里', () => {
    assert.deepEqual([...readEffects("Gain 20% ATK Up. (Can't be recast.) (Linked skill.)", RIN).marks], ['once', 'linked']);
  });
});

describe('奥义的版本', () => {
  const TEXT = '450% Fire damage to a foe. All allies gain Charge Bar +10%.';
  it('5★ 有自己的伤害就取代前面的；写在括号里也认得', () => {
    for (const text of [`${TEXT} After 5★: Rising Sun: 500% Fire damage to a foe.`, `${TEXT} (5★: Rising Sun — 500% Fire damage to a foe.)`]) {
      const versions = readCa(text, RIN);
      assert.deepEqual(versions.map(({ stage, title, effects }) => [stage, title, effects.length]), [[0, undefined, 2], [5, 'Rising Sun', 1]]);
      assert.equal(bestVersion(versions).effects[0].multiplier, 500);
    }
  });

  it('只写了追加的效果时，前面的照旧', () => {
    const { effects } = bestVersion(readCa(`${TEXT} After 5★: Also inflict 10% DEF Down.`, RIN));
    assert.deepEqual(effects.map(({ type }) => type), ['damage', 'charge', 'status']);
  });
});

describe('技能间隔', () => {
  it('取练到最高时的，对号时各个等级的都算', () => {
    assert.deepEqual(readCooldown('8 turns (Lvl 55: 7 turns)'), { all: [8, 7], recast: 7, opening: 0 });
    assert.deepEqual(readCooldown('7 turns; Lvl 55: 6 turns; Lvl 90: 5 turns').recast, 5);
  });

  it('开场要等的回合数单独记', () => {
    assert.deepEqual(readCooldown('Ready in 5 turns / 16 turns'), { all: [16], recast: 16, opening: 5 });
    assert.deepEqual(readCooldown('Ready in 3 turns (3-turn cooldown at start of battle) / 7 turns (7-turn cooldown upon use)'), { all: [7], recast: 7, opening: 3 });
  });

  it('没写或者没有间隔的是 null', () => {
    assert.equal(readCooldown('-').recast, null);
    assert.equal(readCooldown().recast, null);
  });
});

describe('被动', () => {
  it('常驻的加成和时机触发的效果分开，读不懂的留着', () => {
    const { traits, unread } = readPassive({ text: '20% boost to ATK. When a foe uses a special attack: Gain Charge Bar +10%. Whistles a tune.' }, RIN);
    assert.deepEqual(traits, [
      { target: 'self', mods: { attack: 20 } },
      { on: 'foeSpecial', effects: [{ type: 'charge', target: 'self', amount: 10 }] },
    ]);
    assert.deepEqual(unread, ['Whistles a tune']);
  });

  const passive = (text) => {
    const { traits, unread } = readPassive({ text }, RIN);
    return { traits, unread };
  };
  const traitsOf = (text) => passive(text).traits;

  it('句首的时刻一直管到下一个开头', () => {
    assert.deepEqual(traitsOf('When a foe uses a special attack: Gain Charge Bar +10%. Restore all allies\' HP (Healing cap: 500). Upon dodging: Gain Charge Bar +20%.'), [
      {
        on: 'foeSpecial',
        effects: [
          { type: 'charge', target: 'self', amount: 10 },
          { type: 'heal', target: 'party', amount: 500 },
        ],
      },
      { on: 'dodged', effects: [{ type: 'charge', target: 'self', amount: 20 }] },
    ]);
  });

  it('后面的句子可以改前面的数值', () => {
    const [{ on, when, effects }] = traitsOf('Every 3 turns: 200% Fire damage to a foe (Damage cap: 400,000). At level 95: Damage increased to 300%. Damage cap increased to 500,000.');
    assert.deepEqual([on, when, effects], ['turnEnd', { every: 3 }, [{ type: 'damage', target: 'foe', element: 'fire', multiplier: 300, cap: 500_000 }]]);
  });

  it('条件也一直管到下一个开头；没读懂的开头，后面的都不算', () => {
    assert.deepEqual(traitsOf('When HP is 50% or below: 20% boost to DEF. Guaranteed double attacks.'), [
      { when: { hpBelow: 50 }, target: 'self', mods: { defense: 20 } },
      { when: { hpBelow: 50 }, target: 'self', flags: ['sureDa'] },
    ]);
    const unclear = passive('When the moon is full: 20% boost to DEF. 30% boost to ATK. Upon dodging: Gain Charge Bar +20%.');
    assert.deepEqual(unclear.traits.map(({ on }) => on), ['dodged']);
    assert.equal(unclear.unread.length, 2);
  });

  it('一句里的几项分开读；句尾的条件、对象管的是整句', () => {
    const { traits, unread } = passive('30% boost to DEF, guaranteed triple attacks, and a strange glow.');
    assert.deepEqual(traits, [{ target: 'self', mods: { defense: 30 } }]);
    assert.equal(unread.length, 1);
    assert.deepEqual(traitsOf('Guaranteed double attacks and 30% boost to DEF when HP is 50% or below.'), [
      { when: { hpBelow: 50 }, target: 'self', flags: ['sureDa'] },
      { when: { hpBelow: 50 }, target: 'self', mods: { defense: 30 } },
    ]);
    assert.deepEqual(traitsOf('Guaranteed double attacks and 30% boost to DEF while the moon is full.'), []);
    // 会越来越多的不是固定的加成。
    assert.deepEqual(traitsOf("+3% boost to Fire allies' ATK (Max: 30% at 10 turns)."), []);
  });

  it('带数值的常驻作用：乱击几段、单次伤害的上限', () => {
    assert.deepEqual(traitsOf('Normal attacks deal 3-hit damage to random foes. Cap Water damage taken at 5,000 per hit. Amplify C.A. damage by 20% (Multiplier: Damage Amplification).'), [
      { target: 'self', flags: ['flurry'], value: 3 },
      { target: 'self', flags: ['takenCap'], value: 5_000, element: 'water' },
      { target: 'self', mods: { caAmplify: 20 } },
    ]);
  });

  it('奥义连锁和 FC：有名字的连锁是 4 次以上的；FC 的性能给全队', () => {
    assert.deepEqual(traitsOf('Upon the chain burst Prominence Flare (Fire-elemental chain burst of 4 or more chains) or activating a Fated Chain: Gain Charge Bar +10%.').map(({ on, when }) => [on, when]), [
      ['chain', { chains: 4 }],
      ['fatalChain', undefined],
    ]);
    assert.deepEqual(traitsOf('Party has a maximum Fated Chain bar limit of 200%. 100% boost to Fated Chain specs.'), [
      { target: 'party', mods: { gaugeMax: 100 } },
      { target: 'party', mods: { fatalDamage: 100, fatalTurns: 1 } },
    ]);
  });
});

describe('召唤石', () => {
  it('取练到最高时的加护，副位的分开', () => {
    const aura = 'Main Aura - 0★: 80% boost to Fire Elemental ATK. 4★: 120% boost to Fire Elemental ATK. Sub Aura - 5★: 10% boost to DMG cap.';
    assert.deepEqual(splitStages(aura).map(({ part, stage }) => [part, stage]), [['main', 0], ['main', 4], ['sub', 5]]);
    const summon = readSummon({ aura, call: '0★: Massive Fire damage to all foes. Cooldown: 9 turns.' });
    assert.deepEqual(summon.aura.lines, [{ element: 'fire', mods: { element: 120 } }]);
    assert.deepEqual(summon.subAura.lines.map(({ mods }) => mods), [{ cap: 10 }]);
    assert.deepEqual([summon.call.recast, summon.call.effects], [9, [{ type: 'damage', target: 'foes', element: 'fire', size: 'massive' }]]);
  });

  it('增强武器技能的加护看系列名', () => {
    const linesOf = (text) => readSummon({ aura: text, call: '' }).aura.lines;
    assert.deepEqual(linesOf("0★: 140% boost to Hellfire's, Fire's, and Inferno's weapon skills."), [{ element: 'fire', normal: 140 }]);
    assert.deepEqual(linesOf("0★: 120% boost to Ironflame's weapon skills."), [{ element: 'fire', magna: 120 }]);
    assert.deepEqual(linesOf("0★: 100% boost to Taboo Allowater's weapon skills."), [{ element: 'water', odious: 100 }]);
  });
});
