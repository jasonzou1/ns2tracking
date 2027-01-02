import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRandom } from '../src/core/damage/simulate.js';
import { createLibrary } from '../src/core/library/library.js';
import { entryIn, listedId, optionsIn } from '../src/core/library/listed.js';
import { slotsOf } from '../src/core/library/weapon-slots.js';
import { act, refusal, startBattle } from '../src/core/practice/battle/index.js';
import { createCatalog, KINDS } from '../src/core/practice/catalog.js';
import { describeEffects, effectRule } from '../src/core/practice/effects.js';
import { libraryFoes, packFoe } from '../src/core/practice/foes.js';
import { describeFrames, summarize } from '../src/core/practice/log.js';
import { readPack } from '../src/core/practice/pack.js';
import { check, list } from '../src/core/practice/schema.js';
import { composeTeam, createSetup } from '../src/core/practice/setup.js';
import { STATUS_BOOK } from '../src/core/practice/status-book.js';
import { viewBattle } from '../src/core/practice/view.js';
import { SAMPLE_PACK } from '../src/data/practice-samples.js';
import { CHARACTERS } from '../src/data/wiki/characters.js';
import { SUMMONS } from '../src/data/wiki/summons.js';
import { WEAPONS } from '../src/data/wiki/weapons.js';
import { packOf, plainBoss } from './practice-arena.js';

const ENTRIES = { characters: CHARACTERS, weapons: WEAPONS, summons: SUMMONS };
const library = createLibrary(ENTRIES);
const { pack: samples } = readPack(SAMPLE_PACK);
const catalog = createCatalog({ packs: [samples], library });
const idOf = (kind, name, options) => listedId(ENTRIES[kind].find((entry) => entry.name === name).id, options);
const find = (kind, name, options) => catalog.find(kind, idOf(kind, name, options));

const flat = (effects) => effects.flatMap((effect) => (effect.effects ? flat(effect.effects) : effect));
/** 一件东西里的每一串效果。 */
const effectsIn = (item) => [
  item.ca?.effects ?? [],
  item.call?.effects ?? [],
  ...(item.passives ?? []).map(({ effects }) => effects),
  ...(item.race === undefined ? [] : item.skills.flatMap(({ effects, states = [], choices = [] }) => [effects, ...[...states, ...choices].map((each) => each.effects)])),
];

describe('练习场：资料库里的编号', () => {
  it('编号里带着选了哪种样子', () => {
    assert.equal(listedId('Percival'), 'lib:Percival');
    assert.equal(listedId('Ultima_Sword', [0, 0, 0]), 'lib:Ultima_Sword');
    const id = listedId('Ultima_Sword', [1, 0, 2]);
    assert.deepEqual([id, entryIn(id), optionsIn(id)], ['lib:Ultima_Sword#1.0.2', 'Ultima_Sword', [1, 0, 2]]);
    assert.deepEqual([entryIn('sample-leader'), optionsIn('lib:Percival')], [null, [0]]);
  });

  it('武器的同一格技能有几种时分开，升级后的排在前面', () => {
    const skill = (name, text = '') => ({ name, text });
    assert.deepEqual(slotsOf([skill("Inferno's Might"), skill("Hellfire's Enmity")]).map((slot) => slot.length), [1, 1]);
    const slots = catalog.optionsOf('weapons', idOf('weapons', 'Ultima Axe'));
    assert.deepEqual(slots.map(({ label, choices }) => [label, choices.length]), [['技能 1', 7], ['技能 2', 5], ['技能 3', 5]]);
    // 选了第几种，武器就带哪一种。
    const [, chosen] = find('weapons', 'Ultima Axe', [0, 2]).skills;
    assert.equal(chosen.name, slots[1].choices[2]);
    // 六种属性的技能一样，资料里只有光属性那一页写全了，其他属性也能选。
    assert.equal(ENTRIES.weapons.find(({ id }) => id === 'Ultima_Sword_(Fire)').skills.length, 3);
    assert.deepEqual(catalog.optionsOf('weapons', listedId('Ultima_Sword_(Fire)')).map(({ choices }) => choices.length), [7, 5, 5]);
  });
});

describe('练习场：资料库的东西都能上场', () => {
  for (const kind of KINDS) {
    it(`全部${{ characters: '角色', weapons: '武器', summons: '召唤石' }[kind]}的效果都合格式，用到的状态都认得`, () => {
      const problems = [];
      for (const { id, name } of ENTRIES[kind]) {
        const item = catalog.find(kind, listedId(id));
        const statuses = { ...STATUS_BOOK, ...item.statuses };
        for (const effects of effectsIn(item)) {
          problems.push(...check(list(effectRule), effects, name).problems);
          for (const { type, status } of flat(effects)) if (type === 'status' && !statuses[status]) problems.push(`${name}：没有「${status}」`);
          const words = describeEffects(effects, statuses).join('\n');
          if (/undefined|NaN|\[object/.test(words)) problems.push(`${name}：${words}`);
        }
        const { attack, hp } = item;
        if (!(attack > 0 && hp > 0)) problems.push(`${name}：攻击 ${attack}，HP ${hp}`);
      }
      assert.deepEqual(problems, []);
    });
  }

  it('每个伤害效果都有打几下：说明里没写次数的是一下', () => {
    const missing = Object.entries(ENTRIES).flatMap(([kind, entries]) =>
      entries.filter(({ id }) => effectsIn(catalog.find(kind, listedId(id))).some((effects) => flat(effects).some(({ type, hits }) => type === 'damage' && !(hits >= 1)))).map(({ name }) => name),
    );
    assert.deepEqual(missing, []);
    assert.deepEqual(flat(find('characters', 'Abby').skills.flatMap(({ effects }) => effects)).filter(({ type }) => type === 'damage').map(({ hits }) => hits > 0), [true]);
  });

  it('奥义取威力最大的那一下，其余的留在附加效果里；没有伤害的倍率是 0', () => {
    const { ca, chargeMax } = find('characters', 'Percival');
    assert.deepEqual([ca.multiplier, ca.cap, ca.element, chargeMax], [500, 1_685_000, 'fire', 100]);
    assert.deepEqual(flat(ca.effects).map(({ type }) => type), ['charge', 'status']);
    assert.equal(find('characters', 'Korwa').ca.multiplier, 0);
    assert.equal(find('characters', 'Percival', [0, 1]).ca.multiplier, 450);
    assert.equal(find('characters', 'Vajra').chargeMax, 200);
  });

  it('会按条件变身的技能：几种内容和各自的条件都在', () => {
    const storm = find('characters', 'Tiamat').skills[1];
    assert.deepEqual(storm.states.map(({ name, when }) => [name, when?.level?.min ?? null]), [['Crippling Storm', null], ['Supercell', 5]]);
    assert.equal(storm.type, 'damage');
  });

  it('会自己发动的技能变成被动，每回合最多一次', () => {
    const { passives } = find('characters', 'Kolulu (Earth)');
    assert.ok(passives.some(({ effects }) => effects.some(({ type }) => type === 'cast')));
  });

  it('只写了名字的状态也登记，会累加的写上最多几级', () => {
    const { statuses } = find('characters', 'Cidala');
    assert.equal(statuses['w:Tiger Tape'].max, 10);
    // 「On next turn: … / Deal triple attacks」说的是下回合，现在还没有三连击。
    assert.deepEqual(statuses['w:Twin Tiger Feng Shui'].flags, ['noAttack']);
    assert.match(statuses['w:Twin Tiger Feng Shui'].unknown, /^下回合：攻击大幅提升、必定三连击/);
  });

  it('没写召唤间隔的按 9 回合，一场一次的写成 null', () => {
    const recasts = SUMMONS.map(({ id }) => catalog.find('summons', listedId(id)).call.recast);
    assert.ok(recasts.every((recast) => recast === null || (Number.isInteger(recast) && recast >= 0)));
    assert.ok(recasts.includes(null));
  });
});

describe('练习场：用资料库的东西编队', () => {
  const team = (members, weapons, summons, rest) => ({ members, weapons, summons, grid: 'weapons', totals: {}, typed: {}, ...rest });
  const compose = (parts) => composeTeam(parts, catalog.forTeam(parts)).units;
  const percival = idOf('characters', 'Percival');
  const katzelia = idOf('characters', 'Katzelia');
  const agni = idOf('summons', 'Agni');
  const ixaba = idOf('weapons', 'Ixaba');

  it('武器技能受加护增强，只对同属性的队员有用；技能等级可以改', () => {
    const at = (skillLevel) => compose(team(['sample-leader', percival, katzelia], [ixaba], [agni], { skillLevel }));
    const [leader, fire, wind] = at(15);
    assert.equal(leader.element, 'fire');
    // Might III 在 15 级时是 22%，这里有一个 170% 的加护。
    assert.deepEqual(fire.aura, { normal: 170, magna: 0, odious: 0 });
    assert.equal(fire.gridAt(100).bonuses.normal, 59.4);
    assert.equal(wind.gridAt(100).bonuses.normal, undefined);
    assert.ok(fire.gridAt(100).bonuses.normalStamina > fire.gridAt(50).bonuses.normalStamina);
    assert.equal(at(10)[1].gridAt(100).bonuses.normal, 45.9);
    // 没选技能等级的，按每把武器练满时的算。
    assert.deepEqual(at('auto')[1].gridAt(100), at(ENTRIES.weapons.find(({ id }) => id === 'Ixaba').skillLevel)[1].gridAt(100));
  });

  it('主手武器：一把一把摆的是第一把，直接填合计的看主手那一格', () => {
    const mainHandOf = (parts) => composeTeam(parts, catalog.forTeam(parts)).mainHand;
    assert.equal(mainHandOf(team(['sample-leader'], [ixaba], [])), ixaba);
    assert.equal(mainHandOf(team(['sample-leader'], [], [])), null);
    assert.equal(mainHandOf(team(['sample-leader'], [], [], { grid: 'totals', mainHand: [ixaba] })), ixaba);
    assert.equal(mainHandOf(team(['sample-leader'], [ixaba], [], { grid: 'totals', mainHand: [null] })), null);
  });

  it('写明了对谁有用的武器技能：擅长的武器、主角、全队', () => {
    const [, fire, wind] = compose(team(['sample-leader', percival, katzelia], [idOf('weapons', 'Ultima Sword')], []));
    assert.deepEqual([fire.kinds, fire.gridAt(100).bonuses.ex, wind.gridAt(100).bonuses.ex], [['sword'], 25, undefined]);
    // 同一把武器的 HP 加成也只给擅长剑的。
    assert.equal(fire.hp, Math.round((1830 + 288) * 1.2));
    assert.equal(wind.hp, 2220 + 288);
  });

  it('防御、弱体耐性这些不在伤害公式里的另外放着', () => {
    const [, unit] = compose(team(['sample-leader', percival], [], [null, idOf('summons', 'Colossus Omega')]));
    assert.deepEqual(unit.gridAt(100), { bonuses: { normal: 10 }, others: { defense: 10 } });
  });

  it('主角的奥义跟着主手武器，主手武器还决定主角擅长什么', () => {
    const [leader] = compose(team(['sample-leader', percival], [ixaba], []));
    assert.deepEqual([leader.ca.name, leader.ca.element, leader.kinds], ['Peerless Draw', 'fire', ['katana']]);
  });

  it('找不到的编号当作空位', () => {
    assert.equal(catalog.find('characters', 'lib:没有这个'), null);
    assert.equal(createCatalog({ packs: [samples] }).find('characters', percival), null);
    assert.equal(compose(team(['sample-leader', 'lib:没有这个'], [], [])).length, 1);
  });
});

describe('练习场：资料库的队伍打一场', () => {
  /** 画面和记录里不该出现的字。 */
  const isBroken = (node) => /undefined|NaN|\[object/.test(JSON.stringify(node, (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? 'NaN' : value)));

  it('随便组队、随便按，数值和文字都正常', () => {
    const foes = libraryFoes();
    for (let round = 0; round < 24; round += 1) {
      const random = createRandom(round + 1);
      const pick = (items) => items[Math.floor(random() * items.length)];
      const members = ['sample-leader', ...Array.from({ length: 5 }, () => listedId(pick(CHARACTERS).id))];
      const party = { members, weapons: Array.from({ length: 10 }, () => listedId(pick(WEAPONS).id)), summons: Array.from({ length: 6 }, () => listedId(pick(SUMMONS).id)), grid: 'weapons', totals: {}, typed: {} };
      const { statuses, ...items } = catalog.forTeam(party);
      const setup = createSetup({ team: party, catalog: items, foes: [pick(foes).build()], statuses });
      let { state, frames } = startBattle(setup, round);
      const who = members.join('、');
      const play = (command) => {
        if (refusal(setup, state, command)) return;
        ({ state, frames } = act(setup, state, command));
        assert.equal(isBroken(describeFrames(setup, frames)), false, who);
      };
      for (let turn = 0; turn < 6; turn += 1) {
        for (const unit of state.front) if (unit !== null) setup.units[unit].skills.forEach(({ choices = [null] }, i) => play({ type: 'skill', unit, skill: i, choice: Math.floor(random() * choices.length), to: unit }));
        play({ type: 'summon', index: Math.floor(random() * 6) });
        play({ type: 'attack' });
        assert.equal(isBroken(viewBattle(setup, state)), false, who);
        assert.equal(isBroken(state), false, who);
      }
      assert.equal(isBroken(summarize(setup, state)), false, who);
    }
  });

  it('桑琪拉在前排：FC 槽能攒到 200，FC 两倍伤害；在后备时只有上限不算', () => {
    const [sandira, ...others] = ['Sandira', 'Percival', 'Shiva', 'Michael'].map((name) => idOf('characters', name));
    const { pack } = readPack(packOf({ bosses: [plainBoss({ element: 'wind', hp: 1e10, normal: null })] }));
    const fight = (members) => {
      const party = { members, weapons: [], summons: [], grid: 'totals', totals: { element: 'fire', attack: 30_000, hp: 30_000, bonuses: {} }, typed: {} };
      const { statuses, ...items } = catalog.forTeam(party);
      const setup = createSetup({ team: party, catalog: items, foes: pack.bosses.map(packFoe), statuses });
      const { state } = startBattle(setup, 1);
      const most = viewBattle(setup, state).chainGaugeMax;
      state.chainGauge = 100;
      const after = act(setup, state, { type: 'fatalChain' });
      const [dealt] = after.frames.flatMap(({ pops }) => pops).filter(({ kind, on }) => kind === 'damage' && on.side === 'foe');
      return { most, dealt: dealt.value, fatal: after.state.foes[0].statuses.find(({ id }) => id === 'fatal'), lead: after.state.units[members.indexOf(sandira)] };
    };
    const front = fight(['sample-leader', sandira, ...others]);
    assert.deepEqual([front.most, front.dealt, front.fatal.turns, front.fatal.uses], [200, 4_500_000, 2, null]);
    // 实战记录里量到的就是 450 万；用完之后她自己的奥义槽充满。
    assert.equal(front.lead.charge, 100);
    const back = fight(['sample-leader', ...others, sandira]);
    assert.deepEqual([back.most, back.dealt, back.fatal.turns], [100, 4_500_000, 2]);
    const without = fight(['sample-leader', ...others]);
    assert.deepEqual([without.most, without.dealt, without.fatal.turns, without.fatal.uses], [100, 2_250_000, 1, 30]);
  });

  it('像样的武器盘，普攻一下几十万', () => {
    const { pack } = readPack(packOf({ bosses: [plainBoss({ element: 'wind', hp: 1e10 })] }));
    const party = {
      members: ['sample-leader', idOf('characters', 'Percival'), idOf('characters', 'Shiva'), idOf('characters', 'Michael')],
      weapons: ['Ixaba', 'Ixaba', 'Ixaba', 'Benedia', 'Benedia', 'Crimson Finger', 'Crimson Finger', 'Crimson Finger', 'Ultima Sword', 'Ixaba'].map((name) => idOf('weapons', name)),
      summons: ['Agni', 'Bahamut', 'Shiva', 'Michael', 'Colossus Omega', 'Agni'].map((name) => idOf('summons', name)),
      grid: 'weapons',
      totals: {},
      typed: {},
    };
    const { statuses, ...items } = catalog.forTeam(party);
    const setup = createSetup({ team: party, catalog: items, foes: pack.bosses.map(packFoe), statuses });
    const { frames } = act(setup, startBattle(setup, 1).state, { type: 'attack' });
    const hits = frames.filter(({ kind }) => kind === 'attack').flatMap(({ pops }) => pops).filter(({ kind }) => kind === 'damage').map(({ value }) => value);
    assert.ok(hits.length >= 4 && hits.every((hit) => hit > 200_000 && hit < 600_000), hits.join('、'));
  });
});
