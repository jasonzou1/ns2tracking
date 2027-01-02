/**
 * 后台整个跑起来：两个窗口各打各的、队友打了之后面板跟着变、该提醒的提醒。
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBrain, emptySession } from '../src/background/brain.js';
import { createEvidence } from '../src/core/damage/observe.js';
import { raidsOn } from '../src/core/live/fights.js';
import { emptyPages } from '../src/core/pages/index.js';
import { notices } from '../src/core/pages/notices.js';
import { gameMessage } from './battle-fixtures.js';
import { abilityResponse } from './fixtures.js';
import { bossNews, HP_MAX, IDS, mvp, percent, person, raidStart, ranking } from './live-fixtures.js';
import { NOON, raidResult } from './page-fixtures.js';

const A = '90001';
const B = '90002';
const FIRST = { tab: 1, window: 10 };
const SECOND = { tab: 2, window: 20 };

/** 一个后台和几个游戏标签页。时间是开始以后第几秒。 */
function createDesk({ stored = {}, session = emptySession() } = {}) {
  const brain = createBrain({ ...emptyPages(), ...stored }, session);
  brain.takeChanges();
  const at = (seconds) => NOON + seconds * 1000;
  const send = (message, from, seconds) => {
    brain.handle(message, from, at(seconds));
    return brain.takeChanges();
  };
  return {
    brain,
    at,
    get data() {
      return brain.data;
    },
    game: (event, from, seconds) => send(gameMessage(event), from, seconds),
    enter: (raidId, from, seconds, options) => send(gameMessage({ endpoint: 'start', request: { raid_id: Number(raidId) }, response: raidStart({ raid_id: Number(raidId), limit_number: '30', timer: '3600', ...options }) }), from, seconds),
    /** 自己用一次技能，打到剩百分之几。 */
    hit: (raidId, from, seconds, { hp, points = 0, extra = [] }) => {
      const scenario = [{ cmd: 'loop_damage', to: 'boss', list: [[{ pos: 0, value: 1000, hp: percent(hp) }]] }, { cmd: 'contribution', amount: points }, ...extra];
      return send(gameMessage({ endpoint: 'ability_result', request: { raid_id: Number(raidId), ability_id: '101' }, response: abilityResponse(scenario, { timer: 3600 - seconds, fellow: 3 }) }), from, seconds);
    },
    push: (from, seconds, ...bodies) => send({ type: 'push', items: bodies.map((body) => ({ at: at(seconds), payload: JSON.stringify({ name: 'raid', body: JSON.stringify(body) }) })) }, from, seconds),
    send,
  };
}
const hpOf = ({ view }) => view.bosses[0]?.hpPercent;
const pointsIn = ({ members }, name) => members.find(({ id }) => id === IDS[name]).points;

describe('队友打了之后', () => {
  it('Boss 的 HP、建议、贡献榜跟着变，自己不用动', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    assert.equal(hpOf(desk.data), 80);
    const { session, local } = desk.push(FIRST, 5, { ...bossNews(percent(71)), ...mvp({ 甲: 900 }) });
    assert.deepEqual([desk.data.state.bosses[0].hp, hpOf(desk.data), pointsIn(desk.data.live, '甲')], [percent(71), 71, 900]);
    assert.deepEqual(Object.keys(session).sort(), ['ear', 'live', 'state', 'view']);
    assert.deepEqual(Object.keys(local), ['probe', 'raids'], '房间、战斗记录没变就不重新存');
  });

  it('只是排名变了，不用重新算建议', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    desk.push(FIRST, 5, mvp({ 甲: 900 }));
    const { session, local } = desk.push(FIRST, 6, mvp({ 甲: 950 }));
    assert.deepEqual([Object.keys(session).sort(), Object.keys(local)], [['ear', 'live'], []]);
  });

  it('有人进来：名单和人数都加上；副本的计量也更新', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    desk.push(FIRST, 5, { memberJoin: { member: person('丙'), mvpList: ranking({ 甲: 10 }) } }, { uniqueGaugeUp: { param: { after_gauge: 40, up_value: 5 }, user_id: IDS.丙 } });
    assert.deepEqual([desk.data.room.count, desk.data.room.gauge.value, desk.data.live.members.length], [4, 40, 4]);
  });

  it('排名里写的贡献比自己数的多，战斗记录也改过来；第几名也记下', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0, { turn: 7 });
    desk.push(FIRST, 1, mvp({ 甲: 150_000, 我: 50_000 }));
    desk.hit(A, FIRST, 10, { hp: 79, points: 100 });
    assert.deepEqual([desk.data.battles[0].honor, desk.data.battles[0].standing], [50_000, { place: 2, of: 2, share: 25 }]);
  });

  it('打完之后才来的排名，才是最后的名次；看不到排名的不写名次', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0, { hp: 2 });
    desk.hit(A, FIRST, 5, { hp: 1, points: 100 });
    assert.equal(desk.data.battles[0].standing, undefined);
    desk.push(FIRST, 6, mvp({ 甲: 900, 我: 100 }));
    desk.push(FIRST, 7, { battleFinish: { user_id: IDS.甲 } }, mvp({ 甲: 950, 乙: 300, 我: 250 }));
    const { standing, honor } = desk.data.battles[0];
    assert.deepEqual([standing.place, standing.of, honor], [3, 3, 250]);
  });

  it('主页「参加中的副本」跟着变：HP 掉了一格、来了人才重新存，打完了就拿掉', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    const shown = () => desk.data.raids.list.map(({ id, hpPercent, members }) => [id, hpPercent, members]);
    assert.deepEqual(shown(), [[A, 80, 3]]);
    assert.ok('raids' in desk.push(FIRST, 5, bossNews(percent(71))).local);
    assert.ok(!('raids' in desk.push(FIRST, 6, bossNews(percent(70.9))).local));
    desk.push(FIRST, 7, { memberJoin: { member: person('丙'), mvpList: [] } });
    assert.deepEqual(shown(), [[A, 71, 4]]);
    desk.push(FIRST, 8, { battleFinish: { user_id: IDS.甲 } });
    assert.deepEqual(shown(), []);
  });

  it('队友打完了：停下来，战斗记录写上结局', () => {
    const desk = createDesk({ stored: { notices: { ...notices.initial, off: [] } } });
    desk.enter(A, FIRST, 0, { hp: 2 });
    desk.push(FIRST, 5, { battleFinish: { user_id: IDS.甲 } });
    assert.deepEqual([desk.data.view.phase, desk.data.battles[0].result, desk.data.notices.list.map(({ kind }) => kind)], ['ended', 'over', ['win']]);
  });

  it('还没进战斗、不知道是哪一场的推送不理，只记下格式', () => {
    const desk = createDesk();
    desk.push(FIRST, 1, bossNews(percent(50)));
    assert.deepEqual([desk.data.live, desk.data.state, desk.data.probe.kinds.bossUpdate.count], [null, null, 1]);
  });

  it('读推送时出了错，不连累建议和后面的消息，只记下错在哪里', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    const { view, statusNames } = desk.data;
    desk.data.statusNames = null;
    const { local } = desk.push(FIRST, 1, bossNews(percent(70), { debuff: [{ status: '1020' }] }), mvp({ 甲: 5 }));
    desk.data.statusNames = statusNames;
    assert.equal(desk.data.view, view);
    assert.equal(pointsIn(desk.data.live, '甲'), 5);
    assert.match(local.probe.error.text, /TypeError/);
  });

  it('内容读不懂时什么都不变', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    const { live } = desk.data;
    for (const payload of ['', 'null', '{"name":"raid","body":"{"}', '{"name":"raid","body":"3"}', '{"name":5}']) desk.send({ type: 'push', items: [{ at: desk.at(1), payload }] }, FIRST, 1);
    assert.equal(desk.data.live, live);
    assert.equal(desk.data.view.phase, 'battle');
  });
});

describe('两个窗口各打各的', () => {
  /** 第一个窗口在打甲副本，第二个窗口刚进乙副本。 */
  function openBoth() {
    const desk = createDesk();
    desk.enter(A, FIRST, 0, { hp: 90 });
    desk.hit(A, FIRST, 5, { hp: 88, points: 300 });
    desk.enter(B, SECOND, 10, { hp: 60, people: ['我', '丙'] });
    return desk;
  }

  it('在哪边出手，就换到哪一场；另一场原样放着', () => {
    const desk = openBoth();
    assert.deepEqual([desk.data.state.raidId, hpOf(desk.data), Object.keys(desk.data.parked)], [B, 60, [A]]);
    desk.hit(A, FIRST, 20, { hp: 85, points: 200 });
    assert.deepEqual([desk.data.state.raidId, hpOf(desk.data), desk.data.room.raidId, desk.data.live.raidId], [A, 85, A, A]);
    assert.deepEqual([pointsIn(desk.data.live, '我'), desk.data.battles.find(({ raidId }) => raidId === A).honor], [500, 500]);
    assert.deepEqual([hpOf(desk.data.parked[B]), desk.data.parked[B].seat], [60, { tab: 2, window: 20, at: desk.at(10) }]);
  });

  it('推送各归各的，放在一边的那场也一直知道打到哪里了', () => {
    const desk = openBoth();
    const { session } = desk.push(FIRST, 15, { ...bossNews(percent(40)), ...mvp({ 甲: 7000 }) });
    assert.deepEqual([hpOf(desk.data), hpOf(desk.data.parked[A]), pointsIn(desk.data.parked[A].live, '甲')], [60, 40, 7000]);
    assert.deepEqual(Object.keys(session), ['parked']);
    desk.push(SECOND, 16, bossNews(percent(55)));
    assert.deepEqual([hpOf(desk.data), hpOf(desk.data.parked[A])], [55, 40]);
  });

  it('改了设置，两边的建议都重新算', () => {
    const desk = openBoth();
    const before = [desk.data.view, desk.data.parked[A].view];
    desk.send({ type: 'setPreference', key: '101:五連斬', value: 'avoid' }, { tab: null, window: null }, 20);
    const skillOf = ({ view }) => view.party[0].skills[0].preference;
    assert.deepEqual([skillOf(desk.data), skillOf(desk.data.parked[A])], ['avoid', 'avoid']);
    assert.ok(!before.includes(desk.data.view) && !before.includes(desk.data.parked[A].view));
  });

  it('一边看了结算，另一边还在打的不受影响', () => {
    const desk = openBoth();
    desk.game({ ...raidResult(), path: `/resultmulti/content/index/${A}` }, FIRST, 30);
    assert.deepEqual([desk.data.view.phase, desk.data.state.raidId, desk.data.parked], ['battle', B, {}]);
    desk.game({ ...raidResult(), path: `/resultmulti/content/index/${B}` }, SECOND, 40);
    assert.equal(desk.data.view.phase, 'ended');
  });

  it('同一个标签页去打下一场：没打完的多人战留着，一个人打的不留', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    desk.enter(B, FIRST, 10);
    assert.deepEqual([Object.keys(desk.data.parked), desk.data.parked[A].seat.tab], [[A], null]);
    desk.enter('90003', SECOND, 20, { multi: 0, limit_number: '1', people: [] });
    desk.enter('90004', SECOND, 30);
    assert.deepEqual(Object.keys(desk.data.parked).sort(), [A, B]);
  });

  it('一个人打的那场，只要还开着就留着', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0, { multi: 0, limit_number: '1', people: [] });
    desk.enter(B, SECOND, 10);
    assert.deepEqual(Object.keys(desk.data.parked), [A]);
  });

  it('时间到了的、打完一阵子的收掉；太多时收掉最早的', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0, { timer: '60' });
    desk.enter(B, FIRST, 10);
    desk.enter('90003', FIRST, 100);
    assert.deepEqual(Object.keys(desk.data.parked), [B]);
    for (let i = 4; i < 12; i++) desk.enter(String(90_000 + i), FIRST, 100 + i);
    assert.deepEqual(Object.keys(desk.data.parked).sort(), ['90006', '90007', '90008', '90009', '90010']);
  });

  it('不想看的那场可以收起来', () => {
    const desk = openBoth();
    desk.send({ type: 'putAway', raidId: A }, { tab: null, window: null }, 20);
    assert.deepEqual(desk.data.parked, {});
  });

  it('同一场开着两个标签页，一样的消息只听一边；那边没声音了才换', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    desk.enter(A, SECOND, 1);
    const join = (name) => ({ memberJoin: { member: person(name), mvpList: [] } });
    desk.push(FIRST, 2, join('丙'));
    desk.push(SECOND, 2.1, join('丙'), bossNews(percent(10)));
    assert.deepEqual([desk.data.live.feed.length, hpOf(desk.data)], [1, 80]);
    desk.push(SECOND, 9, bossNews(percent(50)));
    desk.push(SECOND, 10, bossNews(percent(45)));
    assert.equal(hpOf(desk.data), 45);
  });

  it('每个窗口的面板看自己窗口里的那一场，单独开着的看最近出手的', () => {
    const desk = openBoth();
    const shownOn = (window, pick) => raidsOn(desk.data, window, pick);
    assert.deepEqual([shownOn(10), shownOn(20), shownOn(null), shownOn(99)].map(({ shown }) => shown), [A, B, B, B]);
    assert.deepEqual(shownOn(10).others, [B]);
    desk.hit(A, FIRST, 20, { hp: 85 });
    assert.deepEqual([shownOn(10), shownOn(20), shownOn(null)].map(({ shown }) => shown), [A, B, A]);
  });

  it('点了看另一场就看另一场，换了一场打之后不算数；标签页去打别的了，留下的那场不算在这个窗口里', () => {
    const desk = openBoth();
    const pick = { raidId: A, instead: B };
    assert.deepEqual(raidsOn(desk.data, 20, pick), { shown: A, own: B, others: [B] });
    desk.enter('90003', SECOND, 30);
    assert.deepEqual(raidsOn(desk.data, 20, pick), { shown: '90003', own: '90003', others: [A, B] });
    desk.send({ type: 'putAway', raidId: A }, { tab: null, window: null }, 31);
    assert.equal(raidsOn(desk.data, null, { raidId: A, instead: '90003' }).shown, '90003', '已经收起来的');
    assert.deepEqual(raidsOn(createDesk().data, 10), { shown: null, own: null, others: [] });
  });

  it('后台休眠后醒来，接着看', () => {
    const desk = openBoth();
    const session = JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(emptySession()).map((key) => [key, desk.data[key]]))));
    const again = createDesk({ stored: { room: desk.data.room, battles: desk.data.battles }, session });
    again.push(FIRST, 15, bossNews(percent(33)));
    again.hit(A, FIRST, 20, { hp: 30, points: 1 });
    assert.deepEqual([again.data.state.raidId, hpOf(again.data), pointsIn(again.data.live, '我')], [A, 30, 301]);
  });
});

describe('队友打了之后的提醒', () => {
  const settings = (changes) => ({ notices: { ...notices.initial, ...changes } });
  const textsIn = ({ notices: { list } }) => list.map(({ kind, text }) => `${kind}：${text}`);

  it('快打完了，贡献还没到定好的数', () => {
    const desk = createDesk({ stored: settings({ honor: { 300000: 5000 } }) });
    desk.enter(A, FIRST, 0);
    desk.hit(A, FIRST, 5, { hp: 50, points: 1200 });
    desk.push(FIRST, 10, bossNews(percent(21)), bossNews(percent(19)), bossNews(percent(18)));
    assert.deepEqual(textsIn(desk.data), ['late：試練の竜：只剩 20% 了，贡献才 1,200，还差 3,800']);
  });

  it('贡献够了、没定目标的不说', () => {
    for (const honor of [{ 300000: 1000 }, {}]) {
      const desk = createDesk({ stored: settings({ honor }) });
      desk.enter(A, FIRST, 0);
      desk.hit(A, FIRST, 5, { hp: 50, points: 1200 });
      desk.push(FIRST, 10, bossNews(percent(5)));
      assert.ok(textsIn(desk.data).every((text) => !text.startsWith('late')));
    }
  });

  it('另一个窗口的快打完了、打完了；正在打的这场不说', () => {
    const desk = createDesk();
    desk.enter(A, FIRST, 0);
    desk.enter(B, SECOND, 1);
    desk.push(SECOND, 5, bossNews(percent(9)));
    desk.push(FIRST, 6, bossNews(percent(8)), { battleFinish: { user_id: IDS.甲 } });
    assert.deepEqual(textsIn(desk.data), ['other：試練の竜：队友打完了', 'other：試練の竜：只剩 10% 了']);
  });

  it('打到会出预兆的 HP：默认不说，打开了才说', () => {
    const book = { 9999001: { at: 1, omens: { x: { name: '業火', type: '1', isCtMax: false, comment: '', texts: ['10 hits'], hpPercent: 48, cancelled: 0, fired: 1, at: 1 } } } };
    const run = (stored) => {
      const desk = createDesk({ stored: { book, ...stored } });
      desk.enter(A, FIRST, 0);
      desk.push(FIRST, 5, bossNews(percent(49)));
      return [desk.data.view.lines, textsIn(desk.data)];
    };
    assert.deepEqual(run({}), [[50], []]);
    assert.deepEqual(run(settings({ off: [] })), [[50], ['line：試練の竜：队友打到 50% 了，留意预兆']]);
  });
});

describe('诊断用的格式', () => {
  it('没见过的战斗接口只记格式，不当作页面', () => {
    const desk = createDesk();
    const { local } = desk.game({ endpoint: 'stranger', path: '/rest/multiraid/member_action/123', request: { raid_id: 1 }, response: { list: [{ user_id: '20000001', ability_id: '1234', kind: 'ab_start' }] } }, FIRST, 1);
    assert.deepEqual(Object.keys(local), ['probe']);
    assert.deepEqual(local.probe.strangers['multiraid/member_action'].shapes, [{ request: { raid_id: 'number' }, response: { list: [{ user_id: 'string', ability_id: '1234', kind: 'ab_start' }] } }]);
  });

  it('页面脚本说没找到连接', () => {
    const desk = createDesk();
    desk.send({ type: 'push', items: [{ at: desk.at(1), payload: JSON.stringify({ report: { isFound: false, client: 'undefined', modules: 12, names: ['lib/socket'] } }) }] }, FIRST, 1);
    assert.deepEqual(desk.data.probe.link, { isFound: false, client: 'undefined', modules: 12, names: ['lib/socket'], at: desk.at(1) });
  });
});

it('处理出错时把错误写给面板看，下一条照常处理', () => {
  const desk = createDesk({ stored: { evidence: createEvidence() } });
  const { session } = desk.send({ type: 'edit', store: '没有这一块', action: 'x' }, { tab: null, window: null }, 1);
  assert.equal(session.view.phase, 'error');
  desk.enter(A, FIRST, 2);
  assert.equal(desk.data.view.phase, 'battle');
  assert.deepEqual(desk.send({ type: '没听过的' }, FIRST, 3), { session: {}, log: {}, local: {} });
});

it('HP_MAX 和 percent 对得上', () => assert.equal(percent(100), HP_MAX));
