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
/** 唯一会联网的地方：本机没有的图向游戏的图片服务器要，玩家自己打开了才用。 */
const PICTURES = { file: 'src/images/server.js', host: 'https://prd-game-a-granbluefantasy.akamaized.net', address: "'https://prd-game-a-granbluefantasy.akamaized.net/assets/img/sp'" };
const sources = readdirSync(new URL('src/', ROOT), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(?:js|html)$/.test(entry.name))
  .map((entry) => `${entry.parentPath}/${entry.name}`)
  .map((path) => ({ path: path.slice(path.lastIndexOf('/src/') + 1), code: readFileSync(path, 'utf8').replace(SVG_NAMESPACE, '') }))
  .map(({ path, code }) => ({ path, code: path === PICTURES.file ? code.replace(PICTURES.address, '') : code }));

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

  it('只申请侧边栏和本地存储权限', () => {
    assert.deepEqual(manifest.permissions, ['sidePanel', 'storage']);
    for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'externally_connectable', 'web_accessible_resources']) {
      assert.equal(manifest[key], undefined, key);
    }
  });

  it('只在游戏页面运行，扩展自身的页面禁止联网', () => {
    const hosts = manifest.content_scripts.flatMap(({ matches }) => matches);
    assert.deepEqual([...new Set(hosts)], ['*://game.granbluefantasy.jp/*', '*://gbf.game.mbga.jp/*']);
    const policy = Object.fromEntries(manifest.content_security_policy.extension_pages.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]));
    const { 'img-src': images, ...rest } = policy;
    assert.deepEqual(rest, { 'default-src': ["'none'"], 'script-src': ["'self'"], 'style-src': ["'self'"], 'connect-src': ["'none'"], 'object-src': ["'none'"], 'base-uri': ["'none'"], 'form-action': ["'none'"] });
    assert.deepEqual(images, ["'self'", 'blob:', PICTURES.host], '只放行图片服务器这一个地址，只能当图片显示');
  });

  describe('向图片服务器要图', () => {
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
      assert.equal(show(), `${PICTURES.host}/assets/img/sp/assets/npc/s/3040036000_01.jpg`);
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
