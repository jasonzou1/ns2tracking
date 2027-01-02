import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle, skillKey } from '../src/core/battle-state.js';
import { adviseBuffs, warnOfBlindness } from '../src/core/buff-advice.js';
import { attack, member, omen, skill, startResponse } from './fixtures.js';
import { createSession } from './session.js';

const NAMES = {
  1383: { name: '追撃', detail: '通常攻撃時に自属性の追加ダメージが発生する状態' },
  1019: { name: '完全回避', detail: '効果中の被ダメージと弱体効果を無効化する状態' },
  10281: { name: '無敵', detail: '次に受ける被ダメージを無効化する状態' },
  700: { name: '全属性ダメージカット(70%)' },
  701: { name: '高揚', detail: '毎ターン奥義ゲージが上昇する状態' },
  702: { name: '再生', detail: '毎ターンHPが回復する状態' },
  '9001_3': { name: '星火' },
  '9001_5': { name: '星火' },
  1032: { name: '暗闇' },
};
const ECHO = ['1383', '通常攻撃時に自属性の追加ダメージが発生する状態', '3ターン'];
const UPLIFT = ['701', '毎ターン奥義ゲージが上昇する状態', '3ターン'];
const REGEN = ['702', '毎ターンHPが回復する状態', '3ターン'];

/** 队伍里只有这几个技能，都是第二个人的，编号从 1 开始。 */
const skillsOf = (...skills) => ({ 2: { pos: 1, list: Object.fromEntries(skills.map(([text, options = {}], i) => [i + 1, skill(i + 1, `技能${i + 1}`, text, 3, options)])) } });
const idOf = (number) => `${number}:技能${number}`;
const keyOf = (number) => skillKey({ abilityId: String(number) });

/**
 * @param {ReturnType<typeof skillsOf>} ability
 * @param {{members?: object[], summons?: object[], situation?: object, edit?: (state: object) => void}} [options] members 依次改前排的人
 */
function advise(ability, { members = [], summons = [], situation = {}, edit = () => {}, preferences = {}, response = {} } = {}) {
  const people = ['剣士', '術士', '歌姫', '盾騎士'].map((name, i) => member(name, { leader: i === 0 ? 1 : 0 }));
  const { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse({ player: { param: people }, ability, summon: summons, supporter: null, ...response }) });
  members.forEach((changes, i) => Object.assign(state.members[i], changes));
  edit(state);
  const context = { state, statusNames: NAMES, preferences };
  return adviseBuffs(context, { moveOf: () => undefined, needsGuard: false, access: 'open', planned: new Set(), kept: new Map(), ...situation });
}
/** 只有一个技能时：结论和每一行。 */
function adviseOne(text, options, skillOptions) {
  const [{ verdict, lines }] = advise(skillsOf([text, skillOptions]), options);
  return [verdict, ...lines.map((line) => [line.worth, line.label, line.text].filter(Boolean).join('|'))];
}
const source = (by, { at = 5, turns = 3, times = 1 } = {}) => ({ by, at, turns, count: 1, times });
const everyone = (changes) => Array.from({ length: 4 }, () => changes);

describe('已经有了的', () => {
  const echo = (options) => adviseOne('味方全体に追撃効果', options, { gives: [ECHO] });

  it('都没有就推荐，写清楚给什么', () => {
    assert.deepEqual(echo(), ['press', 'useful|追击 3 回合']);
  });

  it('自己以前给的还剩几回合：白按；只剩这回合：下回合再按', () => {
    const held = (at) => everyone({ statuses: ['1383'], sources: { 1383: [source(idOf(1), { at })] } });
    assert.deepEqual(echo({ members: held(5) }), ['wasted', 'useless|追击 3 回合|全员还剩 3 回合，再按只是重新计时']);
    assert.deepEqual(echo({ members: held(3) }), ['wait', 'wait|追击 3 回合|全员只剩这回合，下回合再按正好接上']);
    assert.deepEqual(echo({ members: held(1) }), ['unsure', 'unsure|追击 3 回合|全员还在，剩几回合说不准'], '被延长过');
  });

  it('只有几个人有：大半用得上才推荐，并且说出是谁', () => {
    const held = { statuses: ['1383'], sources: { 1383: [source(idOf(1))] } };
    assert.deepEqual(echo({ members: [held] }), ['press', 'useful|追击 3 回合|主角还剩 3 回合，再按只是重新计时；術士、歌姫、盾騎士还没有']);
    assert.deepEqual(echo({ members: [held, held, held] }), ['partial', 'partial|追击 3 回合|主角、術士、歌姫还剩 3 回合，再按只是重新计时；盾騎士还没有']);
  });

  it('别的技能给的：叠不叠得上，状态表里写明了的才敢说', () => {
    const other = (id) => ({ members: everyone({ statuses: [id], sources: { [id]: [source(idOf(2))] } }) });
    const first = (text, give, id) => advise(skillsOf([text, { gives: [give] }], ['敵に光属性ダメージ']), other(id)).find(({ name }) => name === '技能1').lines[0].text;
    assert.equal(first('味方全体に追撃効果', ECHO, '1383'), '全员已经有「技能2」给的同一种，叠不叠得上说不准');
    assert.equal(first('味方全体に高揚効果', UPLIFT, '701'), '全员已经有「技能2」给的同一种，不叠加，只算强的');
    assert.equal(first('味方全体に再生効果', REGEN, '702'), '全员已经有「技能2」给的同一种，同一边给的不叠，只算强的');
  });

  it('角色给的再生和召唤石给的能叠', () => {
    const summons = [{ id: '2040001', name: '星の守り', comment: '味方全体に再生効果', recast: '0', start_recast: '9' }];
    const members = everyone({ statuses: ['702'], sources: { 702: [source(idOf(1))] } });
    const [advice] = advise(skillsOf(['味方全体に再生効果', { gives: [REGEN], recast: 3 }]), { summons, members });
    assert.deepEqual([advice.type, advice.verdict, advice.lines[0].text], ['summon', 'press', '全员已经有「技能1」给的同类增益，角色和召唤石给的能叠']);
  });

  it('「累積」的再按还会加，写叠了几次', () => {
    const gives = [['1104', '攻撃力が上昇した状態(累積)', '']];
    const members = everyone({ statuses: ['1104'], sources: { 1104: [source(idOf(1), { turns: null, times: 2 })] } });
    assert.deepEqual(adviseOne('味方全体に攻撃UP(累積)', { members }, { gives }), ['press', 'useful|攻击 UP|全员叠了 2 次，再按还会往上加；上限多少游戏里没写']);
  });

  it('有层数的：满了就是白按', () => {
    const gives = [['9001_1', '攻撃力が上昇した状態(最大5/消去不可)', '']];
    const star = (statuses) => adviseOne('自分に星火を1つ付与(最大5)', { members: [{}, { statuses }] }, { gives });
    assert.deepEqual(star(['9001_5']), ['wasted', 'useless|「星火」（攻击 UP）|已经满 5 层']);
    assert.deepEqual(star(['9001_3']), ['press', 'useful|「星火」（攻击 UP）|现在 3 层，最多 5 层']);
  });

  it('再攻击不叠加，次数多的算', () => {
    const again = (attackCount) => adviseOne('自分がターン進行時に攻撃行動を2回行う', { members: [{}, { attackCount }] });
    assert.deepEqual([again(1), again(2), again(3)], [
      ['press', 'useful|一回合出手 2 次'],
      ['wasted', 'useless|一回合出手 2 次|这回合已经能出手 2 次'],
      ['wasted', 'useless|一回合出手 2 次|这回合已经能出手 3 次'],
    ]);
  });

  it('最近每轮都三连的，再加三连率也没用', () => {
    const rate = (swings) => adviseOne('自分のトリプルアタック確率UP', { members: [{}, { swings }] })[0];
    assert.deepEqual([rate([3, 3, 3, 3, 3, 3]), rate([3, 3, 3, 3, 3]), rate([1, 3, 3, 3, 3, 3])], ['wasted', 'press', 'press']);
    assert.equal(rate([1, 3, 3, 3, 3, 3, 3]), 'wasted', '只看最近六轮');
  });
});

describe('奥义槽、FC 槽', () => {
  const song = (charges, extra, situation) => adviseOne('味方全体の奥義ゲージUP(30%)', { members: charges.map((charge) => ({ charge, ...extra })), situation });

  it('装不装得下、加完能不能放', () => {
    assert.deepEqual(song([0, 10, 20, 65]), ['press', 'useful|奥义槽 +30%']);
    assert.deepEqual(song([70, 80, 20, 20]), ['press', 'useful|奥义槽 +30%|主角加完就能放奥义；術士只装得下 20%']);
    assert.deepEqual(song([100, 100, 80, 90]), ['partial', 'partial|奥义槽 +30%|主角、術士已经满了；歌姫、盾騎士只装得下 10～20%']);
    assert.deepEqual(song([100, 100, 100, 100]), ['wasted', 'useless|奥义槽 +30%|全员已经满了']);
  });

  it('这回合放完奥义就空出来了，先别按', () => {
    assert.deepEqual(song([100, 100, 100, 100], {}, { moveOf: () => ({ cas: 1, attacks: 0 }) }), ['wait', 'wait|奥义槽 +30%|全员已经满了，放完奥义再按']);
  });

  it('有的人涨得比写的多，说清楚能加多少', () => {
    assert.deepEqual(song([75, 75, 75, 75], { chargeGains: [1.4] }), ['partial', 'partial|奥义槽 +30%|全员能加 42%，只装得下 25%']);
  });

  it('FC 槽按这场的上限算', () => {
    const chain = (chainGauge, chainLimit) => adviseOne('FCゲージUP(100%)', { edit: (state) => Object.assign(state, { chainGauge, chainLimit }) })[1];
    assert.deepEqual([chain(0, 100), chain(60, 100), chain(60, 200), chain(200, 200)], [
      'useful|FC 槽 +100%',
      'partial|FC 槽 +100%|现在 60%，只装得下 40%',
      'useful|FC 槽 +100%',
      'useless|FC 槽 +100%|已经满 200%，先放一次 FC',
    ]);
  });
});

describe('回复、清弱体、冷却', () => {
  it('HP 都是满的就不用回；少得多才算值得', () => {
    const heal = (...ratios) => adviseOne('味方全体のHPを回復', { members: ratios.map((ratio) => ({ hp: 30_000 * ratio })) });
    assert.deepEqual([heal(), heal(1, 0.95), heal(1, 0.4, 0.8)], [
      ['wasted', 'useless|回复 HP|HP 都是满的'],
      ['unsure', 'unsure|回复 HP|最少的是術士，还有 95%，少了 1,500'],
      ['press', 'useful|回复 HP|最少的是術士，还有 40%，少了 18,000'],
    ]);
  });

  it('有人带着弱体才要清', () => {
    const clear = (members) => adviseOne('味方全体の弱体効果を1つ回復', { members });
    assert.deepEqual([clear([]), clear([{ debuffs: ['1032'] }])], [
      ['wasted', 'useless|清弱体|身上没有弱体'],
      ['press', 'useful|清弱体|主角身上有弱体'],
    ]);
  });

  it('还有别的技能在冷却才要缩短', () => {
    const cool = (...others) => advise(skillsOf(['味方全体のアビリティ使用間隔を2ターン短縮'], ...others))[0];
    assert.deepEqual([cool().verdict, cool().lines[0].label], ['wasted', '冷却缩短 2 回合']);
    assert.equal(cool(['敵に光属性ダメージ', { recast: 3 }]).lines[0].text, '「技能2」还在冷却');
  });
});

describe('挡伤害的：没有要挡的先留着，别撞在一起', () => {
  const dodge = (options) => adviseOne('自分に完全回避効果', { situation: { needsGuard: true }, ...options }, { gives: [['1019', '効果中の被ダメージと弱体効果を無効化する状態', '1ターン']] });

  it('这回合没有要挡的', () => {
    assert.deepEqual(dodge({ situation: {} }), ['wait', 'wait|完全回避|这回合没有要挡的，先留着']);
    assert.deepEqual(dodge(), ['press', 'useful|完全回避|这回合正用得上']);
  });

  it('已经有无敌、回避：会撞在一起', () => {
    const held = (id) => ({ members: [{}, { statuses: [id], sources: { [id]: [source('别的')] } }] });
    const nullify = (options) => adviseOne('自分に無敵効果', { situation: { needsGuard: true }, ...options }, { gives: [['1028', '効果中の被ダメージを無効化する状態', '1ターン']] });
    assert.deepEqual(nullify(held('1019')), ['wasted', 'useless|伤害无效|已经有「完全回避」，会撞在一起，白费一个']);
    assert.deepEqual(nullify(held('10281')), ['unsure', 'unsure|伤害无效|已经有「無敵」，会撞在一起，先用掉哪个说不准']);
  });

  it('减伤加在一起，到 100% 就满了', () => {
    const wall = (percent, statuses) => adviseOne(`味方全体に全属性ダメージカット(${percent}%)`, { situation: { needsGuard: true }, members: everyone({ statuses }) });
    assert.deepEqual([wall(70, []), wall(30, ['700']), wall(50, ['700']), wall(30, ['700', '700'])], [
      ['press', 'useful|全属性减伤|这回合正用得上'],
      ['press', 'useful|全属性减伤|全员已经减伤 70%，能加在一起'],
      ['partial', 'partial|全属性减伤|全员已经减伤 70%，加上这个超过 100%'],
      ['wasted', 'useless|全属性减伤|全员已经减伤 100%，不会再少了'],
    ]);
  });
});

describe('结合这回合的情况', () => {
  const ability = skillsOf(['自分に攻撃UP', { turns: 1 }], ['自分に奥義ダメージUP(1ターン)', { turns: 1 }], ['自分に追撃効果', { turns: 1 }]);
  const verdicts = (situation, rest) => Object.fromEntries(advise(ability, { situation, ...rest }).map(({ name, verdict }) => [name.slice(-1), verdict]));

  it('敌人打不进去、说不准打不打得进去时，攻击增益先留着', () => {
    assert.deepEqual(verdicts({ access: 'shut' }), { 1: 'wait', 2: 'wait', 3: 'wait' });
    assert.deepEqual(verdicts({ access: 'doubtful' }), { 1: 'wait', 2: 'wait', 3: 'wait' });
  });

  it('只有一回合的：放不了奥义就别开奥义增益，放奥义的人不用开普攻增益', () => {
    assert.deepEqual(verdicts({ moveOf: () => ({ cas: 0, attacks: 1 }) }), { 1: 'press', 2: 'wait', 3: 'press' });
    assert.deepEqual(verdicts({ moveOf: () => ({ cas: 1, attacks: 0 }) }), { 1: 'press', 2: 'press', 3: 'wait' });
  });

  it('解预兆的方案里要用的排最前面；要留给后面预兆的、设了「保留」的先留着，并写明原因', () => {
    const [first] = advise(ability, { situation: { planned: new Set([keyOf(3)]), kept: new Map([[keyOf(3), '终焉']]) } });
    assert.deepEqual([first.name, first.verdict, first.tags], ['技能3', 'planned', []]);
    const kept = advise(ability, { situation: { kept: new Map([[keyOf(1), '终焉']]) }, preferences: { [idOf(2)]: 'avoid' } }).filter(({ verdict }) => verdict === 'wait');
    assert.deepEqual(kept.map(({ name, tags }) => [name, tags]), [['技能1', ['后面的「终焉」要靠它']], ['技能2', ['你设了「保留」']]]);
  });

  it('在冷却的、不给增益的技能不列；增益以外还有什么也写上', () => {
    const mixed = skillsOf(['敵に5回光属性ダメージ/自分に攻撃UP'], ['敵に光属性ダメージ'], ['自分に攻撃UP', { recast: 2 }]);
    assert.deepEqual(advise(mixed).map(({ name, rest }) => [name, rest]), [['技能1', '伤害']]);
  });

  it('前排没有人用得上的', () => {
    assert.deepEqual(adviseOne('闇属性キャラに攻撃UP'), ['wasted', 'useless|攻击 UP|前排没有人用得上']);
  });
});

describe('我方打不中', () => {
  const warn = (members, names = NAMES) => {
    const { state } = reduceBattle(null, { endpoint: 'start', request: null, response: startResponse() });
    members.forEach((changes, i) => Object.assign(state.members[i], changes));
    return warnOfBlindness({ state, statusNames: names });
  };

  it('前排有人带着暗闇时提醒', () => {
    assert.equal(warn([{ statuses: ['1032'], debuffs: ['1032'] }]), '主角身上有「暗闇」，攻击会打空，先清掉再开攻击增益');
    assert.deepEqual([warn([]), warn([{ statuses: ['1032'], debuffs: ['1032'] }], {})], ['', ''], '没见过的状态不乱猜');
  });
});

describe('面板上', () => {
  it('用过之后马上变成「溢出」，过了两回合又推荐', () => {
    const ability = skillsOf(['味方全体に追撃効果', { gives: [ECHO] }]);
    const session = createSession({ statusNames: NAMES });
    const verdictAt = (view) => view.buffs[0].verdict;
    assert.equal(verdictAt(session.start(null, { ability })), 'press');

    const condition = (ids) => [0, 1, 2, 3].map((pos) => ({ cmd: 'condition', to: 'player', pos, condition: { buff: ids.map((status) => ({ status })), debuff: [] } }));
    const message = { cmd: 'message', data: { player: [0, 1, 2, 3].map((pos) => [{ pos, status: '1383', text: '追撃', type: 1 }]) } };
    const used = session.skill(1, [{ cmd: 'ability' }, message, ...condition(['1383'])], { ability });
    assert.equal(verdictAt(used), 'wasted');
    assert.equal(verdictAt(session.attack([attack(0, 1)], { ability, turn: 7 })), 'wait');
    assert.equal(verdictAt(session.attack([attack(0, 1), ...condition([])], { ability, turn: 8 })), 'press');
  });

  it('有解不掉的预兆时，挡伤害的才推荐', () => {
    const ability = skillsOf(['味方全体に全属性ダメージカット(70%)']);
    const verdict = (texts) => createSession().start(texts, { ability, ...(texts && { special_skill_indicate: [omen(texts)] }) }).buffs[0].verdict;
    assert.deepEqual([verdict(null), verdict(['あと99回攻撃を命中させる'])], ['wait', 'press']);
  });
});
