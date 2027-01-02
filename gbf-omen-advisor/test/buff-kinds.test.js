import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isBlock, isForAttack, isForCa, isForNormal, isGuard, kindLabel, kindsIn } from '../src/core/buff-kinds.js';

/** 每种写法都认成这几种。 */
const same = (kinds, ...texts) => {
  for (const text of texts) assert.deepEqual(kindsIn(text), kinds, text);
};

describe('认出是哪种增益', () => {
  it('攻击、防御', () => {
    same(['atkUp'], '攻撃力UP', '攻撃力が上昇した状態', '攻击力提升', 'Boost to ATK');
    same(['elementAtkUp'], '火属性攻撃UP', '闇属性攻撃力が上昇した状態', '光属性攻击UP');
    same(['defUp'], '防御力が上昇した状態', '防御UP', '防御力大幅提升');
    same(['atkUp', 'defUp'], '攻防UP');
  });

  it('连击率：名字里写几连击，说明里写几回攻击', () => {
    same(['taUp'], 'トリプルアタック確率UP', '3回攻撃の発生確率が上昇した状態', 'TA UP', '三连击概率提升');
    same(['daUp'], 'ダブルアタック確率UP', '二连击概率提升');
    same(['daUp', 'taUp'], '連続攻撃確率UP', '连续攻击率提升', '连击率提升');
    same(['sureTa'], '必ずトリプルアタック');
  });

  it('伤害和上限要分清是普攻、技能还是奥义的', () => {
    same(['capUp'], 'ダメージ上限UP', '伤害上限提升');
    same(['attackCapUp'], '通常攻撃のダメージ上限UP', '普攻伤害上限提升');
    same(['caCapUp'], '奥義ダメージ上限UP', '奥义伤害上限提升');
    same(['skillCapUp'], 'アビリティダメージ上限UP');
    same(['amplify'], '与ダメージ上昇', '与伤提升');
    same(['skillAmplify'], 'アビリティの与ダメージが上昇した状態');
    same(['caDamageUp'], '奥義性能UP');
  });

  it('追击、乱击、一回合出手几次', () => {
    same(['echo'], '追撃効果', '通常攻撃時に自属性の追加ダメージが発生する状態');
    same(['caEcho'], '奥義追撃(1回)', '奥义追击');
    same(['flurry'], '乱撃(1回)', '通常攻撃1回毎に3ヒットする状態', '乱击');
    same(['again'], '1ターンに攻撃行動を2回実行', '再攻撃', 'Strikes twice');
  });

  it('挡伤害的', () => {
    same(['dodge'], '完全回避', '敵の全ての攻撃を回避', '効果中の被ダメージと弱体効果を無効化する状態');
    same(['nullify'], '無敵', '次に受ける被ダメージを無効化する状態', '无敌', '伤害无效');
    same(['mirror'], '幻影', '幻影(2回)');
    same(['dodgeUp'], '回避率UP', '回避確率が上昇した状態');
    same(['cut'], '全属性ダメージカット(70%)', '被ダメージを50%軽減');
    same(['elementCut'], '火属性ダメージカット(50%)', '水属性の被ダメージを30%カットする状態');
    same(['shield'], 'バリア', '被ダメージを一定量無効化する状態');
    same(['immune'], '弱体無効(1回)', '弱体効果を1回無効化する状態');
  });

  it('奥义槽、回复、其他', () => {
    same(['chargeRegen'], '高揚', '毎ターン奥義ゲージが上昇する状態');
    same(['regen'], '再生', '毎ターンHPが回復する状態');
    same(['caReady'], '自分が即座に奥義発動可能', '奥義バースト');
    same(['caAgain'], '奥義再発動(1回)', '奥義が再発動する状態');
    same(['dispelGuard'], 'ディスペルガード');
    same(['hostilityUp'], '敵対心UP');
  });

  it('削弱的、没说给什么的都不算', () => {
    same([], '攻撃力DOWN', '敵に5回光属性ダメージ', '味方全体のHPを回復', '');
  });

  it('每种都有中文名', () => {
    assert.deepEqual(['nullify', 'dodge', 'mirror', 'taUp'].map(kindLabel), ['伤害无效', '完全回避', '幻影', '三连率 UP']);
  });
});

describe('什么时候用得上', () => {
  it('全是这一类才算，一样都没有的不算', () => {
    assert.deepEqual([isBlock(['nullify']), isBlock(['nullify', 'atkUp']), isBlock([])], [true, false, false]);
    assert.deepEqual([isGuard(['cut', 'shield']), isGuard(['cut', 'defUp'])], [true, false]);
    assert.deepEqual([isForAttack(['atkUp', 'echo']), isForAttack(['atkUp', 'defUp'])], [true, false]);
    assert.deepEqual([isForCa(['caEcho']), isForNormal(['taUp', 'echo']), isForNormal(['atkUp'])], [true, true, false]);
  });
});
