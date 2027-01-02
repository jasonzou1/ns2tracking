import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { settle } from '../src/core/live/live.js';
import { readPush } from '../src/core/live/push.js';
import { elementsOf, paceOf, stagesOf, standingsOf } from '../src/core/live/standings.js';
import { bossNews, createRaid, IDS, mvp, namesIn, percent, person, ranking, status } from './live-fixtures.js';

/** 动态写成一行一条，最近的在前：`甲 80→79 +1000`。 */
const feedOf = (live) =>
  settle(live).feed.map(({ kind, by, hp, points, times, debuffs = [], buffs = [], lost = [], locals = [] }) =>
    [kind === 'hit' ? '' : `[${kind}]`, namesIn(by).join('、') || '？', hp && `${hp[0]}→${hp[1]}`, points > 0 && `+${points}`, times > 1 && `×${times}`, ...debuffs.map(({ id }) => `弱${id}`), ...buffs.map(({ id }) => `强${id}`), ...lost.map(({ id }) => `没${id}`), ...locals.map(({ id }) => `专${id}`)].filter(Boolean).join(' '),
  );
const pointsIn = (live) => Object.fromEntries(live.members.map(({ id, points }) => [namesIn([id])[0], points]));

describe('读推送', () => {
  it('一条消息里有几样就读几样，数字写成文字也行', () => {
    const push = readPush({ ...bossNews('7900000', { debuff: [status(1001)] }), ...mvp({ 甲: 1200 }) });
    assert.deepEqual(push.bosses.map(({ pos, hp, hpMax }) => [pos, hp, hpMax]), [[0, 7_900_000, null]]);
    assert.deepEqual(push.ranking, [{ id: IDS.甲, points: 1200 }]);
    assert.deepEqual([push.joined, push.gauge, push.finished, push.chat], [null, null, null, null]);
  });

  it('好几个敌人分开读；没写状态的不当成没有状态', () => {
    const { bosses } = readPush({ bossUpdate: { param: { boss1_hp: 5, boss3_hp: 7, boss3_hpmax: 9, boss3_condition: { buff: [] }, other: 1 } } });
    assert.deepEqual(bosses, [{ pos: 0, hp: 5, hpMax: null, condition: null }, { pos: 2, hp: 7, hpMax: 9, condition: { buff: [] } }]);
  });

  it('进来的人、计量、打完了、聊天', () => {
    const { joined, ranking: list } = readPush({ memberJoin: { member: person('丙'), mvpList: ranking({ 甲: 5 }) } });
    assert.deepEqual([joined.id, joined.name, joined.rank, joined.element, list], [IDS.丙, '丙', 300, '暗', [{ id: IDS.甲, points: 5 }]]);
    assert.deepEqual(readPush({ uniqueGaugeUp: { param: { before_gauge: 1, after_gauge: 4, up_value: 3 }, user_id: IDS.甲 } }).gauge, { by: IDS.甲, value: 4, added: 3 });
    assert.deepEqual(readPush({ battleFinish: { user_id: IDS.乙 } }).finished, { by: IDS.乙 });
    assert.deepEqual(readPush({ chatAdd: { userId: IDS.甲, nickname: '甲', commentData: { isStamp: false, content: '来了' } } }).chat, { by: IDS.甲, name: '甲', text: '来了', isStamp: false });
    assert.equal(readPush({ raidPost: { user_id: IDS.甲, user_name: '甲', user_comment: { is_stamp: true, text: '' } } }).chat.isStamp, true);
  });

  it('没有认得的、格式不对的，当作没收到', () => {
    for (const body of [null, 'text', 1, [], {}, { other: 1 }, { bossUpdate: null }, { bossUpdate: { param: { x: 1 } } }, { mvpUpdate: { mvpList: [{ user_id: null, point: '1' }, null, { user_id: 1, point: 'x' }] } }, { memberJoin: {} }, { raidGet: false }]) {
      assert.equal(readPush(body), null, JSON.stringify(body));
    }
  });
});

describe('名单和贡献', () => {
  it('进来时还没有人报过贡献；自己第 1 回合就看到了，从 0 开始', () => {
    assert.deepEqual(pointsIn(createRaid().live), { 我: 0, 甲: null, 乙: null });
    assert.deepEqual(pointsIn(createRaid({ turn: 4 }).live), { 我: null, 甲: null, 乙: null });
  });

  it('第一次看到排名，不知道是什么时候涨的，不算刚打的；之后涨多少算多少', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 1000 }));
    assert.deepEqual(feedOf(raid.live), []);
    raid.push(20, mvp({ 甲: 1500, 乙: 200 }));
    assert.deepEqual(pointsIn(raid.live), { 我: 0, 甲: 1500, 乙: 200 });
    assert.deepEqual(feedOf(raid.live), ['甲、乙 +700'], '名单变长了，乙是刚开始有贡献的');
  });

  it('只报前几名：挤进来的不知道以前有多少，不算刚打的；掉出去的留着最后一次的数', () => {
    const raid = createRaid({ people: ['我', '甲', '乙', '丙'] });
    raid.push(1, mvp({ 甲: 1000, 乙: 900 }));
    assert.equal(raid.live.isTopOnly, false);
    raid.push(20, mvp({ 丙: 1100, 甲: 1000 }));
    assert.equal(raid.live.isTopOnly, true);
    assert.deepEqual(pointsIn(raid.live), { 我: 0, 甲: 1000, 乙: 900, 丙: 1100 });
    assert.deepEqual(feedOf(raid.live), []);
  });

  it('新来的人从 0 开始，记下他进来时 Boss 还剩多少；同一个人不会进来两次', () => {
    const raid = createRaid();
    raid.push(5, { memberJoin: { member: person('丙'), mvpList: [] } });
    raid.push(6, { memberJoin: { member: person('丙'), mvpList: [] } });
    const { joinedAt, joinedHp, points, name } = raid.live.members.at(-1);
    assert.deepEqual([name, points, joinedHp, joinedAt], ['丙', 0, 80, raid.at(5)]);
    assert.deepEqual(feedOf(raid.live), ['[join] 丙 80→80']);
  });

  it('自己的贡献看接口；排名先到、后到都不会算两次', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 我: 0, 甲: 10 }));
    raid.act(10, { hp: 79, points: 300 });
    assert.equal(pointsIn(raid.live).我, 300);
    raid.push(11, mvp({ 我: 300, 甲: 10 }));
    raid.push(30, mvp({ 我: 500, 甲: 10 }));
    raid.act(31, { hp: 78, points: 200 });
    assert.equal(pointsIn(raid.live).我, 500);
    assert.deepEqual(feedOf(raid.live), ['我 79→78 +200', '我 80→79 +300']);
  });

  it('中途才装的插件：排名写的比自己数的多，以排名为准', () => {
    const raid = createRaid({ turn: 6 });
    raid.push(1, mvp({ 我: 9000 }));
    raid.act(10, { hp: 79, points: 300 });
    assert.equal(pointsIn(raid.live).我, 9000);
    raid.push(11, mvp({ 我: 9300 }));
    assert.equal(pointsIn(raid.live).我, 9300);
  });

  it('排名：占多少、差多少，一样多的并列，没报过的没有名次', () => {
    const raid = createRaid({ people: ['我', '甲', '乙', '丙', '丁'] });
    raid.push(1, mvp({ 甲: 600, 我: 200, 乙: 200 }));
    const { rows, total, mine } = standingsOf(raid.live);
    assert.deepEqual(rows.map(({ id, place, share }) => [namesIn([id])[0], place, share]), [['甲', 1, 60], ['我', 2, 20], ['乙', 2, 20], ['丙', null, null], ['丁', null, null]]);
    assert.deepEqual([total, mine.place, mine.toNext, mine.toPrevious], [1000, 2, 400, 0]);
    assert.equal(standingsOf(createRaid({ turn: 3 }).live).mine, null);
  });

  it('每个人主角的属性：名单里有，半路进来的也有；只在排名里见过的不知道', () => {
    const raid = createRaid({ multi_raid_member_info: [person('我', { pc_attribute: '4' }), person('甲', { pc_attribute: 1 }), person('乙', { pc_attribute: '4' })] });
    raid.push(1, { memberJoin: { member: person('丙', { pc_attribute: '5' }), mvpList: [] } });
    raid.push(2, mvp({ 我: 500, 甲: 300, 乙: 100, 丁: 100 }));
    const { rows } = standingsOf(raid.live);
    assert.deepEqual(rows.map(({ id, element }) => [namesIn([id])[0], element]), [['我', '风'], ['甲', '火'], ['乙', '风'], ['丁', ''], ['丙', '光']]);
    assert.deepEqual(elementsOf(rows), [{ element: '火', count: 1, share: 30 }, { element: '风', count: 2, share: 60 }, { element: '光', count: 1, share: 0 }]);
  });
});

describe('是谁打的', () => {
  it('Boss 的变化和一个人的贡献写在同一条里，就是他打的', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, { ...bossNews(percent(75)), ...mvp({ 甲: 5000, 乙: 0 }) });
    assert.deepEqual(feedOf(raid.live), ['甲 80→75 +5000']);
    assert.equal(raid.live.feed[0].isSure, true);
  });

  it('分两条来的，隔得近算同一件事，谁先谁后都行；隔久了就说不出是谁', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, bossNews(percent(79)));
    raid.push(21, mvp({ 甲: 1000, 乙: 0 }));
    raid.push(40, mvp({ 甲: 1000, 乙: 700 }));
    raid.push(41, bossNews(percent(78)));
    raid.push(60, bossNews(percent(77)));
    raid.push(90, mvp({ 甲: 1900, 乙: 700 }));
    assert.deepEqual(feedOf(raid.live), ['甲 +900', '？ 78→77', '乙 79→78 +700', '甲 80→79 +1000']);
    assert.ok(raid.live.feed.every(({ isSure }) => !isSure));
  });

  it('同时涨了好几个人的，都写上', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, { ...bossNews(percent(70)), ...mvp({ 甲: 400, 乙: 600 }) });
    assert.deepEqual(feedOf(raid.live), ['甲、乙 80→70 +1000']);
    assert.equal(raid.live.feed[0].isSure, false);
  });

  it('同一个人接着打的合成一条；上了状态的单独写', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, { ...bossNews(percent(79)), ...mvp({ 甲: 100, 乙: 0 }) });
    raid.push(23, { ...bossNews(percent(78)), ...mvp({ 甲: 200, 乙: 0 }) });
    raid.push(25, { ...bossNews(percent(77), { debuff: [status(1001)] }), ...mvp({ 甲: 300, 乙: 0 }) });
    raid.push(28, { ...bossNews(percent(76), { debuff: [status(1001), status(1032)] }), ...mvp({ 甲: 400, 乙: 0 }) });
    assert.deepEqual(feedOf(raid.live), ['甲 77→76 +100 弱1032', '甲 80→77 +300 ×3 弱1001']);
  });

  it('自己打的：推送比接口先到的算在一起', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 我: 0, 甲: 0 }));
    raid.push(20, bossNews(percent(74)));
    raid.act(20.5, { hp: 74, points: 6000 });
    assert.deepEqual(feedOf(raid.live), ['我 80→74 +6000']);
    // 接口里的 HP 是更早一点的，不是 Boss 回了血。
    raid.push(30, { ...bossNews(percent(60)), ...mvp({ 我: 6000, 甲: 9000 }) });
    raid.act(30.5, { hp: 73, points: 100 });
    assert.deepEqual(feedOf(raid.live).slice(0, 2), ['我 +100', '甲 74→60 +9000']);
  });

  it('没连上推送时，自己行动之间掉的血混着队友打的，不说是谁', () => {
    const raid = createRaid();
    raid.act(60, { hp: 50, points: 10 });
    assert.deepEqual(feedOf(raid.live), ['？ 80→50']);
    const alone = createRaid({ people: ['我'] });
    alone.act(60, { hp: 50, points: 10 });
    assert.deepEqual(feedOf(alone.live), ['我 80→50 +10']);
  });

  it('打完了：最后一下是谁打的，只说一次', () => {
    const raid = createRaid({ hp: 3 });
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, { battleFinish: { user_id: IDS.乙 } });
    raid.push(21, { battleFinish: { user_id: IDS.乙 } });
    assert.deepEqual(feedOf(raid.live), ['[over] 乙', '乙 3→0']);
    assert.deepEqual([raid.live.isOver, raid.fight.state.ended, raid.fight.state.bosses[0].hp], [true, true, 0]);
  });

  it('推送说打完了，自己却还打得动，就是没打完', () => {
    const raid = createRaid({ hp: 40 });
    raid.push(20, { battleFinish: { user_id: IDS.乙 } });
    raid.act(30, { hp: 39, points: 5 });
    assert.equal(raid.fight.state.ended, false);
  });

  it('聊天写上是谁说的，贴图不记', () => {
    const raid = createRaid();
    raid.push(5, { chatAdd: { userId: IDS.甲, nickname: '甲', commentData: { isStamp: false, content: '打得动' } } });
    raid.push(6, { chatAdd: { userId: IDS.甲, nickname: '甲', commentData: { isStamp: true, content: 'stamp1.png' } } });
    assert.deepEqual(raid.live.feed.map(({ kind, name, text }) => [kind, name, text]), [['chat', '甲', '打得动']]);
  });
});

describe('敌人身上的状态', () => {
  const personal = (id, name, extra) => status(id, { personal_debuff_user_id: IDS[name], ...extra });
  /** 编号最后一位是还剩几回合的。 */
  const counted = (family, left) => ({ status: `${family}${left}`, personal_status: family, icon_add_turn_flag: 1 });

  it('推送换掉敌人身上的状态：多了什么、没了什么；过一回合换了编号的不算新的', () => {
    const raid = createRaid({ on: { debuff: [counted('1032_4', 3)], buff: [status(1003)] } });
    raid.push(20, bossNews(percent(80), { debuff: [counted('1032_4', 2), status(6005)] }));
    const [{ debuffs, lost }] = settle(raid.live).feed;
    assert.deepEqual([debuffs.map(({ id }) => id), lost.map(({ id }) => id)], [['6005'], ['1003']]);
    assert.deepEqual(raid.fight.state.bosses[0].statuses, ['1032_42', '6005']);
  });

  it('只对别人算数的不算在敌人身上，记在那个人名下', () => {
    const raid = createRaid({ on: { debuff: [status(1001), personal('5001_1', '甲'), personal(5002, '我')] } });
    assert.deepEqual(raid.fight.state.bosses[0].statuses, ['1001', '5002']);
    const marksOf = (name) => standingsOf(raid.live).rows.find(({ id }) => id === IDS[name]).marks.map(({ id }) => id);
    assert.deepEqual([marksOf('甲'), marksOf('乙'), marksOf('我')], [['5001_1'], [], []]);
    raid.push(20, bossNews(percent(80), { debuff: [status(1001), personal('5001_2', '甲'), personal('5001_1', '乙')] }));
    assert.deepEqual([marksOf('甲'), marksOf('乙')], [['5001_2'], ['5001_1']]);
    raid.act(40, { hp: 79, on: { debuff: [personal('5001_3', '乙')] } });
    assert.deepEqual([marksOf('甲'), marksOf('乙')], [[], ['5001_3']]);
  });

  it('只对自己有效的弱体写着是谁上的，就算没看到他涨贡献，也知道是他打的', () => {
    const raid = createRaid({ on: { debuff: [personal('1020_3', '乙', counted('1020_', 3))] } });
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(20, bossNews(percent(79), { debuff: [personal('', '乙', counted('1020_', 2)), personal(1019, '甲')] }));
    raid.push(21, mvp({ 甲: 800, 乙: 0 }));
    assert.deepEqual(feedOf(raid.live), ['甲 80→79 +800 专1019']);
  });
});

describe('刷新页面', () => {
  it('刷新之前听到的都留着，名单里多出来的补上', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 100 }));
    raid.push(20, { ...bossNews(percent(70)), ...mvp({ 甲: 900 }) });
    raid.reload(60, { hp: 55, people: ['我', '甲', '乙', '丙'] });
    assert.deepEqual(pointsIn(raid.live), { 我: 0, 甲: 900, 乙: null, 丙: null });
    assert.deepEqual(raid.live.track.map(({ hp }) => hp), [80, 70, 55]);
    assert.equal(raid.live.feed.length, 1);
  });

  it('换了一场就重新开始', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 100 }));
    raid.reload(60, { raid_id: 90002, hp: 90 });
    assert.deepEqual([raid.live.raidId, raid.live.track.length, pointsIn(raid.live)], ['90002', 1, { 我: 0, 甲: null, 乙: null }]);
  });
});

describe('每个阶段是谁打的', () => {
  /** 写成一行一段：`80→75 甲100%/乙…`，没打完的前面加 *。 */
  const stages = (raid, seconds, lines = []) => stagesOf(raid.live, lines, raid.at(seconds)).map(({ from, to, isDone, took, people, by }) => `${isDone ? '' : '*'}${from}→${to} ${took / 1000}s ${people.map(({ id, points }) => `${namesIn([id])[0]}${points}`).join('/')}${by.length > 0 ? ` 过线:${namesIn(by).join('、')}` : ''}`);

  it('按预兆的线分开，写上这一段各打了多少、谁打过线的', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 1000, 乙: 1000 }));
    raid.push(30, { ...bossNews(percent(76)), ...mvp({ 甲: 3000, 乙: 1000 }) });
    raid.push(40, { ...bossNews(percent(74)), ...mvp({ 甲: 3000, 乙: 2000 }) });
    raid.push(70, { ...bossNews(percent(60)), ...mvp({ 甲: 9000, 乙: 2000 }) });
    assert.deepEqual(stages(raid, 100), ['*75→50 60s 甲6000', '80→75 40s 甲2000/乙1000 过线:乙']);
    assert.deepEqual(stages(raid, 100, [70, 30]), ['*70→30 30s ', '80→70 70s 甲8000/乙1000 过线:甲']);
  });

  it('一下子跨过好几条线的算在一段里', () => {
    const raid = createRaid();
    raid.push(1, mvp({ 甲: 0 }));
    raid.push(30, { ...bossNews(percent(20)), ...mvp({ 甲: 7000 }) });
    assert.deepEqual(stages(raid, 31), ['*25→0 1s ', '80→25 30s 甲7000 过线:甲']);
  });

  it('打完了就没有「正在打」的一段；进来时已经打完的什么都没有', () => {
    const raid = createRaid({ hp: 60 });
    raid.push(1, mvp({ 甲: 0, 乙: 0 }));
    raid.push(30, { ...bossNews(percent(20)), ...mvp({ 甲: 500, 乙: 0 }) });
    raid.push(50, { battleFinish: { user_id: IDS.乙 }, ...mvp({ 甲: 500, 乙: 300 }) });
    assert.deepEqual(stages(raid, 500), ['25→0 20s 乙300 过线:乙', '60→25 30s 甲500 过线:甲']);
    const late = createRaid({ hp: 0 });
    late.push(5, { battleFinish: { user_id: IDS.乙 } });
    assert.deepEqual(stages(late, 10), []);
  });

  it('只报前几名时，刚挤进名单的不当作全是这一段打的', () => {
    const raid = createRaid({ people: ['我', '甲', '乙', '丙'] });
    raid.push(1, mvp({ 甲: 1000, 乙: 900 }));
    raid.push(30, { ...bossNews(percent(78)), ...mvp({ 甲: 1200, 丙: 1100 }) });
    raid.push(40, { ...bossNews(percent(74)), ...mvp({ 丙: 1900, 甲: 1200 }) });
    assert.deepEqual(stages(raid, 41).at(-1), '80→75 40s 甲200 过线:丙');
  });
});

describe('还要多久', () => {
  const pace = (raid, hp, seconds, known = {}) => paceOf(raid.live, hp, { lines: [], endsAt: null, ...known }, raid.at(seconds));

  it('按最近一分多钟掉的血算', () => {
    const raid = createRaid();
    raid.push(30, bossNews(percent(50)));
    raid.push(90, bossNews(percent(40)));
    const { perMinute, toEnd, toLine, isInTime } = pace(raid, 40, 90, { lines: [50, 25, 10], endsAt: raid.at(300) });
    assert.deepEqual([perMinute, toEnd / 1000, toLine, isInTime], [10, 240, { percent: 25, left: 90_000 }, false]);
    assert.equal(pace(raid, 40, 90, { endsAt: raid.at(331) }).isInTime, true);
    assert.equal(pace(raid, 40, 90).isInTime, null);
  });

  it('刚进来、没掉血、打完了的，说不出来', () => {
    const raid = createRaid();
    assert.equal(pace(raid, 80, 100), null);
    raid.push(5, bossNews(percent(70)));
    assert.equal(pace(raid, 70, 10), null);
    raid.push(30, { battleFinish: { user_id: IDS.甲 } });
    assert.equal(pace(raid, 0, 40), null);
  });
});
