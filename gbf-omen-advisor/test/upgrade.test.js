import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLearned, LEARNED_VERSION } from '../src/core/learner.js';
import { upgradeKnowledge } from '../src/core/upgrade.js';

describe('旧版本存下来的资料', () => {
  it('技能和召唤石的记录留着，普攻、奥义、连锁重新学', () => {
    const book = { x: { samples: [{ hits: [], statuses: {} }], at: 1 } };
    const old = { skills: book, summons: book, attacks: book, cas: book, chain: { samples: [{ hits: [], count: 4 }] } };
    assert.deepEqual(upgradeKnowledge({ learned: old, rules: { a: 1 } }), { learned: { ...createLearned(), skills: book, summons: book }, rules: { a: 1 } });
  });

  it('现在的格式原样返回，没有的项目不补', () => {
    const learned = { ...createLearned(), version: LEARNED_VERSION };
    const saved = { learned, statusNames: { 1: { name: '無敵' } }, rules: {} };
    const upgraded = upgradeKnowledge(saved);
    assert.deepEqual([upgraded.learned === learned, upgraded.statusNames === saved.statusNames], [true, true], '没改的不用重新存');
    assert.deepEqual(upgradeKnowledge({}), {});
  });

  it('以前把「奥義ゲージ+16%」当成状态名字的去掉，说明留着', () => {
    const statusNames = { 1061: { name: '奥義ゲージ+16%' }, 1062: { name: '奥義ゲージ+5%', detail: '说明' }, 1028: { name: '無敵' } };
    assert.deepEqual(upgradeKnowledge({ statusNames }).statusNames, { 1062: { detail: '说明' }, 1028: { name: '無敵' } });
  });
});
