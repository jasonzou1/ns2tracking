import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL_BUFFS, parseSkill } from '../src/core/skill-parser.js';

const RED = 1;
const GREEN = 2;
const YELLOW = 3;
const BLUE = 4;

/** 只比较列出来的字段。 */
function check(text, iconType, expected) {
  it(text.replace(/<[^>]*>/g, ''), () => {
    const effect = parseSkill(text, iconType);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(effect[key], value, key);
  });
}

describe('技能说明解析', () => {
  check('敵に5回光属性ダメージ', RED, { hits: 5 });
  check('敵に4倍闇属性ダメージ/闇属性防御DOWN(累積)/灼熱効果', RED, { hits: 1, debuffs: 2, statuses: ['elementDefDown', 'burn'] });
  check('敵全体の攻撃力と防御力DOWN', BLUE, { hits: 0, debuffs: 2 });
  check('敵の強化効果を1つ無効化', BLUE, { dispels: 1, debuffs: 0 });
  check('敵の強化効果を全て無効化', BLUE, { dispels: ALL_BUFFS });
  check('敵に無属性ダメージ<br><span class=text-blue>◆2回発動</span>', RED, { hits: 2, plain: true });
  check('味方全体の奥義ゲージUP(30%)', YELLOW, { charge: { self: 0, party: 30 } });
  check('自分が即座に奥義発動可能/必ずトリプルアタック', YELLOW, { instantCa: 'self', ta: 'self' });
  check('味方全体がターン進行なしで通常攻撃を行う', YELLOW, { extraAttack: 'party', hits: 0 });
  check('味方全体のHPを回復/弱体効果を1つ回復', GREEN, { heal: true, debuffs: 0 });
  check('味方全体に全属性ダメージカット(70%)/被ダメージ無効(1回)', YELLOW, { defenses: ['cut', 'nullify'], hits: 0 });
  check('自分の攻撃UP/防御DOWN', YELLOW, { debuffs: 0 });
  check('敵に3回水属性ダメージ/自分がターン進行時に攻撃行動を2回行う', RED, { hits: 3, multiAttack: { reach: 'self', count: 2 }, extraAttack: null });
  check('自分以外の水属性キャラがターン進行時に攻撃行動を2回行う', YELLOW, { multiAttack: { reach: 'others', count: 2 } });
  check('敵に15回ダメージ/主人公に再攻撃効果', RED, { hits: 15, multiAttack: { reach: 'leader', count: 2 } });
  check('味方全体に再攻撃効果', YELLOW, { multiAttack: { reach: 'party', count: 2 } });
  check('自分がターン経過無しで通常攻撃を実行', YELLOW, { extraAttack: 'self', multiAttack: null });
  check('味方全体にディスペルガード効果', YELLOW, { dispels: 0 });
  check('自分のHPが最大値の30%分回復', GREEN, { heal: true });
  check('敵に水属性ダメージ/感電Lvが1上昇', RED, { hits: 1, debuffs: 1 });
  check('敵の連続攻撃確率DOWN', BLUE, { debuffs: 2 });
  check('敵に10回自分の有利属性ダメージ/防御DOWN', RED, { hits: 10, debuffs: 1 });

  check('自分以外の火属性キャラの奥義ゲージUP(200%)/奥義再発動(1回)', YELLOW, { charge: { self: -200, party: 200 }, caRepeat: 'others' });
  check('火属性キャラに被ダメージ無効/フェイタルチェインゲージUP(100%)', YELLOW, { chainGauge: 100, defenses: ['nullify'], charge: { self: 0, party: 0 } });
  check('自分に神気煥発効果/他のアビリティが即時使用可能になる', YELLOW, { readiesSkills: true });
  check('自分に乱撃(3ヒット)効果(1回)/ターン経過なしで通常攻撃を実行', YELLOW, { hits: 0, extraAttack: 'self' });
  check('敵に2回火属性ダメージ/狐火を付与/火傷Lvが1上昇(最大10)', RED, { hits: 2, debuffs: 2 });
  check('味方全体に刻印を付与', YELLOW, { debuffs: 0 });
  check('自分に槍の構え効果◆効果中、通常攻撃のヒット数が1ヒット増加', YELLOW, { hits: 0 });
  check('敵に光属性ダメージ◆2回発動で味方全体に追撃効果', RED, { hits: 1 });

  check('对敌方单体造成5次水属性伤害/攻防DOWN(累积)', RED, { hits: 5, debuffs: 2 });
  check('驱散敌方全体1个强化效果/攻击DOWN', BLUE, { dispels: 1, debuffs: 1 });
  check('自身伤害上限UP/受到的伤害减轻', YELLOW, { hits: 0 });
  check('敌方获得可解除预兆解除', BLUE, { cancelsOmen: true });

  check('5-hit Wind DMG to a foe / Inflict Def Down', RED, { hits: 5, debuffs: 1, statuses: ['defDown'] });
  check('Remove 1 buff from all foes', BLUE, { dispels: 1 });
  check('All allies gain 30% charge bar', YELLOW, { charge: { self: 0, party: 30 } });

  it('有触发条件的补充说明不算进估计', () => {
    const { hits, debuffs } = parseSkill('敵に光属性ダメージ◆回避時に敵全体に光属性ダメージ/暗闇効果', RED);
    assert.deepEqual({ hits, debuffs }, { hits: 1, debuffs: 0 });
  });
});
