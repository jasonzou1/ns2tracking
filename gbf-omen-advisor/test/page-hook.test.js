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
  it('只认战斗和编队页的接口，地址的几种写法都支持', async () => {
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
    };
    for (const [path, endpoint] of Object.entries(wanted)) assert.deepEqual(succeed(base + path), [endpoint], path);
    const others = ['rest/multiraid/chat_result.json', 'rest/raid/setting?t=1', 'rest/multiraid/lobby_room_data/1', 'rest/raid/start/1', 'user/status', 'gacha/list', 'party/list'];
    for (const path of others) assert.deepEqual(succeed(base + path), [], path);
  });

  it('转交服务器返回的原文，不受游戏改动数据的影响', async () => {
    const { succeed, forwarded } = openGamePage();
    await null;
    succeed('/rest/raid/ability_result.json', { request: '{"ability_id":"101"}', text: '{"scenario":[1,2]}', data: { scenario: [] } });
    assert.deepEqual(forwarded, [{ endpoint: 'ability_result', request: '{"ability_id":"101"}', response: '{"scenario":[1,2]}' }]);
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
