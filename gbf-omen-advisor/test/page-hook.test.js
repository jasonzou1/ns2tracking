import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createContext, runInContext } from 'node:vm';

const CODE = readFileSync(new URL('../src/content/page-hook.js', import.meta.url), 'utf8');

/** 在假的游戏页面里运行采集脚本，返回一个「游戏请求成功了」的触发函数。 */
function openGamePage() {
  const handlers = [];
  const forwarded = [];
  const page = {
    document: {},
    jQuery: Object.assign(() => ({ ajaxSuccess: (handler) => handlers.push(handler) }), { fn: { ajaxSuccess() {} } }),
    CustomEvent: class {
      constructor(type, { detail }) {
        Object.assign(this, { type, detail });
      }
    },
    dispatchEvent: ({ detail }) => forwarded.push(JSON.parse(detail)),
    setInterval: (poll) => queueMicrotask(poll),
    clearInterval() {},
  };
  page.window = page;
  runInContext(CODE, createContext(page));
  const succeed = (url, { request = null, text = '{}', data = {} } = {}) => {
    forwarded.length = 0;
    // 冻结参数：采集脚本只要试图改动就会报错。
    handlers.forEach((handler) => handler({}, Object.freeze({ responseText: text }), Object.freeze({ url, data: request }), Object.freeze(data)));
    return forwarded.map(({ endpoint }) => endpoint);
  };
  return { page, handlers, forwarded, succeed };
}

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
    const others = ['rest/multiraid/chat_result.json', 'rest/raid/setting?t=1', 'rest/multiraid/lobby_room_data/1', 'rest/raid/start/1', 'user/status', 'party/list', 'friend/list', 'guild_main/content/index', 'resultmulti/data/12345'];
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
