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
