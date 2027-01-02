/**
 * 守住这个扩展的底线：只读。
 * 任何会发请求、替玩家操作、或者要更多权限的改动，都会让这里的测试失败。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
/** 画 SVG 一定要写的命名空间，只是个名字，浏览器不会去访问。 */
const SVG_NAMESPACE = "'http://www.w3.org/2000/svg'";
/** 唯一会联网的地方：向游戏放图片和动画的文件服务器要素材，玩家自己打开、自己允许了才用。这里只放过一个地址、一处下载。 */
const SERVER = { file: 'src/images/server.js', host: 'https://prd-game-a-granbluefantasy.akamaized.net', allowed: ["'https://prd-game-a-granbluefantasy.akamaized.net'", 'await fetch(address, { signal, '] };
const sources = readdirSync(new URL('src/', ROOT), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(?:js|html)$/.test(entry.name))
  .map((entry) => `${entry.parentPath}/${entry.name}`)
  .map((path) => ({ path: path.slice(path.lastIndexOf('/src/') + 1), code: readFileSync(path, 'utf8').replace(SVG_NAMESPACE, '') }))
  .map(({ path, code }) => ({ path, code: path === SERVER.file ? SERVER.allowed.reduce((rest, part) => rest.replace(part, ''), code) : code }));

const FORBIDDEN = {
  发起网络请求: /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimportScripts\b|\$\.(?:ajax|get|post|getJSON)\b/,
  模拟操作: /\.click\s*\(|\.submit\s*\(|\.trigger\s*\(|new\s+(?:Mouse|Pointer|Touch|Keyboard)Event|\btap\b/,
  改动游戏的请求: /ajax(?:Setup|Prefilter|Transport|Send)\b|beforeSend|dataFilter|setRequestHeader/,
  执行外来代码: /\beval\s*\(|new\s+Function\b|innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
  远程资源: /https?:\/\//,
  高权限接口: /chrome\.(?:debugger|webRequest|declarativeNetRequest|scripting|cookies|tabs|downloads)\b/,
};

describe('只读守卫', () => {
  it('扫描范围包含全部源码', () => {
    const paths = sources.map(({ path }) => path);
    for (const path of ['src/content/page-hook.js', 'src/background/service-worker.js', 'src/panel/index.html']) {
      assert.ok(paths.includes(path), path);
    }
  });

  for (const [rule, pattern] of Object.entries(FORBIDDEN)) {
    it(`源码里没有：${rule}`, () => {
      for (const { path, code } of sources) assert.doesNotMatch(code, pattern, path);
    });
  }

  it('游戏页面里的脚本只监听，不改页面', () => {
    const hook = sources.find(({ path }) => path === 'src/content/page-hook.js').code;
    assert.doesNotMatch(hook, /createElement|append|remove|setAttribute|querySelector|localStorage|\.prototype\b/);
    assert.deepEqual([...new Set(hook.match(/\.ajax\w*/g))], ['.ajaxSuccess'], '只用 jQuery 的 ajaxSuccess 事件');
  });

  it('推送也只是旁听：登记一个监听，别的什么都不碰', () => {
    const hook = sources.find(({ path }) => path === 'src/content/page-hook.js').code;
    assert.deepEqual(hook.match(/\.on\(.*$/gm), [".on('packet', onPacket);"]);
    assert.doesNotMatch(hook, /\.(?:emit|send|write|off|open|connect|close|disconnect|reconnect)\b/);
    assert.doesNotMatch(hook, /defineProperty|Proxy|Reflect\.set|Object\.assign/, '不改页面上的任何东西');
  });

  it('只申请侧边栏和本地存储权限；下载素材要玩家另外允许，也只有那一个服务器', () => {
    assert.deepEqual(manifest.permissions, ['sidePanel', 'storage', 'unlimitedStorage']);
    assert.deepEqual(manifest.optional_host_permissions, [`${SERVER.host}/*`]);
    for (const key of ['host_permissions', 'optional_permissions', 'externally_connectable', 'web_accessible_resources']) {
      assert.equal(manifest[key], undefined, key);
    }
    assert.deepEqual(sources.filter(({ code }) => /chrome\.permissions\b/.test(code)).map(({ path }) => path), [SERVER.file]);
  });

  it('下载只是照地址拿文件：不发内容，不带账号，不改请求', () => {
    const code = read(SERVER.file);
    assert.equal(code.match(/\bfetch\b/g).length, 1);
    assert.match(code, /fetch\(address, \{ signal, cache: 'no-store', credentials: 'omit', redirect: 'error' \}\)/);
    assert.doesNotMatch(code, /\b(?:method|body|headers|referrer)\s*:/);
  });

  it('只在游戏页面运行，扩展自身的页面只能连那一个文件服务器', () => {
    const hosts = manifest.content_scripts.flatMap(({ matches }) => matches);
    assert.deepEqual([...new Set(hosts)], ['*://game.granbluefantasy.jp/*', '*://gbf.game.mbga.jp/*']);
    const policy = Object.fromEntries(manifest.content_security_policy.extension_pages.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]));
    const { 'img-src': images, ...rest } = policy;
    assert.deepEqual(rest, { 'default-src': ["'none'"], 'script-src': ["'self'"], 'style-src': ["'self'"], 'connect-src': [SERVER.host], 'object-src': ["'none'"], 'base-uri': ["'none'"], 'form-action': ["'none'"] });
    assert.deepEqual(images, ["'self'", 'blob:', SERVER.host]);
  });

  describe('看到哪张图要哪张', () => {
    const ask = async (saved, key = 'npc/s/3040036000_01') => {
      const listeners = [];
      globalThis.addEventListener = () => {};
      globalThis.chrome = { storage: { local: { get: async (blank) => ({ ...blank, ...saved }), set: async () => {}, onChanged: { addListener: (listener) => listeners.push(listener) } } } };
      const { openServer } = await import('../src/images/server.js');
      const server = await openServer(() => {});
      const show = (wanted = key) => {
        const image = {};
        server.show(wanted, image);
        return image.src;
      };
      return { server, show, turn: (pictures) => listeners.forEach((listener) => listener({ pictures: { newValue: pictures } })) };
    };

    it('默认关着，没打开时一张也不要', async () => {
      for (const saved of [{}, { pictures: {} }, { pictures: { isOnDemand: 'yes' } }]) {
        const { server, show } = await ask(saved);
        assert.deepEqual([server.isOn, show()], [false, undefined]);
      }
    });

    it('打开以后只向那一个地址要，关掉马上停', async () => {
      const { show, turn } = await ask({ pictures: { isOnDemand: true } });
      assert.equal(show(), `${SERVER.host}/assets/img/sp/assets/npc/s/3040036000_01.jpg`);
      assert.equal(show('custom//自己的图'), undefined);
      turn({ isOnDemand: false });
      assert.equal(show(), undefined);
      turn(undefined);
      assert.equal(show(), undefined, '设置被清掉也算关着');
    });
  });

  it('清单里引用的文件都存在', () => {
    const files = [
      ...Object.values(manifest.icons),
      manifest.side_panel.default_path,
      manifest.background.service_worker,
      ...manifest.content_scripts.flatMap(({ js }) => js),
    ];
    for (const file of files) assert.ok(read(file).length > 0, file);
  });
});
