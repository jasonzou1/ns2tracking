import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeChoice, describeCondition, describeEffect, describeHurt, describeNeed, describeTrigger, formatValue } from '../src/core/labels.js';
import { MANUAL_CONDITIONS } from '../src/core/omen-parser.js';
import { parseSkill } from '../src/core/skill-parser.js';
import * as n from '../src/data/notation.js';

describe('文案', () => {
  it('伤害量带单位，次数直接写数字', () => {
    const amounts = [999, 12_345, 30_000_000, 99_999_999, 123_456_789, 999_999_999, 1_234_567_890];
    assert.deepEqual(amounts.map((value) => formatValue({ kind: 'damage' }, value)), ['999', '1.2 万', '3000 万', '1 亿', '1.23 亿', '10 亿', '12.3 亿']);
    assert.deepEqual([3, 24.46].map((value) => formatValue({ kind: 'hits' }, value)), ['3', '24.5']);
  });

  it('条件说明写清来源和门槛', () => {
    assert.equal(describeCondition({ kind: 'damage', source: 'ca' }), '奥义伤害');
    assert.equal(describeCondition({ kind: 'hits', threshold: 1_000_000 }), '命中（单次 ≥ 100 万）');
    assert.equal(describeCondition({ kind: 'skillUse', skillType: 'debuff' }), '使用弱体技能');
  });

  it('一句话说清要求、伤害和出现时机', () => {
    const needs = [n.hits(30), n.hits(9, { threshold: 2_000_000 }), n.damage(20_000_000, 'ca'), n.fatalChain, n.status('burn', 'slow'), n.elements(6), n.skills(3, 'debuff')];
    assert.deepEqual(needs.map(describeNeed), [
      '命中 30 次',
      '命中 9 次（单次 ≥ 200 万）',
      '奥义伤害 2000 万',
      'FC',
      '附加灼热 / 减速',
      '6 种属性的伤害',
      '使用弱体技能 3 次',
    ]);
    const hurts = [n.toAll(20), n.random(12, 36), n.single(40), n.single(8, 2), n.fixedToAll(30_000), n.fixedRandom(6, 6_000), n.maxHpToAll(50), n.wipe, n.harmless, n.pierce(n.toAll(3))];
    assert.deepEqual(hurts.map(describeHurt), [
      '全体 20 倍',
      '随机 12 次，共 36 倍',
      '1 人 40 倍',
      '2 人，每人 8 倍',
      '全体固定 30,000',
      '随机 6 次，每次固定 6,000',
      '全体最大 HP 的 50%',
      '全灭',
      '不造成伤害',
      '全体 3 倍（无视防御）',
    ]);
    const triggers = [n.atHp(90, 70), n.ctMax(), n.ctMax(75, 52), n.ctMax(10, 0), n.everyTurns(6), n.atTurn(3), n.special('倒下 3 人时'), { type: 'after', prior: { zh: '轮回' } }];
    assert.deepEqual(triggers.map(describeTrigger), [
      'HP 90 / 70%',
      'CT 满',
      'HP 75～52% CT 满',
      'HP 10% 以下 CT 满',
      '每 6 回合',
      '第 3 回合',
      '倒下 3 人时',
      '「轮回」的下一回合',
    ]);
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
    assert.deepEqual(describe('フェイタルチェインゲージUP(100%)/奥義再発動(1回)/他のアビリティが即時使用可能になる', 3), ['FC 槽 +100%', '奥义再发动一次', '其他技能立即可用']);
    assert.deepEqual(describe('自分に追撃効果/1ターンに2回まで使用可能', 3), ['一回合能用 2 次']);
  });
});
