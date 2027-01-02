import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { giftsOf } from '../src/core/gifts.js';
import { skillUserOf } from '../src/core/skill-notes.js';

const BUFF = 3;
const DAMAGE = 1;
/** 技能详情里的一条。 */
const give = (id, details, turns = null) => ({ id, details: [details].flat(), turns });
const read = (text, { gives, turns, iconType = BUFF, ...context } = {}) => giftsOf({ text, iconType, gives, turns }, context);
const pick = (gift, ...keys) => keys.map((key) => gift[key]);

describe('说明里给了什么', () => {
  it('没有清单时只看文字：给谁、哪几种、持续几回合', () => {
    const { gifts, unread } = read('味方全体の攻撃UP/防御UP', { turns: 3 });
    assert.deepEqual(gifts.map((gift) => pick(gift, 'type', 'reach', 'kinds', 'turns', 'id')), [
      ['status', 'party', ['atkUp'], 3, ''],
      ['status', 'party', ['defUp'], 3, ''],
    ]);
    assert.deepEqual(unread, []);
  });

  it('奥义槽、FC 槽、回复、清弱体、缩短冷却、延长强化', () => {
    const types = (text) => read(text).gifts.map((gift) => pick(gift, 'type', 'amount'));
    assert.deepEqual(types('味方全体の奥義ゲージUP(30%)'), [['charge', 30]]);
    assert.deepEqual(types('味方全体のHPを回復/弱体効果を1つ回復'), [['heal', 0], ['clear', 0]]);
    assert.deepEqual(types('味方全体のアビリティ使用間隔を2ターン短縮'), [['cool', 2]]);
    assert.deepEqual(types('味方全体の強化効果を1ターン延長'), [['extend', 1]]);
    assert.deepEqual(types('自分のアビリティが即時使用可能'), [['ready', 0]]);
  });

  it('打敌人、削弱敌人的不是增益；打完之后没说给谁的增益是给自己的', () => {
    assert.deepEqual(read('敵に5回光属性ダメージ/攻撃DOWN', { iconType: DAMAGE }), { gifts: [], unread: [], attacks: false });
    const { gifts } = read('敵に5回光属性ダメージ/追撃効果', { iconType: DAMAGE });
    assert.deepEqual(gifts.map((gift) => pick(gift, 'reach', 'kinds')), [['self', ['echo']]]);
  });

  it('只给某个属性的人', () => {
    const { gifts } = read('水属性キャラの奥義ゲージUP(20%)/火属性キャラに追撃効果');
    assert.deepEqual(gifts.map(({ type, element }) => [type, element]), [['status', 1], ['charge', 2]]);
  });

  it('看不懂的原样留着，说明怎么用的句子不算', () => {
    assert.deepEqual(read('自分に攻撃UP/味方全体の星座が輝く').unread, ['味方全体の星座が輝く']);
    assert.deepEqual(read('自分に攻撃UP/使用後5ターン使用不可').unread, []);
  });

  it('数值：再攻击几次、减伤百分之几', () => {
    const amountOf = (text) => read(text).gifts[0].amount;
    assert.deepEqual(['自分がターン進行時に攻撃行動を2回行う', '味方全体に全属性ダメージカット(70%)', '自分に攻撃UP'].map(amountOf), [2, 70, 0]);
  });
});

describe('说明和详情里的清单对起来', () => {
  it('清单里有编号和持续几回合', () => {
    const { gifts } = read('味方全体に追撃効果/自分に無敵効果', {
      gives: [give('1383', '通常攻撃時に自属性の追加ダメージが発生する状態', 3), give('1028', '次に受ける被ダメージを無効化する状態')],
    });
    assert.deepEqual(gifts.map((gift) => pick(gift, 'id', 'reach', 'kinds', 'turns')), [
      ['1383', 'party', ['echo'], 3],
      ['1028', 'self', ['nullify'], null],
    ]);
  });

  it('好几种作用的是专有状态：叫什么名字、最多几层；清单里说明没提的是别的形态才给的，不算', () => {
    const fever = give('9001', ['攻撃力が上昇した状態(最大5/消去不可)', '毎ターン奥義ゲージが上昇する状態(最大5/消去不可)'], null);
    const { gifts } = read('自分に星火を2つ付与(最大5)', { gives: [fever, give('1019', '効果中の被ダメージと弱体効果を無効化する状態', 1)] });
    assert.deepEqual(gifts.map((gift) => pick(gift, 'id', 'name', 'isSpecial', 'kinds', 'max')), [['9001', '星火', true, ['atkUp', 'chargeRegen'], 5]]);
  });

  it('知道那个编号叫什么时用它的名字', () => {
    const { gifts } = read('自分に星火効果', { gives: [give('9001', ['攻撃力が上昇した状態(消去不可)'], 5)], names: { 9001: { name: '星火(1回)' } } });
    assert.deepEqual(pick(gifts[0], 'name', 'turns'), ['星火', 5]);
  });

  it('刻印按自己的属性给其中一种', () => {
    const crest = (id, element) => give(id, `${element}の魔力が増幅した状態(最大5)`);
    const { gifts } = read('味方全体に自属性の刻印を付与', { element: 2, gives: [crest('65271', '火'), crest('65281', '水')] });
    assert.deepEqual(gifts.map(({ id }) => id), ['65281']);
  });

  it('「リンクアビリティ」不是增益；「累積」再用一次会往上加', () => {
    const { gifts } = read('自分に攻撃UP(累積)', { gives: [give('1047', 'リンクアビリティを発動する状態'), give('1104', '攻撃力が上昇した状態(累積)')] });
    assert.deepEqual(gifts.map((gift) => pick(gift, 'id', 'isStacking')), [['1104', true]]);
  });
});

describe('带条件的补充', () => {
  const text = '自分に攻撃UP◆星火が3以上の時、自分に追撃効果';
  const names = { 9001: { name: '星火' } };
  const kindsFor = (statuses) => {
    const user = skillUserOf({ statuses, labels: {}, hp: 1, hpMax: 1 }, names);
    return read(text, { user }).gifts.map(({ kinds, isSure }) => [kinds[0], isSure]);
  };

  it('满足就算，不满足就不算，说不准的标出来', () => {
    assert.deepEqual(kindsFor(['9001_4']), [['atkUp', true], ['echo', true]]);
    assert.deepEqual(kindsFor(['9001_2']), [['atkUp', true]]);
    assert.deepEqual(read(text).gifts.map(({ kinds, isSure }) => [kinds[0], isSure]), [['atkUp', true], ['echo', false]]);
  });

  it('「效果中……」说的是那个状态有什么用，不是另外给的', () => {
    const { gifts } = read('自分に星火効果◆効果中、攻撃UP/追撃効果');
    assert.deepEqual(gifts.map((gift) => pick(gift, 'name', 'kinds')), [['星火', ['atkUp', 'echo']]]);
  });
});
