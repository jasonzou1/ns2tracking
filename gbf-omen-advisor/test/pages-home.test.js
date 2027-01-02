import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { viewDaily } from '../src/core/pages/daily.js';
import { viewDrops } from '../src/core/pages/drops.js';
import { elixirsAsText, viewElixirs } from '../src/core/pages/elixirs.js';
import { viewGoals } from '../src/core/pages/goals.js';
import { editPages, emptyPages } from '../src/core/pages/index.js';
import { viewPoints } from '../src/core/pages/points.js';
import { followRaid, viewRaids, viewSkips } from '../src/core/pages/raids.js';
import { viewWallet } from '../src/core/pages/wallet.js';
import { browse, contentPage, DAY, gachaList, missingIn, mypage, NOON, POINT_BOXES, pointsPage, raidResult, raidStart } from './page-fixtures.js';

describe('抽卡资源', () => {
  it('宝晶石加奖券一共几抽', () => {
    const data = browse([{ endpoint: 'gachaList', response: gachaList() }]);
    // 61200 / 300 = 204 抽，加 7 张单抽和 5 张十连。
    assert.deepEqual(viewWallet(data.wallet, NOON), { at: NOON, stones: 61_200, single: 7, ten: 5, draws: 261, sparks: 0, rest: 261, day: null });
    assert.deepEqual(missingIn(data), {});
  });

  it('没读到的不当成 0', () => {
    assert.equal(viewWallet(emptyPages().wallet, NOON), null);
    const data = browse([{ endpoint: 'gachaList', response: {} }]);
    assert.equal(viewWallet(data.wallet, NOON), null);
    assert.deepEqual(missingIn(data), { gachaList: ['宝晶石的数量', '传说抽奖券的数量'] });
    const later = browse([{ endpoint: 'gachaList', response: gachaList() }, { endpoint: 'gachaList', response: { stone_num: 1 } }]);
    assert.equal(viewWallet(later.wallet, NOON).ten, 5, '这次没读到的，留着上次的');
  });

  it('数攒了几天', () => {
    const data = browse([{ endpoint: 'gachaList', response: gachaList() }]);
    const { wallet } = editPages(data, { store: 'wallet', action: 'restart' }, NOON);
    assert.equal(viewWallet(wallet, NOON).day, 1);
    assert.equal(viewWallet(wallet, NOON + 3 * DAY).day, 4);
    assert.equal(viewWallet(editPages({ wallet }, { store: 'wallet', action: 'stopCounting' }, NOON).wallet, NOON).day, null);
  });
});

describe('点数', () => {
  const partsOf = (view, label) => view.rows.find((row) => row.label === label).parts.map((part) => `${part.label} ${part.count}/${part.limit}${part.isFull ? ' 满' : ''}`);

  it('首页的数据和 HTML 里的都读', () => {
    const data = browse([{ endpoint: 'mypage', response: mypage() }]);
    const view = viewPoints(data.points);
    assert.deepEqual(partsOf(view, '武勋'), ['今天 100/800', '本周 1500/3200', 'R 奖励 30/50', 'SR 奖励 100/100 满', '持有 9000/10000']);
    assert.deepEqual(partsOf(view, '荣誉'), ['本周 400/3200', '骑空团奖励 0/200', '持有 2000/10000']);
    assert.deepEqual(partsOf(view, 'FP'), ['本周 20/100', '持有 150/999']);
    assert.deepEqual(partsOf(view, '转世'), ['门票 12/12 满', '本周点数 1000/3000', '点数 3400/10000']);
    assert.deepEqual(partsOf(view, '神器掉落 UP'), ['今天 5/10']);
    assert.deepEqual(missingIn(data), {});
  });

  it('结算页更新 FP 和神器掉落', () => {
    const battle = raidResult({ follow_point_info: { weekly_get_number: 25, weekly_limit_number: 100, amount: 155, limit_number: 999 } });
    battle.response.option.result_data.rewards.artifact_drop_count_info = { current_count: 6, max_count: 10 };
    const view = viewPoints(browse([{ endpoint: 'mypage', response: mypage() }, battle]).points);
    assert.deepEqual(partsOf(view, 'FP'), ['本周 25/100', '持有 155/999']);
    assert.deepEqual(partsOf(view, '神器掉落 UP'), ['今天 6/10']);
  });

  it('格式变了就说明少了什么，其余的照常显示', () => {
    const data = browse([{ endpoint: 'mypage', response: contentPage('<div class="prt-follow-point-box">150/999</div>') }]);
    assert.deepEqual(viewPoints(data.points).rows.map(({ label }) => label), ['FP']);
    assert.ok(missingIn(data).mypage.includes('武勋和荣誉'));
    assert.ok(data.pageReports.mypage.shape.data.includes('div.prt-follow-point-box'));
    assert.equal(viewPoints(emptyPages().points), null);
  });

  const inBoard = (boxes) => pointsPage(`<div id="status-accordion-wrapper"></div><script type="text/template" id="tpl-status-board-accordion">${boxes}</script>`);

  it('首页把它们放在展开用的模板里', () => {
    const data = browse([{ endpoint: 'mypage', response: inBoard(POINT_BOXES) }]);
    assert.deepEqual(partsOf(viewPoints(data.points), '转世'), ['门票 12/12 满', '本周点数 1000/3000', '点数 3400/10000']);
    assert.deepEqual(missingIn(data), {});
  });

  it('模板里只有变量名时不当成数字，诊断里写上是哪些变量', () => {
    const data = browse([{ endpoint: 'mypage', response: inBoard('<div class="prt-follow-point-box"><%= data[1] %>/<%= data[999999].limit %></div>') }]);
    assert.deepEqual(partsOf(viewPoints(data.points), 'FP'), ['本周 20/100']);
    const { missing, shape } = data.pageReports.mypage;
    assert.deepEqual(missing, ['转世 门票', '转世 点数', 'FP 持有', '神器掉落 UP 今天']);
    assert.deepEqual(shape.templates, { '#tpl-status-board-accordion': ['div.prt-follow-point-box', '<%data[1]%>', '<%data[#].limit%>'] });
  });

  it('自己的资料页也写着；首页没写的留着上次的，注明要去哪里更新', () => {
    const plain = { endpoint: 'mypage', response: pointsPage('') };
    const first = browse([plain]);
    assert.deepEqual(viewPoints(first.points).unread, ['神器掉落 UP']);
    const profile = { endpoint: 'profile', path: '/profile/content/index/12345', response: pointsPage(POINT_BOXES) };
    const data = browse([profile, plain]);
    const view = viewPoints(data.points);
    assert.deepEqual([partsOf(view, 'FP'), view.unread, view.older], [['本周 20/100', '持有 150/999'], [], ['FP', '转世', '神器掉落 UP']]);
    assert.deepEqual(missingIn(data), { profile: ['友招'] });
  });
});

describe('素材目标', () => {
  it('结算后更新数量，到了目标会标出来', () => {
    const data = browse([{ endpoint: 'mypage', response: mypage() }, raidResult()]);
    const crystal = { kind: 'item', names: ['article/1'] };
    assert.deepEqual(viewGoals(data.goals).items, [{ key: '10_1', image: '1', name: '青い水晶', count: 42, goal: 100, picture: crystal, isReached: false }], '结算页没带图的编号，用首页见过的');
    const done = browse([{ endpoint: 'displayItems', response: { display_list: { '10_1': { number: 100, registration_number: '100' }, '10_2': { number: 1, registration_number: 0 } } } }], { from: data });
    assert.deepEqual(done.goals.items.map(({ name }) => name), ['青い水晶', '道具 10_2'], '没写名字的用以前见过的');
    assert.deepEqual(viewGoals(done.goals).items.map(({ isReached }) => isReached), [true, false]);
  });
});

describe('每日统计', () => {
  const cost = { endpoint: 'questCost', request: { quest_id: 305191 }, response: { action_point: '80' } };
  const enter = (raidId) => ({ endpoint: 'questStart', request: { quest_id: '305191', deck_id: 1 }, response: { raid_id: raidId } });
  const view = (data, now = NOON) => viewDaily(data.daily, data.quests.names, now);

  it('自己开的算体力，参加别人的算 BP，刷新页面不重复算', () => {
    const data = browse([
      cost, enter(1), raidStart({ raidId: 1 }), raidStart({ raidId: 1 }), raidResult({ raidId: 1 }),
      cost, enter(2), raidStart({ raidId: 2 }),
      { endpoint: 'raidJoin', request: { select_bp: 3, raid_id: '3' } }, raidStart({ raidId: '3', questId: '9', monster: 'Lv150 別の竜' }), raidResult({ raidId: 3 }),
    ]);
    const { ap, bp, halves, runs, quests, drops } = view(data);
    assert.deepEqual({ ap, bp, halves, runs }, { ap: 160, bp: 3, halves: 3, runs: 3 });
    assert.deepEqual(quests.map(({ name, count }) => [name, count]), [['Lv200 試練の竜', 2], ['Lv150 別の竜', 1]]);
    assert.deepEqual(drops, [{ key: '10_1', name: '青い水晶', count: 4, picture: { kind: 'item', names: ['article/1'] } }]);
    assert.deepEqual(quests[0].picture, { kind: 'quest', names: ['305191'] });
  });

  it('沙盒的体力另外算；扫荡也算一次', () => {
    const data = browse([
      { endpoint: 'replicardCost', request: { quest_id: '7' }, response: { consume_aap: 10 } },
      { endpoint: 'questStart', request: { quest_id: '7' }, response: { raid_id: 5 } },
      cost,
      { endpoint: 'questSkip', request: { quest_id: 305191 }, response: {} },
    ]);
    const { ap, aap, quests } = view(data);
    assert.deepEqual({ ap, aap }, { ap: 80, aap: 10 });
    assert.deepEqual(quests.map(({ id, count }) => [id, count]), [['305191', 1]]);
  });

  it('早上 5 点换一天，钉住的副本留着', () => {
    const data = browse([cost, enter(1), raidStart({ raidId: 1 })]);
    const pinned = { ...data, ...editPages(data, { store: 'daily', action: 'pin', payload: '305191' }, NOON) };
    assert.equal(view(data, NOON + DAY), null);
    assert.deepEqual(view(pinned, NOON + DAY).quests.map(({ name, count }) => [name, count]), [['Lv200 試練の竜', 0]]);
    const next = browse([cost], { from: pinned, at: NOON + DAY });
    assert.deepEqual([next.daily.day, next.daily.ap], ['2026-01-03', 0]);
  });
});

describe('副本', () => {
  const raid = (id, remaining, extra = {}) => ({ 'data-raid-type': 0, raid: { multi_raid_id: id }, boss_hp_width: 45, member_count: '12', assist_user_limit: 18, remaining_time: remaining, chapter_name: '試練の竜', ...extra });

  it('正在打的：快结束的在前，过了时间的不列', () => {
    const data = browse([{ endpoint: 'joinedRaids', response: { assist_raids_data: [raid(1, '01:00:00'), raid(2, '00:10:00', { boss_image: '2040003000' }), raid(3, '00:10:00', { 'data-raid-type': 1 })] } }]);
    const { raids } = viewRaids(data.raids, NOON);
    assert.deepEqual(raids.map(({ id, hpPercent, members }) => [id, hpPercent, members]), [['2', 45, 12], ['1', 45, 12]]);
    assert.deepEqual(raids.map(({ picture }) => picture), [{ kind: 'summon', names: ['2040003000'] }, null], '列表里的敌人用的是召唤石那样的图');
    assert.deepEqual(viewRaids(data.raids, NOON + 1_200_000).raids.map(({ id }) => id), ['1']);
    assert.equal(viewRaids(emptyPages().raids, NOON), null);
  });

  it('自己进去过的不用看列表也有；没写时限的过一天就不列了；一个人打的不算', () => {
    const fight = (extra = {}, state = {}) => ({ state: { raidId: '9', questId: '305191', ended: false, bosses: [{ hp: 300, hpMax: 1000 }], ...state }, room: { name: '試練の竜', count: 5, limit: 30, endsAt: null, ...extra } });
    const known = followRaid(emptyPages().raids, fight(), NOON);
    const [raidShown] = viewRaids(known, NOON).raids;
    assert.deepEqual([raidShown.hpPercent, raidShown.members, raidShown.limit, raidShown.picture], [30, 5, 30, { kind: 'quest', names: ['305191'] }]);
    assert.equal(viewRaids(known, NOON + 2 * DAY), null);
    assert.equal(followRaid(known, fight(), NOON + 1000), known);
    assert.equal(followRaid(known, fight(), NOON + 61_000).list[0].seenAt, NOON + 61_000);
    assert.deepEqual(followRaid(known, fight({}, { ended: true }), NOON).list, []);
    assert.deepEqual(followRaid(emptyPages().raids, fight({ limit: 1 }), NOON).list, []);
  });

  it('看过列表之后进去打，列表里的图和时限还在', () => {
    const data = browse([{ endpoint: 'joinedRaids', response: { assist_raids_data: [raid(1, '01:00:00', { boss_image: '2040003000' })] } }]);
    const fight = { state: { raidId: '1', questId: '305191', ended: false, bosses: [{ hp: 200, hpMax: 1000 }] }, room: { name: '', count: 13, limit: 18, endsAt: null } };
    const [shown] = viewRaids(followRaid(data.raids, fight, NOON + 1000), NOON + 1000).raids;
    assert.deepEqual([shown.name, shown.hpPercent, shown.endsAt, shown.picture], ['試練の竜', 20, NOON + 3_600_000, { kind: 'summon', names: ['2040003000'] }]);
  });

  it('打完的去掉；另一种地址的格式也认得', () => {
    const response = { option: { quest: { assist_list: { assist_raids_data: [raid(1, '01:00:00'), raid(2, '01:00:00'), raid(3, '01:00:00')] } } } };
    const data = browse([{ endpoint: 'joinedRaids', response }, raidResult({ raidId: 2 }), { endpoint: 'unclaimedRaids', response: { list: [{ raid_id: 3, chapter_name: '試練の竜', finish_time: '1/2 11:50' }] } }]);
    const view = viewRaids(data.raids, NOON);
    assert.deepEqual([view.raids.map(({ id }) => id), view.unclaimed], [['1'], 1]);
  });

  it('扫荡还剩几次', () => {
    const quest = (id, left) => ({ quest_id: id, chapter_id: 1, thumbnail_image: 'x', use_item_id: [1], limited_count: left });
    const data = browse([raidStart(), { endpoint: 'skipList', response: { list: { a: [quest(305191, 2), quest(2, 0)], b: quest(3, 1) } } }, { endpoint: 'questSkip', request: { quest_id: 3 } }]);
    const { total, left } = viewSkips(data.skips);
    assert.deepEqual([total, left.map(({ id, name, left: times }) => [id, name, times])], [3, [['305191', 'Lv200 試練の竜', 2]]]);
    assert.deepEqual(left[0].picture, { kind: 'quest', names: ['305191'] }, '缩略图认不出编号时，用副本的');
  });
});

describe('回复道具', () => {
  const items = (full, half) => ({ endpoint: 'recoveryItems', response: [[{ item_id: '1', number: full }, { item_id: 2, number: half }, { item_id: '5', number: '1,000' }], []] });

  it('一天一笔，看每天用掉多少', () => {
    const data = browse([{ ...items(100, 50), now: NOON }, { ...items(98, 45), now: NOON + 1000 }, { ...items(90, 60), now: NOON + DAY }]);
    const { latest, rows } = viewElixirs(data.elixirs);
    assert.deepEqual(latest.amounts, [{ key: 'full', count: 90, change: -8 }, { key: 'half', count: 60, change: 15 }, { key: 'balm', count: 0, change: 0 }, { key: 'berry', count: 1000, change: 0 }]);
    assert.deepEqual(rows.map(({ day }) => day), ['2026-01-03', '2026-01-02']);
    assert.equal(rows[1].amounts[0].change, null);
    assert.equal(elixirsAsText(data.elixirs), '日期\t大红\t小红\t粉盒\t豆子\n2026-01-02\t98\t45\t0\t1000\n2026-01-03\t90\t60\t0\t1000');
    assert.equal(editPages(data, { store: 'elixirs', action: 'remove', payload: '2026-01-02' }, NOON).elixirs.length, 1);
  });

  it('读不到就不记', () => {
    const data = browse([{ endpoint: 'recoveryItems', response: { error: 1 } }]);
    assert.equal(viewElixirs(data.elixirs), null);
    assert.deepEqual(missingIn(data).recoveryItems, ['回复道具的数量']);
  });
});

describe('掉落统计', () => {
  const chest = { 4: { '10_1': { name: '青い水晶', count: 1 }, '1_5': { name: '光の剣', count: 1 } }, 11: { '10_1': { name: '青い水晶', count: 3 } } };

  it('按副本和箱子统计，同一场只算一次', () => {
    const data = browse([raidStart({ raidId: 1 }), raidResult({ raidId: 1, items: chest }), raidResult({ raidId: 1, items: chest }), raidStart({ raidId: 2 }), raidResult({ raidId: 2 })]);
    const [quest] = viewDrops(data.drops);
    assert.deepEqual([quest.name, quest.runs], ['Lv200 試練の竜', 2]);
    assert.deepEqual(quest.items.map(({ box, name, times, count, rate }) => [box, name, times, count, rate]), [
      ['11', '青い水晶', 1, 3, 0.5],
      ['1', '青い水晶', 1, 2, 0.5],
      ['4', '青い水晶', 1, 1, 0.5],
      ['4', '光の剣', 1, 1, 0.5],
    ]);
  });

  it('不知道是哪个副本的不算', () => {
    assert.deepEqual(viewDrops(browse([raidResult({ raidId: 7 })]).drops), []);
  });

  it('打开历史记录可以补上没看结算页的', () => {
    const html = `<div class="txt-enemy-name">Lv200 試練の竜</div><img class="img-defeat" src="x"><div class="txt-defeat-value">1/2 11:50</div>
      <div class="prt-item-list">
        <div class="lis-treasure btn-treasure-item" data-key="10_1" data-item-id="1" data-box="4"><img class="img-treasure-item" alt="青い水晶"><div class="prt-article-count">x3</div></div>
        <div class="lis-treasure btn-treasure-item" data-key="1_5" data-box="1"><img class="img-treasure-item" alt="光の剣"></div>
        <div class="lis-treasure btn-artifact"><img class="img-artifact" alt="神器"></div>
      </div>`;
    const detail = { endpoint: 'resultDetail', path: '/resultmulti/content/detail/8', response: contentPage(html) };
    const data = browse([raidStart({ raidId: 1 }), raidResult({ raidId: 1 }), detail, detail]);
    const [quest, ...others] = viewDrops(data.drops);
    assert.deepEqual([quest.runs, others.length], [2, 0], '名字一样的算同一个副本');
    assert.deepEqual(quest.items.map(({ name, count }) => [name, count]).sort(), [['光の剣', 1], ['神器', 1], ['青い水晶', 2], ['青い水晶', 3]]);
    assert.deepEqual(missingIn(browse([{ ...detail, response: contentPage('<p></p>') }])).resultDetail, ['历史记录里的掉落']);
  });
});
