import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FATAL_CHAIN_ID } from '../src/core/battle-state.js';
import { createLearned, LEARNED_VERSION } from '../src/core/learner.js';
import { notices } from '../src/core/pages/notices.js';
import { upgradeKnowledge } from '../src/core/upgrade.js';

describe('旧版本存下来的资料', () => {
  it('召唤石的记录留着，普攻、奥义、连锁重新学', () => {
    const book = { x: { samples: [{ hits: [], statuses: {} }], at: 1 } };
    const old = { skills: {}, summons: book, attacks: book, cas: book, chain: { samples: [{ hits: [], count: 4 }] } };
    assert.deepEqual(upgradeKnowledge({ learned: old, rules: { a: 1 } }), { learned: { ...createLearned(), summons: book }, rules: { a: 1 } });
  });

  it('技能以前只按编号记：角色的换成带名字的，主角换职业后混在一起的丢掉', () => {
    const book = { 8000: 'a', 71: 'b', 99: 'c', [FATAL_CHAIN_ID]: 'd' };
    const roster = { leader: { name: '主角', skills: [{ id: '8000', name: '式神・蛟' }] }, 3040000001: { name: 'サンチラ', skills: [{ id: '71', name: '射将先馬+' }] }, 3040000002: { name: '只在编队页见过' } };
    const upgraded = upgradeKnowledge({ roster, learned: { skills: book }, evidence: { cas: { a: 1 }, skills: book, grids: {}, battle: { id: '1' } } });
    assert.deepEqual(upgraded.roster.leader, { name: '主角', skills: [{ id: '8000:式神・蛟', name: '式神・蛟' }] });
    assert.deepEqual(upgraded.learned.skills, { '71:射将先馬+': 'b', [FATAL_CHAIN_ID]: 'd' });
    assert.deepEqual(upgraded.evidence, { cas: { a: 1 }, skills: upgraded.learned.skills, grids: {}, battle: null });
    assert.deepEqual(upgradeKnowledge(upgraded), upgraded, '换过的不再动');
  });

  it('玩家给主角技能设的，当成是给最近用的那个职业的', () => {
    const roster = { leader: { skills: [{ id: '8000', name: '式神・蛟' }] } };
    const calculator = { turns: 5, potencies: { cas: { 9: {} }, skills: { 8000: { cap: 1 }, 'lib:Selma:1': { cap: 2 } } } };
    const upgraded = upgradeKnowledge({ roster, preferences: { 8000: 'avoid' }, calculator });
    assert.deepEqual(upgraded.preferences, { '8000:式神・蛟': 'avoid' });
    assert.deepEqual(upgraded.calculator, { turns: 5, potencies: { cas: { 9: {} }, skills: { '8000:式神・蛟': { cap: 1 }, 'lib:Selma:1': { cap: 2 } } } });
  });

  it('现在的格式原样返回，没有的项目不补', () => {
    const learned = { ...createLearned(), version: LEARNED_VERSION };
    const saved = { learned, statusNames: { 1: { name: '無敵' } }, rules: {}, roster: { leader: { skills: [{ id: '8000:式神・蛟' }] } }, evidence: { cas: {}, skills: {} }, preferences: {}, calculator: {} };
    const upgraded = upgradeKnowledge(saved);
    assert.deepEqual(Object.keys(saved).filter((key) => upgraded[key] !== saved[key]), [], '没改的不用重新存');
    assert.deepEqual(upgradeKnowledge({}), {});
  });

  it('后来才有的提醒照新的默认来：默认不提醒的不会一更新就响，自己开关过的不变', () => {
    const { kinds: _, ...old } = { ...notices.initial, off: ['hell'], volume: 0.2 };
    const upgraded = upgradeKnowledge({ notices: old }).notices;
    assert.deepEqual([upgraded.off, upgraded.kinds, upgraded.volume], [['hell', 'line'], notices.initial.kinds, 0.2]);
    const opened = { ...upgraded, off: [] };
    assert.equal(upgradeKnowledge({ notices: opened }).notices, opened);
  });

  it('以前把「奥義ゲージ+16%」当成状态名字的去掉，说明留着', () => {
    const statusNames = { 1061: { name: '奥義ゲージ+16%' }, 1062: { name: '奥義ゲージ+5%', detail: '说明' }, 1028: { name: '無敵' } };
    assert.deepEqual(upgradeKnowledge({ statusNames }).statusNames, { 1062: { detail: '说明' }, 1028: { name: '無敵' } });
  });
});
