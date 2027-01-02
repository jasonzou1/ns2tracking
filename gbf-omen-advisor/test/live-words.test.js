/** 队友的动静怎么写出来。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeDeed, describeDrop, FEED_KINDS, joinPhrases, listPeople, namesOf, othersFeed } from '../src/core/live/describe.js';
import { namePersonal } from '../src/core/live/personal.js';
import { idleOf, pickRows } from '../src/core/live/standings.js';
import { bossNews, createRaid, IDS, ME, mvp, percent, person, ranking, status } from './live-fixtures.js';

const wordsOf = (deed) => describeDeed(deed).map(({ text, statuses }) => [text, ...(statuses ?? []).map(({ id }) => id)].join(' '));

describe('一条动静', () => {
  it('打了多少、上了什么；接连几次写次数', () => {
    const raid = createRaid();
    raid.push(1, { ...bossNews(percent(76.2)), ...mvp({ 甲: 1000 }) });
    raid.push(2, { ...bossNews(percent(75.1)), ...mvp({ 甲: 1500 }) });
    const { feed } = raid.push(20, { ...bossNews(percent(75), { buff: [status(1001)], debuff: [status(1020), status(7001, { personal_debuff_user_id: IDS.甲 })] }), ...mvp({ 甲: 2500 }) });
    assert.deepEqual(wordsOf(feed[0]), ['上了 1020', '上了只对自己有效的 7001', 'Boss 多了 1001', '贡献 +1,000', 'HP 75.1% → 75%']);
    assert.deepEqual(wordsOf(feed[1]), ['贡献 +500', 'HP 76.2% → 75.1%']);
    assert.deepEqual(wordsOf(feed[2]), ['HP 80% → 76.2%'], '第一次报的贡献不知道是什么时候打的，不算');
    raid.push(21, { ...bossNews(percent(70)), ...mvp({ 甲: 3000 }) });
    const { feed: later } = raid.push(22, { ...bossNews(percent(60)), ...mvp({ 甲: 4000 }) });
    assert.equal(wordsOf(later[0]).find((text) => text.startsWith('贡献')), '贡献 +2,500（3 次）');
    assert.equal(joinPhrases(describeDeed(feed[0])), '上了 编号 1020，上了只对自己有效的 编号 7001，Boss 多了 编号 1001，贡献 +1,000，HP 75.1% → 75%');
  });

  it('进来、聊天、计量、打完', () => {
    const raid = createRaid();
    raid.push(1, { memberJoin: { member: person('丙'), mvpList: [] } });
    raid.push(2, { chatAdd: { userId: IDS.甲, nickname: '甲', commentData: { isStamp: false, content: 'よろしく' } } });
    raid.push(3, { uniqueGaugeUp: { param: { after_gauge: 1200, up_value: 5 }, user_id: IDS.丙 } });
    const { feed } = raid.push(4, { battleFinish: { user_id: IDS.甲 } });
    assert.deepEqual(feed.filter(({ kind }) => kind !== 'hit').map((deed) => wordsOf(deed).join()), ['打完了最后一下', '特殊计量 +5，现在 1,200', '「よろしく」', '进来了，Boss 剩 80%']);
    assert.deepEqual(wordsOf({ kind: 'over', by: [] }), ['打完了']);
  });

  it('变化太小时多写一位小数，不会写成没变', () => {
    assert.deepEqual([[92.04, 91.96], [80, 75], [50.3333, 50.3]].map(describeDrop), ['92.1% → 92%', '80% → 75%', '50.4% → 50.3%']);
    assert.equal(describeDrop([50.29, 50.25]), '50.29% → 50.25%');
  });

  it('只有一行的地方，写了贡献就不写 HP', () => {
    const raid = createRaid();
    raid.push(1, { ...bossNews(percent(77)), ...mvp({ 甲: 1000 }) });
    const { feed } = raid.push(2, { ...bossNews(percent(75)), ...mvp({ 甲: 1500 }) });
    assert.deepEqual(feed.map((deed) => describeDeed(deed, true).map(({ text }) => text)), [['贡献 +500'], ['HP 80% → 77%']]);
  });

  it('人太多时只写前几个；没见过名字的写编号的最后几位', () => {
    const nameOf = namesOf([person('甲'), person('乙')].map(({ user_id, nickname }) => ({ id: user_id, name: nickname })));
    assert.deepEqual(listPeople([IDS.甲, IDS.乙], nameOf), ['甲', '、', '乙']);
    assert.equal(listPeople([IDS.甲, IDS.乙, IDS.丙, IDS.丁], nameOf).join(''), '甲、乙、没见过名字的人（0003）等 4 人');
  });
});

it('动态里不列自己的；可以只看上了状态的，或者进出和聊天', () => {
  const raid = createRaid();
  raid.push(1, mvp({ 甲: 100 }));
  raid.act(3, { hp: 79, points: 50 });
  raid.push(20, { ...bossNews(percent(78), { debuff: [status(1020)] }), ...mvp({ 甲: 300 }) });
  const live = raid.push(40, { memberJoin: { member: person('丙'), mvpList: [] } });
  const all = othersFeed(live);
  assert.ok(live.feed.some(({ by }) => by[0] === ME) && all.every(({ by }) => by[0] !== ME));
  assert.deepEqual(['all', 'status', 'talk'].map((kind) => all.filter(FEED_KINDS[kind].has).length), [2, 1, 1]);
});

describe('贡献榜上先看谁', () => {
  const rowsOf = (count, mine) => Array.from({ length: count }, (_, i) => ({ id: String(i + 1), isMe: i + 1 === mine }));
  const idsOf = (rows) => rows.map(({ id }) => Number(id));

  it('人少全列；人多列前五名、自己和前后各一名', () => {
    assert.deepEqual(idsOf(pickRows(rowsOf(8, 8)).shown), [1, 2, 3, 4, 5, 6, 7, 8]);
    const { shown, rest } = pickRows(rowsOf(30, 12));
    assert.deepEqual(idsOf(shown), [1, 2, 3, 4, 5, 11, 12, 13]);
    assert.equal(rest.length, 22);
    assert.deepEqual(idsOf(pickRows(rowsOf(30, 2)).shown), [1, 2, 3, 4, 5]);
    assert.deepEqual(idsOf(pickRows(rowsOf(30, null)).shown), [1, 2, 3, 4, 5], '名单里没有自己');
  });

  it('很久没涨贡献的说一声；刚打过的、没报过贡献的、已经打完的不说', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 100, 乙: 50 }));
    const live = raid.push(150, mvp({ 甲: 200, 乙: 50 }));
    const idle = (name, seconds, on = live) => idleOf(on, on.members.find(({ id }) => id === IDS[name]), raid.at(seconds));
    assert.deepEqual([idle('甲', 300), idle('乙', 170), idle('乙', 300)], [null, null, 300_000]);
    assert.equal(idle('甲', 330), 180_000);
    assert.equal(idle('乙', 300, { ...live, isOver: true }), null);
    assert.equal(idle('乙', 300, { ...live, members: live.members.map((member) => ({ ...member, points: null })) }), null);
  });
});

it('专属状态写上名字，不认识的名字是空的', () => {
  const names = { 7001: { name: '刻印', count: 3 } };
  const named = namePersonal([{ id: '7001', family: '7001' }, { id: '88_3', family: '88' }], names);
  assert.deepEqual(named.map(({ id }) => id), ['7001', '88_3']);
  assert.equal(named[1].name, '');
});

it('排名的例子和真实的写法一样：全是字符串', () => {
  assert.deepEqual(ranking({ 甲: 5 }), [{ user_id: IDS.甲, point: '5', rank: 1 }]);
});
