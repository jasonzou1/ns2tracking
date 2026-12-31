import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { choicesOf, composeSetups, editsFor, IRRELEVANT, traitsKey } from '../src/core/damage/setup.js';
import { createLearned } from '../src/core/learner.js';
import { readParty } from '../src/core/party.js';
import { deckResponse } from './fixtures.js';

const party = readParty(deckResponse(), 1);
const ICONS = { 'a.png': 'magna', 'b.png': 'cap' };
const known = (extra = {}) => ({ icons: ICONS, roster: {}, traits: {}, learned: createLearned(), ...extra });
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

  it('可以换上见过的角色，带着他的技能和实战伤害', () => {
    const learned = createLearned();
    const dealt = (value) => ({ hits: [{ value, source: 'skill' }] });
    learned.skills['71'] = { at: 1, samples: [dealt(1_000_000), dealt(3_000_000)] };
    const skills = [
      { id: '71', name: '斬撃', text: '敵に火属性ダメージ/自分の奥義ゲージUP(20%)', iconType: 1, recastMax: 5 },
      { id: '72', name: '鼓舞', text: '味方全体の攻撃UP', iconType: 3, recastMax: 7 },
      { id: '73', name: '連撃', text: '敵に5回ダメージ', iconType: 1, recastMax: 3 },
    ];
    const roster = { 9: { name: '新人', pid: '9_01', skills, at: 1 } };
    const { now } = compose({ lineup: { 1: '9', 2: '不存在' } }, { roster, learned, traits: { 9: { da: 40 } } });
    assert.deepEqual(now.members.map(({ name }) => name), ['主角', '新人', '魔法使い', '射手']);
    const [, partner] = now.members;
    assert.equal(partner.pid, '9_01');
    assert.equal(partner.da, 40);
    assert.equal(partner.ta, 3);
    assert.deepEqual(partner.skills, [
      { name: '斬撃', recastMax: 5, charge: { self: 20, party: 0 }, ta: null, instantCa: null, damage: 2_000_000, isUnknown: false },
      { name: '鼓舞', recastMax: 7, charge: { self: 0, party: 0 }, ta: null, instantCa: null, damage: 0, isUnknown: false },
      { name: '連撃', recastMax: 3, charge: { self: 0, party: 0 }, ta: null, instantCa: null, damage: 0, isUnknown: true },
    ]);
  });

  it('主角的数值每支队伍分开记', () => {
    assert.equal(traitsKey('leader', party), 'leader:1-11-3');
    assert.equal(traitsKey('9', party), '9');
    assert.equal(compose({}, { traits: { 'leader:1-11-3': { caMultiplier: 550 } } }).now.members[0].caMultiplier, 550);
  });

  it('手动填写总是可选，填之前算不出攻击力', () => {
    const [blank] = choicesOf([]);
    assert.deepEqual(choicesOf([party]).map(({ id }) => id), [party.id, blank.id]);
    assert.equal(composeSetups(blank, editsFor(blank), known()).now.attack, null);
  });
});
