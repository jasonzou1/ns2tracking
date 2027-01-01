import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRequirement } from '../src/core/omen-parser.js';

const hits = (need, extra = {}) => ({ kind: 'hits', source: 'any', need, ...extra });
const damage = (need, extra = {}) => ({ kind: 'damage', source: 'any', need, ...extra });

const CASES = {
  // 日文
  '敵に30回ダメージを与える': [hits(30)],
  '１ターンに２０回ダメージを与える': [hits(20, { perTurn: true })],
  '敵に合計2000万ダメージを与える': [damage(20_000_000)],
  '1億2000万ダメージを与える': [damage(120_000_000)],
  'アビリティダメージを合計350万与える': [damage(3_500_000, { source: 'skill' })],
  'アビリティで30回ダメージを与える': [hits(30, { source: 'skill' })],
  '奥義ダメージ600万': [damage(6_000_000, { source: 'ca' })],
  '通常攻撃で1000万ダメージ': [damage(10_000_000, { source: 'attack' })],
  '3,333,333以上の無属性ダメージを与える': [damage(3_333_333, { source: 'plain' })],
  '200万以上のダメージを9回与える': [hits(9, { threshold: 2_000_000 })],
  '弱体効果を5回与える': [{ kind: 'debuff', need: 5 }],
  '敵の強化効果を1つ消去': [{ kind: 'dispel', need: 1 }],
  'ディスペルを命中させる': [{ kind: 'dispel', need: 1 }],
  '奥義を4回発動': [{ kind: 'caCount', need: 4 }],
  'アビリティを12回使用する': [{ kind: 'skillUse', need: 12 }],
  '弱体アビリティを3回使用': [{ kind: 'skillUse', need: 3, skillType: 'debuff' }],
  'トリプルアタックを4回発動': [{ kind: 'ta', need: 4 }],
  // 现在游戏里显示的是这种缩写
  '3回攻撃4回': [{ kind: 'ta', need: 4 }],
  '2回攻撃4回': [{ kind: 'unknown', need: 1 }],
  '150万ダメ7ヒット': [hits(7, { threshold: 1_500_000 })],
  '20,000,000奥義ダメ': [damage(20_000_000, { source: 'ca' })],
  '15,000,000アビダメ': [damage(15_000_000, { source: 'skill' })],
  '弱体効果7回': [{ kind: 'debuff', need: 7 }],
  'ディスペル2回': [{ kind: 'dispel', need: 2 }],
  'フェイタルチェインを発動': [{ kind: 'fatalChain', need: 1 }],
  'チェインバーストを発動': [{ kind: 'chainBurst', need: 1 }],
  '召喚を1回行う': [{ kind: 'summon', need: 1 }],
  '灼熱効果を付与': [{ kind: 'status', need: 1, statuses: ['burn'] }],
  '水属性防御DOWNを付与': [{ kind: 'status', need: 1, statuses: ['elementDefDown'] }],
  '攻撃行動を6回行う': [{ kind: 'attackAction', need: 6 }],
  '6種類の属性ダメージを与える': [{ kind: 'elements', need: 6 }],
  '6ターン経過': [{ kind: 'wait', need: 6 }],
  '1回200万以上のダメージを10回与える': [hits(10, { threshold: 2_000_000 })],
  // 英文
  'Deal 30 hits': [hits(30)],
  'Deal 20,000,000 DMG': [damage(20_000_000)],
  'Deal 10M skill DMG': [damage(10_000_000, { source: 'skill' })],
  'Deal 2,000,000 or more DMG 9 times': [hits(9, { threshold: 2_000_000 })],
  'Inflict 10 debuffs': [{ kind: 'debuff', need: 10 }],
  'Remove 3 buffs': [{ kind: 'dispel', need: 3 }],
  'Use 4 charge attacks': [{ kind: 'caCount', need: 4 }],
  'Use 12 skills': [{ kind: 'skillUse', need: 12 }],
  'Perform 4 triple attacks': [{ kind: 'ta', need: 4 }],
  // 中文
  '造成30次伤害': [hits(30)],
  '给予10次弱体效果': [{ kind: 'debuff', need: 10 }],
  '技能伤害350万': [damage(3_500_000, { source: 'skill' })],
};

describe('预兆条件解析', () => {
  for (const [text, expected] of Object.entries(CASES)) {
    it(text, () => assert.deepEqual(parseRequirement(text).anyOf, expected));
  }

  it('识别文本自带的进度', () => {
    assert.deepEqual(parseRequirement('敵に40回ダメージ(12/40)').anyOf, [hits(40, { done: 12 })]);
    assert.deepEqual(parseRequirement('ダメージ 1,200万/2,000万').anyOf, [damage(20_000_000, { done: 12_000_000 })]);
    assert.deepEqual(parseRequirement('あと28回ダメージを与える').anyOf, [hits(28, { countdown: true })]);
  });

  it('「或」连接的写法拆成多种达成方式，回合数不当作次数', () => {
    assert.deepEqual(parseRequirement('6ターン以内にトリプルアタック18回or奥義18回').anyOf, [
      { kind: 'ta', need: 18 },
      { kind: 'caCount', need: 18 },
    ]);
  });

  it('进度变化时 key 不变', () => {
    assert.equal(parseRequirement('敵に40回ダメージ(12/40)').key, parseRequirement('敵に40回ダメージ(31/40)').key);
    assert.equal(parseRequirement('残り1億2000万ダメージ').key, parseRequirement('残り800万ダメージ').key);
  });

  it('认不出的文本标为 unknown，指定规则后按规则解析', () => {
    const text = '星の力を3つ集める';
    const { key, anyOf } = parseRequirement(text);
    assert.deepEqual(anyOf, [{ kind: 'unknown', need: 1 }]);
    const rules = { [key]: { condition: { kind: 'summon' }, numberIndex: 0 } };
    assert.deepEqual(parseRequirement('星の力を5つ集める', rules).anyOf, [{ kind: 'summon', need: 5 }]);
  });

  it('空文本和奇怪的 key 不会出错', () => {
    assert.equal(parseRequirement('').anyOf[0].kind, 'unknown');
    assert.equal(parseRequirement('constructor').anyOf[0].kind, 'unknown');
  });
});
