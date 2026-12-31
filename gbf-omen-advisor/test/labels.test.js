import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeChoice, describeCondition, describeEffect, formatValue } from '../src/core/labels.js';
import { MANUAL_CONDITIONS } from '../src/core/omen-parser.js';
import { parseSkill } from '../src/core/skill-parser.js';

describe('文案', () => {
  it('伤害量带单位，次数直接写数字', () => {
    const amounts = [999, 12_345, 30_000_000, 99_999_999, 123_456_789];
    assert.deepEqual(amounts.map((value) => formatValue({ kind: 'damage' }, value)), ['999', '1.2 万', '3000 万', '1 亿', '1.2 亿']);
    assert.deepEqual([3, 24.46].map((value) => formatValue({ kind: 'hits' }, value)), ['3', '24.5']);
  });

  it('条件说明写清来源和门槛', () => {
    assert.equal(describeCondition({ kind: 'damage', source: 'ca' }), '奥义伤害');
    assert.equal(describeCondition({ kind: 'hits', threshold: 1_000_000 }), '命中（单次 ≥ 100 万）');
    assert.equal(describeCondition({ kind: 'skillUse', skillType: 'debuff' }), '使用弱体技能');
  });

  it('每个手动选项的文字都不重复', () => {
    const labels = MANUAL_CONDITIONS.map(describeChoice);
    assert.equal(new Set(labels).size, labels.length);
    assert.ok(labels.every((label) => !label.includes('undefined')), labels.join());
  });

  it('列出从技能说明里认出的效果', () => {
    const describe = (text, iconType) => describeEffect(parseSkill(text, iconType));
    assert.deepEqual(describe('敵に5回光属性ダメージ', 1), ['5 次伤害']);
    assert.deepEqual(describe('敵の強化効果を1つ無効化', 4), ['驱散 1']);
    assert.deepEqual(describe('味方全体の奥義ゲージUP(30%)', 3), ['全队奥义槽 +30%']);
  });
});
