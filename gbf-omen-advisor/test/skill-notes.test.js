import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ANYONE, readNote, skillUserOf } from '../src/core/skill-notes.js';
import { clausesOf, parseSkill } from '../src/core/skill-parser.js';

const NAMES = {
  69615: { name: '成就の慧矢' },
  69616: { name: '成就の慧矢' },
  7837: { name: '霊符' },
  3321: { name: '紅之舞・暁' },
  3332: { name: '神気煥発', detail: '通常攻撃1回毎に2ヒットする状態' },
};
const user = (statuses = [], extra = {}) => skillUserOf({ statuses, labels: {}, hp: 50, hpMax: 100, ...extra }, NAMES);
/** 读一段补充，只留现在算数的。 */
const active = (note, who = ANYONE, main = '') =>
  readNote(note.split(/[/、]/), main, who)
    .filter(({ holds }) => holds)
    .map(({ clause }) => clause);

describe('身上的状态有几层', () => {
  it('层数在下划线后面，或者是五位编号的最后一位，或者看有几个', () => {
    const { levelOf } = user(['69616', '7837_10', '3332', '3332']);
    assert.deepEqual(['成就の慧矢', '成就の慧矢Lv', '霊符', '神気煥発'].map(levelOf), [6, 6, 10, 2]);
  });

  it('见过这个名字但身上没有是 0 层，没见过的说不准', () => {
    const { levelOf } = user([], { labels: { 9999: '天馬' } });
    assert.deepEqual(['霊符', '天馬', '紅之舞', '回避'].map(levelOf), [0, 0, null, null]);
  });
});

describe('带条件的补充', () => {
  it('几层的时候、几层以上、消费几层', () => {
    const arrow = '成就の慧矢が6の時、1ターンに連続2回まで使用可能';
    assert.deepEqual([active(arrow, user(['69616'])), active(arrow, user(['69615'])), active(arrow)], [['1ターンに連続2回まで使用可能'], [], []]);
    assert.deepEqual(active('霊符が5以上の時、追撃効果', user(['7837_7'])), ['追撃効果']);
    const spend = (level) => readNote(['霊符を3消費してこのアビリティが再度使用可能になる'], '', user([`7837_${level}`])).map(({ holds, times }) => [holds, times]);
    assert.deepEqual([spend(10), spend(2)], [[[true, 3]], [[false, 0]]]);
  });

  it('「……効果中」「……時に」说的是状态', () => {
    const strike = '神気煥発効果中、ターン経過無しで通常攻撃を実行';
    assert.deepEqual([active(strike, user(['3332'])), active(strike, user())], [['ターン経過無しで通常攻撃を実行'], []]);
    assert.deepEqual(active('神気煥発時に追撃効果', user(['3332'])), ['追撃効果']);
  });

  it('一个条件管到下一个条件为止', () => {
    const note = '霊符を7消費して自分が即座に奥義発動可能/奥義再発動(1回)効果追加/神気煥発効果中、追撃効果';
    assert.deepEqual(active(note, user(['7837_8'])), ['自分が即座に奥義発動可能', '奥義再発動(1回)効果追加']);
    assert.deepEqual(active(note, user(['3332'])), ['追撃効果']);
  });

  it('这个技能自己给的状态，用了就有', () => {
    assert.deepEqual(active('効果中、追撃効果/3回被ダメージで解除'), ['追撃効果', '3回被ダメージで解除']);
    assert.deepEqual(active('二兎追走効果が付与されていない時のみ使用可能/効果中、再攻撃効果/通常攻撃時に敵に4回光属性ダメージ/攻防DOWN'), ['再攻撃効果']);
    assert.deepEqual(active('無限の蒼槍効果中、追撃効果', ANYONE, '味方全体に無限の蒼槍効果(1回)'), ['追撃効果']);
    assert.deepEqual(active('絡繰が起動していない時のみ使用可能/絡繰起動中、与ダメージ上昇'), ['与ダメージ上昇']);
  });

  it('能用就说明满足了的条件，后面的都算数', () => {
    assert.deepEqual(active('蛇炎の威光Lvが10の時のみ使用可能/追撃効果'), ['追撃効果']);
    assert.deepEqual(active('「力の正位置」発動後のみ使用可能'), []);
  });

  it('HP 条件看现在的 HP', () => {
    const half = '自分のHPが50%以下の時、追撃効果';
    assert.deepEqual([active(half, user()), active(half, user([], { hp: 51 })), active(half)], [['追撃効果'], [], []]);
    assert.deepEqual(active('HPが50%以上の時、追撃効果', user()), ['追撃効果']);
  });

  it('说不准的不算：回避、敌人放特殊技、每回合、以后才会发生的', () => {
    for (const note of ['回避時に追撃効果', '敵が特殊技を使用時、追撃効果', '毎ターン奥義ゲージUP(10%)', '使用後、追撃効果', '2回発動で追撃効果', '消費数に応じて追撃効果', 'HP50%以下时追加伤害']) {
      assert.deepEqual(active(note, user(['3332'])), [], note);
    }
  });
});

describe('条件影响技能的效果', () => {
  const read = (text, iconType, who) => parseSkill(text, iconType, who);
  const pick = (effect, ...keys) => keys.map((key) => effect[key]);

  it('一回合能用几次、攒着的层数还够再用几次', () => {
    const arrow = '敵に火属性ダメージ◆成就の慧矢が6の時、1ターンに連続2回まで使用可能';
    assert.deepEqual([read(arrow, 1, user(['69616'])).perTurn, read(arrow, 1).perTurn], [2, 1]);
    const charm = 'ターゲットに関わらず3回自属性ダメージ/ランダムな弱体効果　◆霊符を3消費してこのアビリティが再度使用可能になる';
    assert.deepEqual(pick(read(charm, 1, user(['7837_10'])), 'hits', 'debuffs', 'again'), [3, 1, 3]);
    assert.equal(read(charm, 1).again, 0);
  });

  it('满足条件时会追加普攻，现在不满足的另外记下', () => {
    const blade = '敵に3回光属性ダメージ◆神気煥発効果中、ターン経過無しで通常攻撃を実行';
    const both = (who) => pick(read(blade, 1, who), 'extraAttack', 'lacksAttack');
    assert.deepEqual([both(user(['3332'])), both(user()), both()], [['self', false], [null, true], [null, false]]);
  });

  it('说不准的补充也交代出来，好让练习场写明没有模拟', () => {
    const skipped = clausesOf('自分に追撃効果◆回避時に敵に4回光属性ダメージ', 3).filter(({ holds }) => !holds);
    assert.deepEqual(skipped.map(({ clause, note }) => [clause, note]), [['敵に4回光属性ダメージ', '回避時に敵に4回光属性ダメージ']]);
  });
});
