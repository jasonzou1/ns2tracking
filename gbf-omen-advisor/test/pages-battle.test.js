import assert from 'node:assert/strict';
import test from 'node:test';
import { addNotices, countUnseen, notices as noticeStore } from '../src/core/pages/notices.js';
import { pins, sortStatuses } from '../src/core/pages/pins.js';
import { players, readPlayers } from '../src/core/pages/players.js';
import { cast, createRecorder, nothing, swing } from './battle-fixtures.js';
import { browse, contentPage, missingIn, NOON, raidResult, raidStart } from './page-fixtures.js';

/* ---------- 房间 ---------- */

const member = (id, name, extra = {}) => ({ user_id: id, nickname: name, level: '300', job_id: 1, pc_attribute: '2', is_dead: false, is_host: false, group_num: null, ...extra });

test('进房间时记下时间、人数、救援码和名单', () => {
  const { response, ...event } = raidStart();
  const { room } = browse([
    { ...event, response: { ...response, timer: '1800', limit_number: '18', turn_waiting: NOON + 4000, twitter: { battle_id: 'ABCD1234' }, multi_raid_member_info: [member(1, '甲', { is_host: true }), member(2, '乙', { is_dead: true, pc_attribute: '6', level: '' })] } },
  ]);
  assert.deepEqual([room.code, room.count, room.limit, room.endsAt - NOON, room.readyAt - NOON], ['ABCD1234', 2, 18, 1_800_000, 4000]);
  assert.deepEqual(room.players, [
    { id: '1', name: '甲', rank: 300, element: '水', job: '1', isDead: false, isHost: true, group: null },
    { id: '2', name: '乙', rank: null, element: '暗', job: '1', isDead: true, isHost: false, group: null },
  ]);
  assert.equal(room.gauge, null);
});

test('每次行动后更新人数和剩余时间；副本自己的计量和时限也更新', () => {
  const start = raidStart();
  start.response.unique_gauge = { value: 10 };
  start.response.unique_gauge_time_limit = { rest_time: 60 };
  const { room } = browse([
    start,
    { endpoint: 'ability_result', response: { scenario: [{ cmd: 'unique_gauge', value: 35 }], status: { fellow: 9, timer: 1700, unique_gauge_time_limit: { rest_time: 30 } } } },
  ]);
  assert.deepEqual([room.count, room.endsAt - NOON], [9, 1_701_000]);
  assert.deepEqual(room.gauge, { value: 35, endsAt: NOON + 31_000 });
});

test('准备室里的人写在 HTML 里', () => {
  const html = `<div class="prt-room-member"><div class="lis-member" data-user-id="7" data-nick-name="丙" data-user-rank="250"><i class="img-job-icon"></i><i class="ico-attribute ico-attribute-4"></i></div><div class="lis-empty"></div></div>`;
  const { room } = browse([{ endpoint: 'lobby', response: contentPage(html) }]);
  assert.deepEqual(room.lobby.map(({ id, name, rank, element }) => [id, name, rank, element]), [['7', '丙', 250, '风']]);
  assert.deepEqual(missingIn(browse([{ endpoint: 'lobby', response: contentPage('<div>空</div>') }])), { lobby: ['房间里的人'] });
});

/* ---------- 标记的玩家 ---------- */

test('标记玩家：同一个人只记一次，名字和等级更新，备注留着', () => {
  const act = (state, action, payload) => players.actions[action](state, payload, NOON);
  let list = act([], 'mark', { id: '1', name: '甲', rank: 100, element: '火' });
  list = act(list, 'edit', { id: '1', rating: 4, comment: '很稳' });
  list = act(list, 'mark', { id: '1', name: '甲改', rank: 120 });
  assert.deepEqual(list, [{ id: '1', name: '甲改', rank: 120, rating: 4, comment: '很稳', at: NOON }]);
  assert.deepEqual(act(list, 'remove', '1'), []);
});

test('导入名单时合并，格式不对的跳过，别的插件导出的分数也认得', () => {
  const read = readPlayers([{ id: '5', name: '戊', rank: '200', rate: 9, comment: 'x' }, { id: 'abc' }, null, 'text']);
  assert.deepEqual(read, [{ id: '5', name: '戊', rank: 200, rating: 5, comment: 'x', at: 0 }]);
  const merged = players.actions.merge([{ id: '5', name: '旧' }, { id: '6', name: '己' }], read);
  assert.deepEqual(merged.map(({ id, name }) => [id, name]), [['5', '戊'], ['6', '己']]);
});

/* ---------- 留意的状态 ---------- */

test('留意的状态排在前面，身上没有的单独列出来，不分层数', () => {
  const state = pins.actions.toggle(pins.initial, { side: 'boss', id: '6107', name: '再攻撃' });
  assert.deepEqual(state.boss, [{ id: '6107', name: '再攻撃' }]);
  const body = [{ id: '1001_3', name: '攻撃DOWN', count: 1 }, { id: '6107_2', name: '再攻撃', count: 1 }, { id: '999', name: '', count: 2 }];
  const { named, missing, unknown } = sortStatuses(body, [...state.boss, { id: '42', name: '麻痺' }]);
  assert.deepEqual(named.map(({ id, isPinned }) => [id, isPinned]), [['6107', true], ['1001', false]]);
  assert.deepEqual([missing, unknown.map(({ status }) => status)], [[{ id: '42', name: '麻痺' }], ['999']]);
  assert.deepEqual(pins.actions.toggle(state, { side: 'boss', id: '6107', name: '' }).boss, []);
});

/* ---------- 提醒 ---------- */

const kindsOf = ({ notices }) => notices.list.map(({ kind }) => kind);
const settings = (changes) => ({ notices: { ...noticeStore.initial, off: [], ...changes } });
const contribution = (amount) => ({ cmd: 'contribution', amount });

test('打完、全灭、贡献到线、放了指定的技能时提醒，每件事只说一次', () => {
  const play = createRecorder({ from: settings({ honor: { 300000: 1000 }, actions: { 'skill:101': '五連斬', 'summon:2040001': '竜神' } }) });
  play.start();
  play.skill(101, [contribution(600), cast(0)]);
  assert.deepEqual(kindsOf(play.data), ['action']);
  play.skill(102, [contribution(600), cast(0)]);
  assert.deepEqual(kindsOf(play.data), ['honor', 'action']);
  play.summon('1');
  play.skill(103, [contribution(600), nothing]);
  assert.deepEqual(kindsOf(play.data), ['action', 'honor', 'action']);
  play.attack([swing(0, [100], 3), { cmd: 'win', is_last_raid: 1 }]);
  assert.deepEqual(play.data.notices.list[0], { kind: 'win', id: 'win:90001', text: '試練の竜：战斗结束', at: play.data.notices.list[0].at, isSeen: false });
  assert.equal(countUnseen(play.data.notices), 4);
});

test('全灭时提醒；关掉的不提醒', () => {
  const lose = (from) => {
    const play = createRecorder({ from });
    play.start();
    return kindsOf(play.attack([{ cmd: 'lose' }]));
  };
  assert.deepEqual(lose(settings()), ['lose']);
  assert.deepEqual(lose(settings({ off: ['lose'] })), []);
});

test('结算页：HELL、宝箱、想要的道具、素材凑够', () => {
  const goals = { at: NOON, items: [{ key: '10_1', name: '青い水晶', count: 99, goal: 100 }] };
  const play = createRecorder({ from: { ...settings({ wanted: ['水晶'] }), goals } });
  play.start();
  const { endpoint, path, response } = raidResult({ appearance: { is_quest: true, is_retry: false }, replicard: { has_occurred_event: true } });
  response.display_list['10_1'].number = '101';
  play.step(endpoint, null, response, path);
  assert.deepEqual(new Set(kindsOf(play.data)), new Set(['hell', 'chest', 'drop', 'goal']));
  const texts = play.data.notices.list.map(({ text }) => text);
  assert.ok(texts.includes('試練の竜 掉了 青い水晶 ×2'));
  assert.ok(texts.includes('青い水晶 够了：101/100'));
  // 再打开一次同样的结算页，不重复说。
  play.step(endpoint, null, response, path);
  assert.equal(play.data.notices.list.length, 4);
});

test('提醒的设置：开关、音量、想要的道具、贡献目标', () => {
  const act = (state, action, payload) => noticeStore.actions[action](state, payload, NOON);
  let state = act(noticeStore.initial, 'toggle', 'hell');
  assert.ok(state.off.includes('hell'));
  state = act(state, 'setVolume', '2');
  assert.equal(state.volume, 1);
  state = act(act(state, 'toggleWanted', 'ヒヒイロカネ'), 'toggleWanted', '');
  assert.deepEqual(state.wanted, ['ヒヒイロカネ']);
  state = act(state, 'setHonor', { questId: '1', value: 500 });
  assert.deepEqual(act(state, 'setHonor', { questId: '1', value: 0 }).honor, {});
  assert.deepEqual(state.honor, { 1: 500 });
  state = act(state, 'toggleAction', { key: 'skill:1', name: '技' });
  assert.deepEqual(act(state, 'toggleAction', { key: 'skill:1' }).actions, {});
});

test('探险队回来了，同一次只说一次；看过的不算未读', () => {
  const act = (state, action, payload) => noticeStore.actions[action](state, payload, NOON);
  const back = { name: '森', endsAt: NOON };
  let state = act(act(noticeStore.initial, 'expeditionBack', back), 'expeditionBack', back);
  assert.equal(state.list.length, 1);
  state = act(state, 'seen');
  assert.equal(countUnseen(state), 0);
  assert.equal(addNotices(state, [], NOON), state);
});
