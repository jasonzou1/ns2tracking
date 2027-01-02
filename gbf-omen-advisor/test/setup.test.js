import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { IRRELEVANT } from '../src/core/damage/bonuses.js';
import { choicesOf, composeSetups, editsFor } from '../src/core/damage/setup.js';
import { listedId } from '../src/core/library/listed.js';
import { createLearned } from '../src/core/learner.js';
import { readParty } from '../src/core/party.js';
import { deckResponse } from './fixtures.js';

const party = readParty(deckResponse(), 1);
const ICONS = { 'a.png': 'magna', 'b.png': 'cap' };
const known = (extra = {}) => ({ icons: ICONS, roster: {}, traits: {}, potencies: { cas: {}, skills: {} }, inferred: () => null, learned: createLearned(), ...extra });
const compose = (edits = {}, extra = {}) => composeSetups(party, { ...editsFor(party), ...edits }, known(extra));

describe('拼出计算器的输入', () => {
  it('认得的图标归到对应的加成，攻击力和属性攻击由预测伤害反推', () => {
    const { now, next, isChanged, isSolved, unknown } = compose();
    assert.equal(now.weapons.magna, 300);
    assert.equal(now.weapons.cap, 10);
    assert.ok(now.weapons.element > 0);
    assert.ok(now.attack > 0 && isSolved);
    assert.deepEqual(next, now);
    assert.equal(isChanged, false);
    assert.deepEqual(unknown, []);
  });

  it('没见过的图标列出来问玩家，指定为无关的就不再问', () => {
    const { now, unknown } = compose({}, { icons: { 'a.png': IRRELEVANT } });
    assert.deepEqual(unknown, [{ icon: 'b.png', value: 10 }]);
    assert.equal(now.weapons.magna, undefined);
  });

  it('更正现在的数值会重新反推攻击力；改成的数值只影响改动后', () => {
    const before = compose().now.attack;
    const corrected = compose({ now: { weapons: { normal: 100 } } });
    assert.ok(Math.abs(corrected.now.attack - before / 2) < 5);

    const changed = compose({ next: { weapons: { normal: 100 } } });
    assert.equal(changed.now.attack, before);
    assert.equal(changed.now.weapons.normal, undefined);
    assert.equal(changed.next.weapons.normal, 100);
    assert.equal(changed.next.attack, before);
    assert.equal(changed.isChanged, true);
    assert.equal(compose({ next: { attack: before, weapons: { magna: 300, normal: 0 } } }).isChanged, false, '填的和现在一样，不算改动');
  });

  it('玩家填的攻击力优先', () => {
    const { now, next, isSolved } = compose({ now: { attack: 50_000, weapons: {} } });
    assert.deepEqual([now.attack, next.attack, isSolved], [50_000, 50_000, false]);
  });

  it('武器盘变了就丢掉以前填的合计，换上的角色照旧', () => {
    const saved = { ...editsFor(party), now: { attack: 1, weapons: {} }, lineup: { 1: '9' } };
    assert.equal(editsFor(party, saved).now.attack, 1);
    const other = readParty(deckResponse({ info: { assumed_normal_damage: 1 } }), 2);
    assert.deepEqual(editsFor(other, saved).now, { weapons: {} });
    assert.deepEqual(editsFor(other, saved).lineup, { 1: '9' });
  });

  const SKILLS = [
    { id: '71', name: '斬撃', text: '敵に火属性ダメージ/自分の奥義ゲージUP(20%)', iconType: 1, recastMax: 5 },
    { id: '72', name: '鼓舞', text: '味方全体の攻撃UP', iconType: 3, recastMax: 7 },
    { id: '73', name: '連撃', text: '敵に5回ダメージ', iconType: 1, recastMax: 3 },
  ];
  const ROSTER = { 9: { name: '新人', pid: '9_01', skills: SKILLS, at: 1 } };
  const withNewcomer = (extra = {}) => compose({ lineup: { 1: '9', 2: '不存在' } }, { roster: ROSTER, ...extra }).now.members;

  it('可以换上见过的角色，带着他的技能和填过的数值', () => {
    const members = withNewcomer({ traits: { 9: { da: 40 } } });
    assert.deepEqual(members.map(({ name }) => name), ['主角', '新人', '魔法使い', '射手']);
    assert.deepEqual([members[0].picture, members[1].picture], [null, { kind: 'npc', names: ['9_01', '9'] }], '没见过主角的图，就没有');
    const { pid, da, ta, skills } = members[1];
    assert.deepEqual([pid, da, ta], ['9_01', 40, 3]);
    assert.deepEqual(skills.map(({ id, name, recastMax, charge }) => [id, name, recastMax, charge.self]), [['71', '斬撃', 5, 20], ['72', '鼓舞', 7, 0], ['73', '連撃', 3, 0]]);
  });

  it('奥义和技能的倍率：玩家填的优先，其次反推，再其次用实战平均，都没有就按常见的猜', () => {
    const learned = createLearned();
    const dealt = (value) => ({ hits: [{ value, source: 'skill' }] });
    learned.skills['71'] = { at: 1, samples: [dealt(1_000_000), dealt(3_000_000)] };
    const found = { multiplier: 80, low: 75, high: 85, cap: 100_000, isCapped: false, hits: 5, count: 2, isRough: false };
    const inferred = (book, key) => (book === 'skills' && key === '73' ? found : null);
    const strengthOf = (extra) => {
      const { ca, skills } = withNewcomer({ learned, inferred, ...extra })[1];
      return [ca, ...skills].map(({ basis, potency, damage = 0 }) => [basis, potency, damage]);
    };
    const typicalCa = ['typical', { multiplier: 450, cap: 1_685_000, hits: 1 }, 0];
    assert.deepEqual(strengthOf(), [typicalCa, ['measured', null, 2_000_000], ['none', null, 0], ['inferred', { multiplier: 80, cap: 100_000, hits: 5 }, 0]]);

    const typed = { cas: { 9: { cap: 2_020_000 } }, skills: { 71: { multiplier: 300 }, 73: { multiplier: 90, cap: 90_000 } } };
    assert.deepEqual(strengthOf({ potencies: typed }), [
      ['typed', { multiplier: 450, cap: 2_020_000, hits: 1 }, 0],
      ['typed', { multiplier: 300, cap: 700_000, hits: 1 }, 0],
      ['none', null, 0],
      ['typed', { multiplier: 90, cap: 90_000, hits: 5 }, 0],
    ]);

    const [, slash, , flurry] = strengthOf({ learned: createLearned(), inferred: () => null });
    assert.deepEqual(slash, ['typical', { multiplier: 540, cap: 700_000, hits: 1 }, 0]);
    assert.deepEqual([flurry[0], flurry[1].hits], ['typical', 5]);
    assert.ok(flurry[1].cap < slash[1].cap);
  });

  it('资料库里查到的倍率排在反推前面，连击率也用资料里的；玩家填的还是优先', () => {
    const listed = {
      id: 'Newcomer', name: 'Newcomer', isChosen: false, choices: [], versions: [], version: '0', traits: { da: 10, ta: 5 },
      ca: { multiplier: 500, cap: 2_020_000, hits: 1 },
      skills: [{ name: 'Slash', potency: { multiplier: 200, cap: 400_000, hits: 2, more: [{ multiplier: 50, cap: 80_000, hits: 3 }] } }, { name: 'Shout', potency: null }],
    };
    const asked = [];
    const library = (...call) => {
      asked.push(call);
      return call[0] === '9' ? listed : null;
    };
    const roster = { 9: { ...ROSTER[9], element: '火' } };
    const inferred = () => ({ multiplier: 80, low: 75, high: 85, cap: 100_000, isCapped: false, hits: 5, count: 2, isRough: false });
    const [, member] = withNewcomer({ roster, library, inferred, matches: { 9: { version: '0' } }, traits: { 9: { ta: 8 } } });
    assert.deepEqual([member.da, member.ta], [10, 8]);
    assert.deepEqual([member.ca.basis, member.ca.potency.multiplier, member.ca.found.multiplier], ['library', 500, 80]);
    assert.deepEqual([member.skills[0].basis, member.skills[0].potency], ['library', listed.skills[0].potency]);
    // 第三个技能资料里没有，照旧用反推的。
    assert.deepEqual([member.skills[2].basis, member.skills[2].potency.multiplier], ['inferred', 80]);
    assert.deepEqual(asked.find(([id]) => id === '9'), ['9', { name: '新人', element: 'fire', skills: [{ recastMax: 5, hits: 1 }, { recastMax: 7, hits: 0 }, { recastMax: 3, hits: 5 }] }, { version: '0' }]);
    assert.ok(!asked.some(([id]) => id === 'leader'), '主角不查');

    const typed = withNewcomer({ roster, library, potencies: { cas: { 9: { multiplier: 600 } }, skills: {} } })[1].ca;
    assert.deepEqual([typed.basis, typed.potency.multiplier, typed.potency.cap], ['typed', 600, 2_020_000]);
  });

  it('没带进过战斗的角色用资料里的技能；也可以直接换上资料里的角色', () => {
    const help = { charge: { self: 0, party: 10 }, ta: null, instantCa: null, multiAttack: null };
    const listed = {
      id: 'Selma', name: 'Selma', traits: {}, choices: [], versions: [], ca: { multiplier: 500, cap: 1, hits: 1 },
      skills: [{ name: 'Slash', potency: { multiplier: 300, cap: 5, hits: 1 }, recastMax: 6, ...help }, { name: 'Shout', potency: null, recastMax: 8, ...help }],
    };
    const asked = [];
    const library = (id, seen, chosen) => {
      asked.push([id, chosen]);
      return listed;
    };
    const lineup = { 1: listedId('Selma') };
    const [, chosen, plain] = compose({ lineup }, { library }).now.members;
    assert.deepEqual([chosen.id, chosen.name, chosen.pid], ['lib:Selma', 'Selma', null]);
    assert.deepEqual(asked[0], ['lib:Selma', { entry: 'Selma' }]);
    for (const { skills } of [chosen, plain]) assert.deepEqual(skills.map(({ basis, recastMax, charge }) => [basis, recastMax, charge.party]), [['library', 6, 10], ['none', 8, 10]]);
    assert.equal(chosen.skills[0].id, 'lib:Selma:1');
    assert.equal(plain.name, '魔法使い');
    // 资料库还没读进来时先用原来的人。
    assert.equal(compose({ lineup }).now.members[1].name, '剣士');
  });

  it('资料里写着不打伤害的，没有实战记录就不猜', () => {
    const library = (id) => (id === '9' ? { id: 'Newcomer', traits: {}, choices: [], versions: [], ca: null, skills: [{ name: 'Slash', potency: null }] } : null);
    const [, member] = withNewcomer({ library });
    assert.deepEqual([member.ca.basis, member.ca.potency.multiplier, member.skills[0].basis], ['library', 0, 'none']);
  });

  it('用过但没有伤害的技能不当作会打伤害', () => {
    const learned = createLearned();
    learned.skills['73'] = { at: 1, samples: [{ hits: [] }] };
    assert.equal(withNewcomer({ learned })[1].skills[2].basis, 'none');
  });

  it('主角的数值每支队伍分开记', () => {
    const { da, ca } = compose({}, { traits: { 'leader:1-11-3': { da: 25 } }, potencies: { cas: { 'leader:1-11-3': { multiplier: 550 } }, skills: {} } }).now.members[0];
    assert.deepEqual([da, ca.potency.multiplier], [25, 550]);
  });

  it('手动填写总是可选，填之前算不出攻击力', () => {
    const [blank] = choicesOf([]);
    assert.deepEqual(choicesOf([party]).map(({ id }) => id), [party.id, blank.id]);
    assert.equal(composeSetups(blank, editsFor(blank), known()).now.attack, null);
  });
});
