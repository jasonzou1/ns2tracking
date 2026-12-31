import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { boxesFor, viewEvents } from '../src/core/pages/events.js';
import { planExpedition, viewExpedition } from '../src/core/pages/expedition.js';
import { editPages, emptyPages } from '../src/core/pages/index.js';
import { browse, contentPage, missingIn, mypage, NOON, raidResult } from './page-fixtures.js';

const mission = (description, progress, max, extra = {}) => ({ level: 1, level_details: { 1: { reward_name: '宝晶石', description } }, progress, max_progress: max, is_all_complete: false, ...extra });
const top = (path, html, option) => ({ endpoint: 'eventTop', path, response: contentPage(html, option) });
const only = (data) => {
  const [event, ...others] = viewEvents(data.events);
  assert.equal(others.length, 0);
  return { ...event, missions: event.missions.map(({ text, count, limit, isDone }) => `${text} ${count}/${limit}${isDone ? ' 完成' : ''}`), numbers: event.numbers.map(({ label, value, quota }) => `${label} ${quota ? `${quota.count}/${quota.limit}` : value}`) };
};

describe('战货箱', () => {
  it('前几箱便宜，后面都一样', () => {
    assert.equal(boxesFor('teamraid', 1599, 0), 0);
    assert.equal(boxesFor('teamraid', 1600 + 2400, 0), 2);
    // 前 80 箱一共 1600 + 7200 + 112000 + 200000。
    assert.equal(boxesFor('teamraid', 320_800 + 15_000 * 2 + 1, 0), 82);
    assert.equal(boxesFor('teamraid', 15_000, 85), 86);
    assert.equal(boxesFor('treasureraid', 2104 * 3, 30), 33);
  });
});

describe('活动', () => {
  it('古战场：战货、贡献、任务，打完一场会更新', () => {
    const html = `<div class="prt-progress-info"><em>4,000</em><em>10/100</em><em>?</em><em>1,000,000</em></div>`;
    const visit = top('/teamraid080/top/content/index', html, { mission_beginner_list: [mission('勝利 3 次', '1', '3'), mission('別の任務', 5, 5, { is_all_complete: true })] });
    const battle = raidResult({
      popup_data: { teamraid_mission_beginner: { progress: [{ description: '勝利 3 次', numerator: 2, denominator: 3 }], achieve_mission: [] } },
      character_message: { lottery_reward_info: [{ item_image: 'article/m/30711', number: '4' }] },
      event: { event_type: 3, data: [{ item_image: 'service', get_num: '500000', get_bonus_num: 500000 }] },
    });
    // 战货 4000，加上 200 万贡献换的 120。
    const data = browse([visit, battle]);
    const event = only(data);
    assert.deepEqual(event.missions, ['勝利 3 次 2/3', '別の任務 5/5 完成']);
    assert.deepEqual(event.numbers, ['战货够抽到 第 2 箱', '果报的古箱 14/100', '贡献 2000000']);
    const aimed = { ...data, ...editPages(data, { store: 'events', action: 'setHonorGoal', payload: '3,000,000' }, NOON) };
    assert.equal(only(aimed).numbers.at(-1), '离目标还差 1000000');
    // 打开战货页之后按已经抽到的箱数算；再看活动首页，目标还在。
    const box = { endpoint: 'eventBox', path: '/teamraid080/gacha/content/index', response: contentPage('<div class="prt-gacha-infomation" data-box-num="第60箱"><p class="txt-current-point">20000</p></div>') };
    const later = only(browse([box, visit], { from: aimed }));
    assert.deepEqual([later.numbers[0], later.honorGoal], ['战货够抽到 第 60 箱', 3_000_000]);
  });

  it('月末战货和公会战', () => {
    const treasure = browse([
      top('/treasureraid171/top/content/newindex', '<div class="prt-gacha-infomation" data-box-num="3"><i class="txt-gacha-point">4300</i></div>', { event_mission_list: [mission('打倒 5 次', 4, 5)] }),
      raidResult({ popup_data: { treasureraid_mission: { progress: [], achieve_mission: [{ description: '打倒 5 次' }] } } }),
    ]);
    assert.deepEqual([only(treasure).numbers, only(treasure).missions], [['战货够抽到 第 5 箱'], ['打倒 5 次 5/5 完成']]);
    const force = browse([
      top('/teamforce/top/content/index/1', '<b class="prt-strong-quest-remain">2</b>', { mission_list: { 7: mission('撃破', 1, 9) } }),
      raidResult({ popup_data: { teamforce_mission: { progress: { description: '撃破', numerator: 2, denominator: 9 } } } }),
    ]);
    assert.deepEqual([only(force).numbers, only(force).missions], [['战货够抽到 第 0 箱', '强敌今天还能打 2'], ['撃破 2/9']]);
  });

  const popup = `<script type="text/template" id="tpl-pop-check-daily-mission">
    <div class="prt-mission-info"><p class="prt-mission-description">任務甲</p><p class="prt-mission-progress">1/3回</p></div>
    <div class="prt-mission-info"><p class="prt-mission-description">任務乙</p><p class="prt-mission-complete"></p></div></script>`;

  it('四象降临：每日任务在弹窗里，讨伐章随结算增加', () => {
    const seals = '<div class="prt-boss-tab"><a class="btn-boss-tab">×1</a><a class="btn-boss-tab">×2</a><a class="btn-boss-tab">3</a><a class="btn-boss-tab">4</a><a class="btn-boss-tab">5</a></div>';
    const data = browse([
      top('/advent/top/content/newindex', `<div class="prt-point">1,200/5,000</div>${seals}${popup}`, {}),
      raidResult({ advent_info: { final_point: 30 }, popup_data: { daily_mission: { comment: '任務甲', num: 2, max_num: 3 } }, items: { 4: { 5: { type: 'item/event/defeat/gold', name: '章', count: '2' } } } }),
    ]);
    assert.deepEqual(only(data).missions, ['任務甲 2/3', '任務乙 3/3 完成']);
    assert.deepEqual(only(data).numbers, ['点数 1230', '朱雀讨伐章 1', '玄武讨伐章 2', '白虎讨伐章 5', '青龙讨伐章 4', '瑞神讨伐章 5']);
    // 不是四象的副本不影响。
    assert.deepEqual(only(browse([raidResult({ advent_info: [] })], { from: data })).numbers[0], '点数 1230');
  });

  it('剧情活动：每日任务和交换道具', () => {
    const option = { status: { article_item: [{ item_kind: 10, id: 1, possessed: '7', name: 'メダル' }] } };
    const data = browse([top('/biography031/top/content/newindex', popup, option), raidResult({})]);
    assert.deepEqual([only(data).missions, only(data).numbers], [['任務甲 1/3', '任務乙 5/5 完成'], ['メダル 9']]);
  });

  it('转世外传：每日任务做完后首页不再写，留着上次的', () => {
    const progress = { missions_cleared: { 1: { current: 3, max: 9 }, 2: { current: 0, max: 5 }, 3: {}, 4: {} }, sephira_token_balance: '88' };
    const daily = [{ reward_name: 'x', description: '日課', progress: { current: 0, max: 2 } }];
    const path = '/interlude/top/content/index';
    const data = browse([
      top(path, '', { daily_popup: daily, current_progress: progress }),
      raidResult({ interlude_info: { token: 12 }, replicard: { event_mission_result: { mission_list: [{ description: '日課', progress: { current: 1, max: 2 } }] } } }),
      top(path, '', { daily_popup: [], current_progress: progress }),
      { endpoint: 'eventMissions', response: { list: [{ description: '日課', progress: { current: 2, max: 2 } }, { description: '新', progress: { current: 0, max: 1 } }, { description: 'ランク', mission_rank: 1, progress: { current: 0, max: 1 } }] } },
    ]);
    assert.deepEqual(only(data).missions, ['新 0/1', 'C 级任务 3/9', 'B 级任务 0/5', 'A 级任务 0/0', 'S 级任务 0/0', '日課 2/2 完成']);
    assert.deepEqual(only(data).numbers, ['代币 88']);
  });

  it('炼金、神灭战、十天众战记', () => {
    const alchemy = browse([top('/frontier/alchemy/content/index', '', { event_mission_list: [mission('錬成', 0, 1)], event_item: { item_num: '5' } }), raidResult({ alchemist: { lottery_reward_info: [{ possession_num: 9 }] } })]);
    assert.deepEqual(only(alchemy).numbers, ['代币 9']);
    const slayer = browse([{ endpoint: 'eventTop', path: '/rest/godslayer/top/quest_list', response: { boss_quest_mission: [{ quest_name: '神', item_message: '礼', is_clear: [true, false, true] }], memorial_info: { memorial_level: 4 } } }]);
    assert.deepEqual([only(slayer).missions, only(slayer).numbers], [['神 2/3'], ['纪念等级 4']]);
    const leveled = (level) => ({ level, level_details: [{ level: 1, description: '一', reward_name: 'a' }, { level: 2, description: '二', reward_name: 'b' }], progress: 0, max_progress: 4 });
    const terra = browse([
      top('/terra/content/index', '', { daily_mission_list: [leveled(2)], mission_list: [leveled(1)], map_info: { current_walk_point: 100, current_loop_num: 3, remain_square_num_to_goal: 300 } }),
      raidResult({ popup_data: { terra: { mission: { progress: [{ description: '二', numerator: 1, denominator: 4 }] }, walk_point: { walk_point_after: 1600 } } } }),
    ]);
    assert.deepEqual([only(terra).missions, only(terra).numbers], [['二 1/4', '一 0/4'], ['步数够走到 第 5 圈']]);
  });

  it('首页没有横幅的活动不再列出来', () => {
    const visit = top('/advent/top/content/newindex', popup, {});
    const banner = (href) => ({ endpoint: 'mypage', response: mypage(`<a class="btn-global-banner" data-href="${href}"></a>`) });
    assert.equal(viewEvents(browse([visit, banner('event/advent/top')]).events).length, 1);
    assert.equal(viewEvents(browse([visit, banner('event/teamraid080/top')]).events).length, 0);
    assert.equal(viewEvents(browse([visit, { endpoint: 'mypage', response: mypage() }]).events).length, 1, '一条横幅都没读到，说明不了什么');
  });

  it('活动结束后没有内容的页面不算；格式变了会说明', () => {
    assert.deepEqual(browse([{ endpoint: 'eventTop', path: '/advent/top/content/newindex', response: { redirect: 'x' } }]).events, {});
    assert.deepEqual(missingIn(browse([top('/teamraid080/top/content/index', '', {})])).eventTop, ['古战场的战货和贡献', '古战场的任务']);
  });
});

describe('探险队', () => {
  const captain = { captain_id: 1, adventure_level: '20', current_stamina: 30, max_stamina: 50, power: 10, endurance: 10, observation: 10, charm: 10, luck: 10 };
  const progress = (extra) => ({ endpoint: 'expedition', response: { option: { progress_sampo_info: { area_name: '森', route_id: 2, remain_time: 3600, is_finished: false, captain_info: captain, ...extra } } } });

  it('回来的时间和体力', () => {
    const data = browse([progress(), raidResult({}), raidResult({ raidId: 2, event: { event_type: 3 } }), raidResult({ raidId: 3, quest_type: 28 })]);
    assert.deepEqual(viewExpedition(data.expedition, NOON), { run: { at: NOON, name: '森 路线 2', endsAt: NOON + 3_540_000, isFinished: false }, level: 20, stamina: { count: 30, limit: 50, isFull: false } });
    const later = viewExpedition(data.expedition, NOON + 3_600_000);
    assert.deepEqual([later.run.isFinished, later.stamina.count], [true, 36]);
    assert.equal(viewExpedition(data.expedition, NOON + 86_400_000).stamina.isFull, true);
    const idle = browse([{ endpoint: 'expedition', response: { option: { progress_sampo_info: {} } } }], { from: data });
    assert.equal(idle.expedition.run, null);
    assert.equal(viewExpedition(emptyPages().expedition, NOON), null);
  });

  const member = (id, skill) => ({ crew_id: id, is_join: true, friendship_level: 5, skill: [skill] });
  const crew = { endpoint: 'expeditionCrew', response: [member(1, { power: 5 }), member(2, { luck: 5 }), member(3, { charm: 1 }), { crew_id: 4, is_join: false, skill: [] }] };
  const area = (team = {}) => ({ endpoint: 'expeditionArea', path: '/vyrnsampo/content/area/3', response: { option: { team_info: { captain_info: captain, crew_info_list: { 1: {}, 2: {} }, cosmetic_info_list: { 1: {} }, ...team }, area_info: { area_id: 3, recommend_power: 18, recommend_endurance: 10, recommend_observation: 10, recommend_charm: 10, recommend_luck: 15 } } } });
  const gear = { endpoint: 'expeditionGear', request: { area_id: 3 }, response: { list: [{ cosmetic_id: 11, slot: 1, after_parameter: { ...captain, power: 13 } }, { cosmetic_id: 12, slot: 1, after_parameter: { ...captain, luck: 11 } }, { cosmetic_id: 21, slot: 2, after_parameter: { ...captain, charm: 12 } }] } };

  it('满足要求最多的搭配排最前', () => {
    const plan = planExpedition(browse([crew, area(), gear]).expedition);
    assert.deepEqual(plan.missing, []);
    assert.deepEqual([plan.teams[0].crew, plan.teams[0].gear, plan.teams[0].met, plan.teams[0].short], [['队员 1', '队员 2'], ['装备 11', '装备 21'], 5, 0]);
    assert.equal(plan.teams.length, 5);
  });

  it('已经带着人和装备时，装备的数值算不准，所以不记', () => {
    const plan = planExpedition(browse([crew, area({ crew_info_list: { 1: { crew_id: 1 } } }), gear]).expedition);
    assert.match(plan.missing[0], /装备/);
    assert.deepEqual(plan.teams[0].gear, []);
    assert.equal(planExpedition(emptyPages().expedition), null);
  });
});
