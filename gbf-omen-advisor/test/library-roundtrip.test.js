/**
 * 把策略库的每一条写成游戏里的日文，走一遍完整流程：
 * 认条件 → 认敌人 → 认预兆 → 出建议。库里写错的条件、对不上号的名字都会在这里露出来。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findBoss, findOmen } from '../src/core/guide.js';
import { parseRequirement } from '../src/core/omen-parser.js';
import { LIBRARY } from '../src/data/library.js';
import { omen } from './fixtures.js';
import { bossWith, createSession } from './session.js';

const STATUS_WORDS = {
  burn: '灼熱',
  poison: '毒',
  freeze: '氷結',
  icePrison: '氷牢',
  blind: '暗闇',
  charm: '魅了',
  sleep: '睡眠',
  paralyze: '麻痺',
  petrify: '石化',
  fear: '恐怖',
  gravity: 'グラビティ',
  slow: 'スロウ',
  elementDefDown: '水属性防御DOWN',
  elementAtkDown: '水属性攻撃DOWN',
  defDown: '防御DOWN',
  atkDown: '攻撃DOWN',
};
const HIT_SOURCES = { any: '', skill: 'アビリティで', ca: '奥義で', attack: '通常攻撃で' };
const DAMAGE_SOURCES = { any: '', skill: 'アビリティ', ca: '奥義', attack: '通常攻撃', plain: '無属性' };
const SKILL_WORDS = { damage: '攻撃', heal: '回復', buff: '強化', debuff: '弱体' };

/** 条件 → 游戏里的日文写法。 */
const WRITERS = {
  hits: ({ need, source, threshold }) => {
    if (threshold) return `${HIT_SOURCES[source]}${threshold / 1e4}万以上のダメージを${need}回与える`;
    return source === 'plain' ? `無属性ダメージを${need}回与える` : `${HIT_SOURCES[source]}${need}回ダメージを与える`;
  },
  damage: ({ need, source }) => `${DAMAGE_SOURCES[source]}ダメージを${need.toLocaleString('en-US')}与える`,
  debuff: ({ need }) => `弱体効果を${need}回与える`,
  status: ({ statuses }) => `${statuses.map((id) => STATUS_WORDS[id]).join('または')}を付与`,
  dispel: ({ need }) => `敵の強化効果を${need}つ消去`,
  caCount: ({ need }) => `奥義を${need}回発動`,
  ta: ({ need }) => `トリプルアタックを${need}回発動`,
  skillUse: ({ need, skillType }) => `${SKILL_WORDS[skillType] ?? ''}アビリティを${need}回使用する`,
  attackAction: ({ need }) => `攻撃行動を${need}回行う`,
  elements: ({ need }) => `${need}種類の属性ダメージを与える`,
  fatalChain: () => 'フェイタルチェインを発動',
  wait: ({ need }) => `${need}ターン経過`,
};
const write = (condition) => WRITERS[condition.kind](condition);

/** 按出现时机造一个局面。 */
function momentOf(trigger) {
  const hpPercent = trigger.type === 'hp' ? trigger.percents[0] : Math.min(100, trigger.from ?? 60);
  return { hpPercent, turn: trigger.type === 'turn' ? trigger.turn : 5, isCtMax: trigger.type === 'ct' };
}

const cases = LIBRARY.flatMap((boss) => boss.omens.map((guide) => ({ boss, guide, where: `${boss.id}「${guide.zh}」` })));

describe('策略库的每一条都用得上', () => {
  it('条件写成日文后能原样认回来', () => {
    for (const { guide, where } of cases) {
      for (const condition of guide.variants.flat()) {
        const { anyOf } = parseRequirement(write(condition));
        // 「灼热或毒」会拆成两种达成方式。
        const [found] = condition.kind === 'status' ? [{ ...anyOf[0], statuses: anyOf.flatMap(({ statuses }) => statuses) }] : anyOf;
        const expected = { ...condition, ...(condition.kind === 'status' && { statuses: condition.statuses.toSorted() }) };
        assert.deepEqual({ ...found, ...(found.statuses && { statuses: found.statuses.toSorted() }) }, expected, `${where}：${write(condition)}`);
      }
    }
  });

  it('每条放到它自己的局面里，认出来的就是它自己', () => {
    for (const { boss, guide, where } of cases) {
      const found = findBoss({ names: boss.names, hpMax: boss.hp[0] });
      for (const trigger of guide.when) {
        for (const conditions of guide.variants.length > 0 ? guide.variants : [[]]) {
          const match = findOmen(found, { name: guide.names[0], conditions, ...momentOf(trigger) });
          assert.equal(match?.guide, guide, `${where} ${JSON.stringify(trigger)}`);
        }
      }
    }
  });

  it('在对应的局面出现时，敌人、译名、取舍都对得上，面板内容完整', () => {
    for (const { boss, guide, where } of cases) {
      const { hpPercent: hp, turn, isCtMax } = momentOf(guide.when[0]);
      const [variant = []] = guide.variants;
      const texts = variant.map(write);
      const session = createSession();
      const shown = [omen(texts, { special_skill_name: guide.names[0], is_ct_max: isCtMax })];
      const view = session.start(null, { ...bossWith({ names: boss.names, hpMax: boss.hp[0], hp, ct: isCtMax ? 3 : 0 }), turn, special_skill_indicate: shown });

      assert.equal(view.bosses[0].name, boss.zh, where);
      assert.equal(view.omens[0].name, guide.zh, where);
      if (guide.level) assert.ok(view.omens[0].level.value === guide.level || view.omens[0].level.reason === '现在的 HP 防御也扛不住', `${where} 的重要程度`);
      assert.ok(view.omens[0].goals.every(({ known }) => known), `${where} 有条件没认出来`);
      assert.doesNotMatch(JSON.stringify(view), /undefined|NaN|null%|Infinity/, where);
    }
  });

  it('从满血到残血都能推算接下来的预兆', () => {
    for (const boss of LIBRARY) {
      for (const hp of [100, 74, 49, 24, 4]) {
        const view = createSession().start(null, { ...bossWith({ names: boss.names, hpMax: boss.hp[0], hp }), turn: 7 });
        const waits = view.upcoming.map(({ wait }) => wait);
        assert.ok(waits.every((wait) => /^(?:下回合|还早|(?:约 )?\d+ 回合后)$/.test(wait)), `${boss.id} ${hp}%：${waits}`);
        assert.equal(view.guides[0].omens.length, boss.omens.length, boss.id);
        assert.doesNotMatch(JSON.stringify(view), /undefined|NaN|Infinity/, boss.id);
      }
    }
  });
});
