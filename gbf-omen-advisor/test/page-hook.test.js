import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const CODE = readFileSync(new URL('../src/content/page-hook.js', import.meta.url), 'utf8');

/** 在假的游戏页面里运行采集脚本，返回一个「游戏请求成功了」的触发函数。 `globals` 是页面上另外有的东西。 */
function openGamePage(globals = {}) {
  const handlers = [];
  const forwarded = [];
  const pushed = [];
  /** 隔一会儿就看一眼的那些，由测试来拨钟。 */
  const polls = [];
  const page = {
    document: {},
    jQuery: Object.assign(() => ({ ajaxSuccess: (handler) => handlers.push(handler) }), { fn: { ajaxSuccess() {} } }),
    CustomEvent: class {
      constructor(type, { detail }) {
        Object.assign(this, { type, detail });
      }
    },
    dispatchEvent: ({ type, detail }) => (type.endsWith(':push') ? pushed : forwarded).push(JSON.parse(detail)),
    setInterval: (poll, interval) => (interval < 1000 ? queueMicrotask(poll) : polls.push(poll)),
    clearInterval() {},
    performance,
    Node: class {},
    ...globals,
  };
  page.window = page;
  runInContext(CODE, createContext(page));
  const succeed = (url, { request = null, text = '{}', data = {} } = {}) => {
    forwarded.length = 0;
    // 冻结参数：采集脚本只要试图改动就会报错。
    handlers.forEach((handler) => handler({}, Object.freeze({ responseText: text }), Object.freeze({ url, data: request }), Object.freeze(data)));
    return forwarded.map(({ endpoint }) => endpoint);
  };
  const wait = (times = 1) => {
    for (let i = 0; i < times; i++) polls.forEach((poll) => poll());
  };
  return { page, handlers, forwarded, pushed, polls, succeed, wait };
}

/** 样子和 socket.io 一样的假连接。谁想往外发东西，测试就失败。 */
function fakeClient() {
  const refuse = (name) => () => assert.fail(`不该碰 ${name}`);
  const makeLink = () => {
    const listeners = [];
    const link = {
      nsps: { '/': {} },
      on: (name, listener) => (assert.equal(name, 'packet'), listeners.push(listener)),
      ...Object.fromEntries(['emit', 'send', 'write', 'packet', 'open', 'connect', 'close', 'disconnect', 'off', 'removeListener'].map((name) => [name, refuse(name)])),
    };
    return { link, listeners, receive: (packet) => listeners.forEach((listener) => listener(packet)) };
  };
  return { io: Object.assign(refuse('io()'), { managers: {} }), makeLink };
}
const modules = (defined) => ({ requirejs: { s: { contexts: { _: { defined } } } } });
const START = '/rest/multiraid/start.json';

describe('采集脚本', () => {
  it('只认列出来的接口，地址的几种写法都支持', async () => {
    const { succeed, handlers } = openGamePage();
    await null;
    assert.equal(handlers.length, 1);
    const base = 'https://game.granbluefantasy.jp/';
    const wanted = {
      'rest/multiraid/start.json?t=1&uid=2': 'start',
      'rest/raid/normal_attack_result.json': 'normal_attack_result',
      'rest/multiraid/guard_setting.json?t=1': 'guard_setting',
      'rest/raid/special_skill_setting?t=1&uid=2': 'special_skill_setting',
      'rest/raid/special_skill_setting': 'special_skill_setting',
      'resultmulti/content/index/12345?t=1': 'result',
      'result/content/index/12345': 'result',
      'party/deck/1/11?_=1&t=2&uid=3': 'deck',
      'party/deck': 'deck',
      'rest/raid/get_select_if.json': 'get_select_if',
      'resultmulti/content/detail/12345': 'resultDetail',
      'user/content/index?_=1&uid=3': 'mypage',
      'item/recovery_and_evolution_list_by_filter_mode?t=1': 'recoveryItems',
      'gacha/list?t=1': 'gachaList',
      'gacha/provision_ratio/legend/123456/1?t=1': 'gachaRates',
      'gacha/result//legend/ceiling/123456/1': 'gachaResult',
      'gacha/content/release/legend/123456': 'gachaCharacters',
      'lobby/content/room_member?t=1': 'lobby',
      'rest/artifact/list/1?t=1': 'artifacts',
      'rest/artifact/npc_artifact_skill_usage_analytics/3040000000': 'artifactUsage',
      'weapon/container_list/1/1': 'weapons',
      'weapon/list/1': 'weapons',
      'npc/npc/123': 'character',
      'party/npc/123': 'character',
      'npc/full_auto_ability_setting': 'characterAuto',
      'job/fullautosetting/pc_full_auto_setting': 'jobAuto',
      'vyrnsampo/content/area_index': 'expedition',
      'vyrnsampo/content/area/3': 'expeditionArea',
      'rest/arcarum3/dungeon/move_node': 'dungeon',
      'rest/arcarum3/start_dungeon': 'dungeon',
      'treasureraid171/top/content/newindex': 'eventTop',
      'teamraid080/top/content/index': 'eventTop',
      'rest/interlude/mission/mission_list': 'eventMissions',
      'teamraid080/gacha/content/index': 'eventBox',
      'teamraid080/ranking/content/user/1': 'eventRanking',
    };
    for (const [path, endpoint] of Object.entries(wanted)) assert.deepEqual(succeed(base + path), [endpoint], path);
    const others = ['rest/multiraid/chat_result.json', 'rest/raid/chat_stamp', 'rest/multiraid/lobby_room_data/1', 'rest/raid/start/1', 'user/status', 'party/list', 'friend/list', 'guild_main/content/index', 'resultmulti/data/12345'];
    for (const path of others) assert.deepEqual(succeed(base + path), [], path);
  });

  it('资料页只看自己的', async () => {
    const { succeed } = openGamePage();
    await null;
    assert.deepEqual(succeed('/profile/content/index/1234?_=1&uid=1234&t=2'), ['profile']);
    assert.deepEqual(succeed('/profile/content/index/1234?uid=1234'), ['profile']);
    for (const other of ['/profile/content/index/99?_=1&uid=1234', '/profile/content/index/1234?uid=12345', '/profile/content/index/1234']) assert.deepEqual(succeed(other), [], other);
  });

  it('交出去的地址不带网址和账号', async () => {
    const { succeed, forwarded } = openGamePage();
    await null;
    succeed('https://game.granbluefantasy.jp/gacha/provision_ratio/legend/123/2?_=1&t=2&uid=12345678');
    assert.equal(forwarded[0].path, '/gacha/provision_ratio/legend/123/2');
    assert.ok(!JSON.stringify(forwarded).includes('12345678'));
  });

  it('转交服务器返回的原文，不受游戏改动数据的影响', async () => {
    const { succeed, forwarded } = openGamePage();
    await null;
    succeed('/rest/raid/ability_result.json', { request: '{"ability_id":"101"}', text: '{"scenario":[1,2]}', data: { scenario: [] } });
    assert.deepEqual(forwarded, [{ endpoint: 'ability_result', path: '/rest/raid/ability_result.json', request: '{"ability_id":"101"}', response: '{"scenario":[1,2]}' }]);
  });

  it('自己出错时不会影响游戏', async () => {
    const { page, succeed } = openGamePage();
    await null;
    page.dispatchEvent = () => {
      throw new Error('坏了');
    };
    assert.doesNotThrow(() => succeed('/rest/raid/start.json'));
    assert.doesNotThrow(() => succeed(undefined));
  });
});

describe('没见过的战斗接口', () => {
  it('每个只交一次，聊天的不看', async () => {
    const { succeed } = openGamePage();
    await null;
    assert.deepEqual(succeed('/rest/multiraid/member_list.json?t=1'), ['stranger']);
    assert.deepEqual(succeed('/rest/multiraid/member_list.json?t=2'), []);
    assert.deepEqual(succeed('/rest/raid/setting'), ['stranger']);
    assert.deepEqual(succeed('/rest/multiraid/chat_result.json'), []);
  });
});

describe('旁听服务器推给页面的消息', () => {
  const event = (...data) => ({ type: 2, nsp: '/', data });

  it('进了战斗才开始找；连接建好以后开始听，只登记一次', async () => {
    const { io, makeLink } = fakeClient();
    const { pushed, polls, succeed, wait } = openGamePage({ io });
    await null;
    assert.equal(polls.length, 0, '没进战斗时什么都不做');
    succeed(START);
    wait(3);
    assert.deepEqual(pushed, []);
    const { link, listeners, receive } = makeLink();
    io.managers['https://example'] = link;
    wait(5);
    assert.equal(listeners.length, 1);
    assert.deepEqual(pushed.splice(0), [{ report: { isFound: true, client: 'function', modules: 0, names: [] } }]);
    receive(event('raid', { bossUpdate: { param: { boss1_hp: 5 } } }));
    assert.deepEqual(pushed.splice(0), [{ name: 'raid', body: '{"bossUpdate":{"param":{"boss1_hp":5}}}' }]);
    for (const other of [{ type: 0 }, { type: 3, data: ['ack'] }, { type: 2 }, null, event('空的')]) receive(other);
    assert.deepEqual(pushed, [{ name: '空的', body: 'null' }], '心跳、回执之类的不管');
  });

  it('再进一场、换了连接，也接着听', async () => {
    const { io, makeLink } = fakeClient();
    const { pushed, polls, succeed, wait } = openGamePage({ io });
    await null;
    const [first, second] = [makeLink(), makeLink()];
    io.managers.first = first.link;
    succeed(START);
    wait();
    io.managers.second = second.link;
    succeed(START);
    wait(2);
    assert.equal(polls.length, 1, '不会越看越勤');
    assert.deepEqual([first.listeners.length, second.listeners.length], [1, 1]);
    pushed.length = 0;
    second.receive(event('raid', 1));
    assert.equal(pushed.length, 1);
  });

  it('不在全局变量里时，从游戏的模块里找，深一点也找得到', async () => {
    const places = {
      'socket.io 是一个模块': (link, io) => modules({ 'lib/socket.io': Object.assign(io, { managers: { a: link } }) }),
      '挂在某个模块上': (link) => modules({ 'model/raid': { current: { io: link } } }),
      '挂在视图里': (link) => ({ Game: { view: { raid: { talk: { io: link } } } } }),
    };
    for (const [where, build] of Object.entries(places)) {
      const { io, makeLink } = fakeClient();
      const { link, listeners } = makeLink();
      const { succeed, wait } = openGamePage(build(link, io));
      await null;
      succeed(START);
      wait(2);
      assert.equal(listeners.length, 1, where);
    }
  });

  it('不触发现算的属性，转圈的、不让看的也不出错', async () => {
    const knot = { get danger() { return assert.fail('不该算'); } };
    knot.self = knot;
    const forbidden = new Proxy({}, { get: () => { throw new Error('不让看'); } });
    const { makeLink } = fakeClient();
    const { link, listeners } = makeLink();
    const { succeed, wait } = openGamePage({ ...modules({ a: knot, b: forbidden, c: null, d: 'x', e: new Uint8Array(5) }), Game: { view: { talk: { io: link } } } });
    await null;
    succeed(START);
    wait(2);
    assert.equal(listeners.length, 1);
  });

  it('找不到时说一声，附上名字像的模块', async () => {
    const { pushed, succeed, wait } = openGamePage(modules({ 'lib/socket': 1, 'model/multi-room': {}, 'view/gacha': {} }));
    await null;
    succeed(START);
    wait(30);
    assert.deepEqual(pushed, [{ report: { isFound: false, client: 'undefined', modules: 3, names: ['lib/socket', 'model/multi-room'] } }]);
  });

  it('交出去时出错，不影响游戏', async () => {
    const { io, makeLink } = fakeClient();
    const { page, succeed, wait } = openGamePage({ io });
    await null;
    const { link, receive } = makeLink();
    io.managers.a = link;
    succeed(START);
    wait();
    page.dispatchEvent = () => {
      throw new Error('坏了');
    };
    const loop = {};
    loop.self = loop;
    assert.doesNotThrow(() => (receive(event('raid', {})), receive(event('raid', loop)), wait(3)));
  });
});
