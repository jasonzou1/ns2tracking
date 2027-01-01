/** 资料库：技能归类、和游戏里的角色对上号、换成倍率。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { arrangeSkills } from '../src/core/library/arrange.js';
import { helpOf } from '../src/core/library/help.js';
import { createLibrary, splitStates } from '../src/core/library/library.js';
import { matchCharacter, nameScore, romanize } from '../src/core/library/match.js';
import { potencyIn } from '../src/core/library/potencies.js';
import { readEffects } from '../src/core/library/read-effects.js';
import { createSource, NO_MATCH } from '../src/core/library/source.js';
import { CHARACTERS } from '../src/data/wiki/characters.js';
import { JAPANESE_NAMES } from '../src/data/japanese-names.js';

const skill = (name, recast = '6 turns', text = '300% Fire damage to a foe (Damage cap: ~600,000).', learned = 'Lvl 1') => ({ name, recast, lasts: '', learned, text });
const character = (id, element, skills, changes = {}) => ({
  id, name: id.replaceAll('_', ' '), element, hp: 1500, attack: 9000, da: 10, ta: 5, kinds: [], stars: 5, passives: [],
  ca: { name: 'Finish', text: '450% Fire damage to a foe. After 5★: 500% Fire damage to a foe.' }, skills, ...changes,
});
const libraryOf = (...characters) => createLibrary({ characters, weapons: [], summons: [] });

describe('技能归类', () => {
  const namesOf = (forms) => forms.map(({ label, skills }) => [label, skills.map(({ name, choices = [] }) => [name, ...choices.map((choice) => choice.name)])]);

  it('四个以内照原样', () => {
    assert.deepEqual(namesOf(arrangeSkills([skill('A'), skill('B (Lvl 95)')])), [['', [['A'], ['B (Lvl 95)']]]]);
  });

  it('两种形态各有一套，标签写在前面、后面或者习得等级里', () => {
    const forms = (names) => namesOf(arrangeSkills(names.map((name) => skill(name))));
    const expected = [['Axe Form', [['A'], ['B'], ['C']]], ['Sword Form', [['A'], ['B'], ['C']]]];
    assert.deepEqual(forms(['A', 'B', 'C'].flatMap((name) => `(Axe Form) ${name}`).concat(['A', 'B', 'C'].map((name) => `(Sword Form) ${name}`))), expected);
    assert.deepEqual(forms(['A', 'B', 'C'].map((name) => `${name} (Axe Form)`).concat(['A', 'B', 'C'].map((name) => `${name} (Sword Form)`))), expected);
    const plain = ['A', 'B', 'C'].map((name) => skill(name));
    const changed = ['D', 'E'].map((name) => skill(name, '3 turns', '', 'Lvl 45 (Dragon Mode)'));
    assert.deepEqual(namesOf(arrangeSkills([...plain, ...changed])), [['', [['A'], ['B'], ['C']]], ['Dragon Mode', [['D'], ['E']]]]);
  });

  it('写明是选项的归到前一个技能；没写明的，技能太多时才归进去', () => {
    const marked = [skill('A'), skill('Menu', '-'), skill('X (Menu option)', '-'), skill('Y', '-', '', 'Lvl 45 (Menu option)')];
    assert.deepEqual(namesOf(arrangeSkills(marked)), [['', [['A'], ['Menu', 'X', 'Y']]]]);
    const bare = [skill('A'), skill('B'), skill('C'), skill('X', '-'), skill('Y', '-')];
    assert.deepEqual(namesOf(arrangeSkills(bare)), [['', [['A'], ['B'], ['C', 'X', 'Y']]]]);
  });

  it('用过之后变成另一种的，每种分开', () => {
    assert.deepEqual(splitStates({ name: 'Dawn / Dusk', text: 'Dawn: Gain ATK Up. (Skill changes to Dusk.) Dusk: Gain DEF Up.' }), [
      { name: 'Dawn', text: 'Gain ATK Up. (Skill changes to Dusk.)' },
      { name: 'Dusk', text: 'Gain DEF Up.' },
    ]);
    assert.deepEqual(splitStates({ name: 'Heal / Cure', text: 'Restore HP.' }), []);
  });
});

describe('对上号', () => {
  it('片假名读成拉丁字母', () => {
    assert.deepEqual(['ナルメア', 'シヴァ', 'フェリ', 'リーシャ'].map(romanize), ['narumea', 'siba', 'heri', 'risa']);
  });

  it('对照表里有的只认那个名字；没有的看读音像不像', () => {
    assert.equal(nameScore('ウーノ', 'Anre (Summer)'), 1);
    assert.equal(nameScore('ニオ', 'Anre'), 0);
    assert.ok(nameScore('セルマ', 'Selma') > 0.8);
    assert.ok(nameScore('ガルマ', 'Peter') < 0.5);
  });

  it('同名的几个版本看属性、技能间隔和打几下', () => {
    const profiles = [
      { id: 'a', name: 'Zeta', element: 'fire', forms: [[{ recasts: [6, 5], hits: 1 }, { recasts: [7, 6], hits: 0 }]] },
      { id: 'b', name: 'Zeta (Grand)', element: 'fire', forms: [[{ recasts: [8, 7], hits: 4 }, { recasts: [7, 6], hits: 0 }]] },
      { id: 'c', name: 'Zeta (Water)', element: 'water', forms: [[{ recasts: [6, 5], hits: 1 }]] },
    ];
    const seen = (changes) => matchCharacter({ id: '1', name: 'ゼタ', element: 'fire', skills: [{ recastMax: 5, hits: 1 }, { recastMax: 6, hits: 0 }], ...changes }, profiles);
    assert.equal(seen().best, 'a');
    assert.equal(seen({ skills: [{ recastMax: 7, hits: 4 }, { recastMax: 6, hits: 0 }] }).best, 'b');
    // 只剩一个水属性的，技能还没见过也能确定；火属性有两个，要玩家选。
    assert.equal(seen({ element: 'water', skills: [] }).best, 'c');
    assert.deepEqual([seen({ skills: [] }).best, seen({ skills: [] }).ranked.map(({ id }) => id)], [null, ['a', 'b']]);
  });

  it('资料里写了游戏编号就直接用', () => {
    const profiles = [{ id: 'a', name: 'Someone', element: 'fire', gameId: '3040000001', forms: [[]] }];
    assert.equal(matchCharacter({ id: '3040000001', name: '名前', element: 'fire' }, profiles).best, 'a');
  });

  it('对照表里的名字资料里都有；英文名和日文名完全不同的也找得到', () => {
    const names = new Set(CHARACTERS.map(({ name }) => name.replace(/ \(.*\)$/, '')));
    assert.deepEqual(Object.keys(JAPANESE_NAMES).filter((name) => !names.has(name)), []);
    const library = createLibrary({ characters: CHARACTERS, weapons: [], summons: [] });
    const found = (name, element) => new Set(library.match({ id: '', name, element, skills: [] }).ranked.map(({ id }) => id.replace(/_\(.*\)$/, '')));
    assert.deepEqual([found('ウーノ', 'water'), found('シエテ', 'wind'), found('サラーサ', 'earth'), found('エッセル', 'fire')], ['Anre', 'Seofon', 'Threo', 'Tien'].map((name) => new Set([name])));
  });
});

describe('换成倍率', () => {
  const potency = (text, book) => potencyIn(readEffects(text).effects, book);

  it('写了倍率和上限的照抄，追加的伤害另外算', () => {
    assert.deepEqual(potency('500% Fire damage to a foe (Damage cap: ~2,020,000). 6-hit, 100% Bonus Fire damage (Damage cap: ~130,000 per hit).', 'cas'), {
      multiplier: 500, cap: 2_020_000, hits: 1, more: [{ multiplier: 100, cap: 130_000, hits: 6 }],
    });
  });

  it('范围取中间，没写上限的按常见的', () => {
    assert.deepEqual(potency('400%-600% Fire damage to a foe (Damage cap: ~630,000).', 'skills'), { multiplier: 500, cap: 630_000, hits: 1 });
    assert.equal(potency('Massive Fire damage to a foe.', 'cas').multiplier, 450);
    assert.equal(potency('Unworldly Fire damage to a foe.', 'cas').multiplier, 1250);
  });

  it('按敌人 HP 算的和固定的伤害不随攻击力变，有条件的不算', () => {
    assert.deepEqual(potency("Plain damage equal to 30% of a foe's current HP (Damage cap: 1,000,000).", 'skills')?.flat, 1_000_000);
    assert.equal(potency('Gain ATK Up. When HP is 50% or below: 300% Fire damage to a foe.', 'skills'), null);
    // 奥义槽 100% 才放得出奥义，这个条件一定成立。
    assert.equal(potency('At 100% charge bar: 450% Fire damage to a foe. At 200% charge bar: 900% Fire damage to a foe.', 'cas').multiplier, 450);
  });
});

describe('对攻击阶段的帮助', () => {
  const help = (text) => helpOf(readEffects(text).effects);
  it('奥义槽、必定三连击、立即奥义、多打几轮', () => {
    assert.deepEqual(help('All allies gain Charge Bar +20%. Gain Charge Bar +10%.').charge, { self: 10, party: 20 });
    // 「其他人」涨 30%，自己不涨。
    assert.deepEqual(help('All other allies gain Charge Bar +30%.').charge, { self: -30, party: 30 });
    assert.deepEqual(help('Gain Double Strike (Attacks twice each turn, Duration: 1 turn). All allies gain Guaranteed TA (Duration: 1 turn).'), {
      charge: { self: 0, party: 0 }, ta: 'party', instantCa: null, caRepeat: null, multiAttack: { reach: 'self', count: 2 },
    });
    assert.equal(help('Gain C.A. Reactivation (1 time) (Charge attack reactivates (1 time), Duration: Indefinite).').caRepeat, 'self');
  });
  it('有条件的、付出的代价不算', () => {
    assert.deepEqual(help('Consume 50% of charge bar. When HP is 50% or below: Gain Charge Bar +30%.').charge, { self: 0, party: 0 });
  });
});

describe('给计算器用的资料', () => {
  const hero = character('Selma', 'fire', [
    ...['Cut', 'Guard', 'Shout'].map((name, i) => skill(`(Axe Form) ${name}`, `${6 + i} turns`, i === 0 ? undefined : 'Gain ATK Up.')),
    ...['Cut', 'Guard', 'Shout'].map((name, i) => skill(`(Bow Form) ${name}`, `${3 + i} turns`, i === 0 ? '5-hit, 80% Fire damage to a foe (Damage cap: ~100,000 per hit).' : 'Gain ATK Up.')),
  ]);
  const source = createSource(libraryOf(hero, character('Selma_(Light)', 'light', [skill('Glow')])));
  const seen = (recasts, hits) => ({ name: 'セルマ', element: 'fire', skills: recasts.map((recastMax, i) => ({ recastMax, hits: i === 0 ? hits : 0 })) });

  it('奥义用练到最高的版本，可以换；技能用现在这种形态的', () => {
    const { id, ca, versions, version, skills, traits } = source('1', seen([6, 7, 8], 1));
    assert.deepEqual([id, ca.multiplier, versions, version, traits], ['Selma', 500, [{ id: '0', label: '初始' }, { id: '1', label: '5★' }], '1', { da: 10, ta: 5 }]);
    assert.deepEqual(skills[0].potency, { multiplier: 300, cap: 600_000, hits: 1 });
    assert.equal(source('1', seen([6, 7, 8], 1), { version: '0' }).ca.multiplier, 450);
    assert.deepEqual(source('1', seen([3, 4, 5], 5)).skills[0].potency, { multiplier: 80, cap: 100_000, hits: 5 });
  });

  it('玩家选过的优先，也可以选不用资料', () => {
    const chosen = source('1', seen([6, 7, 8], 1), { entry: 'Selma_(Light)' });
    assert.deepEqual([chosen.id, chosen.isChosen, chosen.skills.length], ['Selma_(Light)', true, 1]);
    const none = source('1', seen([6, 7, 8], 1), { entry: NO_MATCH });
    assert.deepEqual([none.id, none.isChosen, none.ca], [null, true, null]);
  });
});

describe('按名字查', () => {
  const library = libraryOf(character('Zeta', 'fire', [skill('A')]), character('Zeta_(Water)', 'water', [skill('A')]), character('Vaseraga', 'dark', [skill('A')]));
  const search = (text, filter) => library.search('characters', text, filter).entries.map(({ id }) => id);
  it('英文名、日文名都行，可以只看一种属性', () => {
    assert.deepEqual(search('zeta wat'), ['Zeta_(Water)']);
    assert.deepEqual(search('ゼタ'), ['Zeta', 'Zeta_(Water)']);
    assert.deepEqual(search('', { element: 'dark' }), ['Vaseraga']);
    assert.deepEqual(search('没有这个'), []);
  });
  it('可以只看擅长某种武器的角色、某一种武器', () => {
    const armed = createLibrary({
      characters: [character('Zeta', 'fire', [], { kinds: ['spear'] }), character('Vaseraga', 'dark', [], { kinds: ['axe', 'spear'] })],
      weapons: [{ id: 'a', name: 'Axe', element: 'fire', kind: 'axe', skills: [] }, { id: 'b', name: 'Bow', element: 'fire', kind: 'bow', skills: [] }],
      summons: [],
    });
    const found = (kind, weapon) => armed.search(kind, '', { weapon }).entries.map(({ id }) => id);
    assert.deepEqual([found('characters', 'axe'), found('characters', 'spear'), found('weapons', 'bow')], [['Vaseraga'], ['Zeta', 'Vaseraga'], ['b']]);
  });
  it('太多时只给前面的，但说明一共有几个', () => {
    const { total, entries } = library.search('characters', '', { limit: 2 });
    assert.deepEqual([total, entries.length], [3, 2]);
  });
});
