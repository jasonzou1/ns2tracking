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
const sources = readdirSync(new URL('src/', ROOT), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(?:js|html)$/.test(entry.name))
  .map((entry) => `${entry.parentPath}/${entry.name}`)
  .map((path) => ({ path: path.slice(path.lastIndexOf('/src/') + 1), code: readFileSync(path, 'utf8').replace(SVG_NAMESPACE, '') }));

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
    assert.match(manifest.content_security_policy.extension_pages, /default-src 'none'.*connect-src 'none'/);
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
