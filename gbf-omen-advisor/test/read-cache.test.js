/**
 * 缓存样本由真实的 Chrome 159 访问一个假的游戏页面写出来，四种都有：
 * 一项一个文件、块文件、SQLite，以及浏览器还开着、数据一半在日志里的 SQLite。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { cacheFolderOf, describeProgress, describeResult } from '../src/core/cache/guide.js';
import { imageKeyOf, imageTypeOf } from '../src/core/cache/image-key.js';
import { findImages } from '../src/core/cache/read-cache.js';
import { createRandom } from '../src/core/damage/simulate.js';

const { expected, caches } = JSON.parse(gunzipSync(readFileSync(new URL('cache-samples.json.gz', import.meta.url))));
const toFiles = (cache) => Object.entries(cache).map(([path, content]) => ({ path, blob: new Blob([Buffer.from(content, 'base64')]) }));

async function collect(files, onProgress) {
  const found = [];
  for await (const { image, blob } of findImages(files, onProgress)) {
    found.push({ ...image, type: blob.type, content: Buffer.from(await blob.arrayBuffer()).toString('base64') });
  }
  return found.sort((a, b) => a.key.localeCompare(b.key) || b.quality - a.quality);
}

describe('认图片', () => {
  it('从地址认出种类、尺寸和编号，不管画质和语言', () => {
    const at = (path) => imageKeyOf(`x://prd-game-a1-granbluefantasy.akamaized.net/${path}`);
    assert.deepEqual(at('assets/img/sp/assets/npc/raid_normal/3040036000_01.jpg'), {
      key: 'npc/raid_normal/3040036000_01',
      kind: 'npc',
      size: 'raid_normal',
      name: '3040036000_01',
      quality: 2,
    });
    assert.equal(at('assets_en/img_low/sp/assets/npc/s/3040036000_01.jpg?1700000000').quality, 0);
    assert.equal(at('assets/img/sp/ui/icon/status/x64/status_1001.png').key, 'status/x64/1001');
    assert.equal(at('assets/img/sp/ui/icon/ability/m/1_1.png').key, 'ability/m/1_1');
    assert.equal(at('assets/img/sp/ui/icon/skill/skill_atk_6_3.png').key, 'skill//skill_atk_6_3');
    assert.equal(at('assets/img/sp/raid/bg/event_82.jpg').key, 'background//event_82');
    assert.equal(at('assets/img/sp/quest/assets/lobby/305191.png').key, 'quest/lobby/305191');
    assert.equal(at('assets/img/sp/cjs/enemy_7300553.png').key, 'sheet//7300553');
    assert.equal(at('assets/img/sp/ui/icon/weapon_skill_label/04_icon_ws_skill_damage_cap.png').key, 'total//04_icon_ws_skill_damage_cap');
    assert.equal(at('assets/img/sp/ui/icon/augment_skill/ex_skill_atk.png').key, 'augment//ex_skill_atk');
    assert.equal(at('assets/img/sp/ui/icon/bonus/1.png').key, 'bonus//1');
    assert.equal(at('assets/img/sp/assets/artifact/s/301010101.jpg').key, 'artifact/s/301010101');
    assert.equal(at('assets/img/sp/ui/icon/job/310601.png').key, 'job//310601');
  });

  it('道具连着种类记，皮肤多套的那层文件夹不算', () => {
    const keyOf = (path) => imageKeyOf(`x://prd-game-a1-granbluefantasy.akamaized.net/assets/img/sp/assets/${path}`)?.key;
    assert.equal(keyOf('item/article/s/215.jpg'), 'item/s/article/215');
    assert.equal(keyOf('item/evolution/m/215.jpg'), 'item/m/evolution/215');
    assert.equal(keyOf('item/s/215.jpg'), undefined, '不知道是哪一类道具');
    assert.equal(keyOf('npc/raid_normal/skin/3710178000_01_s1.jpg'), 'npc/raid_normal/3710178000_01_s1');
  });

  it('别的网站、用不到的图、不是图片的都不要', () => {
    assert.equal(imageKeyOf('x://example.com/assets/npc/s/3040036000_01.jpg'), null);
    assert.equal(imageKeyOf('x://game.granbluefantasy.jp/assets/img/sp/banner/a.jpg'), null);
    assert.equal(imageKeyOf('x://game.granbluefantasy.jp/assets/js/npc/s/a.js'), null);
    assert.equal(imageKeyOf('x://game.granbluefantasy.jp/assets/img/sp/cjs/npc_3040036000_01.png'), null, '我方的动作图太多，也用不上');
    assert.equal(imageKeyOf(''), null);
  });

  it('单独存下来的图靠编号认，Windows 的路径也行', () => {
    assert.equal(imageKeyOf('3040036000_01.jpg').key, 'npc//3040036000_01');
    assert.equal(imageKeyOf('1040019000.jpg').kind, 'weapon');
    assert.equal(imageKeyOf('2040003000.jpg').kind, 'summon');
    assert.equal(imageKeyOf('7300293.png').kind, 'enemy');
    assert.equal(imageKeyOf('假期照片.jpg'), null);
    assert.equal(imageKeyOf('gbf\\assets\\img\\sp\\assets\\weapon\\ls\\1040019000.jpg').key, 'weapon/ls/1040019000');
  });

  it('靠内容判断是哪种图片', () => {
    assert.equal(imageTypeOf([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg');
    assert.equal(imageTypeOf([0x52, 0x49, 0x46, 0x46]), 'image/webp');
    assert.equal(imageTypeOf([0x3c, 0x68, 0x74, 0x6d]), null);
  });
});

describe('告诉玩家去哪里找缓存', () => {
  const brands = (...names) => names.map((brand) => ({ brand }));

  it('按系统和浏览器写出位置，名单里混进来的假名字不算', () => {
    const chrome = cacheFolderOf({ platform: 'Windows', brands: brands('Not;A=Brand', 'Chromium', 'Google Chrome') });
    assert.equal(chrome.folder, String.raw`%LOCALAPPDATA%\Google\Chrome\User Data\Default\Cache\Cache_Data`);
    assert.ok(chrome.command.startsWith(`robocopy "${chrome.folder}" `), '复制的就是同一个文件夹');
    assert.equal(cacheFolderOf({ platform: 'Windows', brands: brands('Microsoft Edge', 'Not)A;Brand', 'Chromium') }).folder, String.raw`%LOCALAPPDATA%\Microsoft\Edge\User Data\Default\Cache\Cache_Data`);
    assert.equal(cacheFolderOf({ platform: 'macOS', brands: brands('Chromium', 'Google Chrome') }).folder, '~/Library/Caches/Google/Chrome/Default/Cache/Cache_Data');
    assert.equal(cacheFolderOf({ platform: 'Linux', brands: brands('Chromium') }).folder, '~/.cache/chromium/Default/Cache/Cache_Data');
  });

  it('不认得的浏览器、系统不乱说', () => {
    assert.equal(cacheFolderOf({ platform: 'Windows', brands: brands('Chromium', 'Opera') }), null);
    assert.equal(cacheFolderOf({ platform: 'Android', brands: brands('Google Chrome') }), null);
    assert.deepEqual([cacheFolderOf(), cacheFolderOf({ platform: 'constructor', brands: brands('constructor') })], [null, null]);
  });

  it('导入的结果：说清楚找到几张，不行时说可能的原因', () => {
    const textOf = (progress) => describeResult({ seen: 0, found: 0, saved: 0, broken: 0, ...progress }).text;
    assert.equal(describeProgress({ seen: 120, found: 8, saved: 5 }), '看过 120 项，找到 8 张用得到的图，新存了 5 张……');
    assert.equal(textOf({ seen: 900, found: 60, saved: 50 }), '导入好了：找到 60 张，新存了 50 张。');
    assert.match(textOf({ seen: 900, found: 60, saved: 50, broken: 2 }), /新存了 50 张，2 处读不出来/);
    assert.match(textOf({ seen: 900, found: 60 }), /以前导入过/);
    assert.match(textOf({ seen: 900 }), /没有游戏的图/);
    assert.match(textOf({}), /没有浏览器的缓存/);
  });

  it('读不出来的比找到的还多，多半是文件被占用', () => {
    const isLocked = (found, broken) => describeResult({ seen: 900, found, saved: found, broken }).isLocked;
    assert.deepEqual([isLocked(0, 3), isLocked(60, 3), isLocked(0, 0)], [true, false, false]);
  });
});

describe('读 Chrome 的缓存', () => {
  const wanted = Object.entries(expected)
    .flatMap(([url, content]) => {
      const image = imageKeyOf(`x://${url}`);
      return image ? { ...image, type: 'image/png', content } : [];
    })
    .sort((a, b) => a.key.localeCompare(b.key) || b.quality - a.quality);

  for (const [name, cache] of Object.entries(caches)) {
    it(`${name}：游戏的图片一张不少，内容完全一样，别的网站的不碰`, async () => {
      let progress;
      assert.deepEqual(await collect(toFiles(cache), (now) => (progress = now)), wanted);
      assert.equal(wanted.length, 5);
      assert.deepEqual(progress, { seen: Object.keys(expected).length + 2, found: 5, broken: 0 }, '多看的两项是游戏页面和它的图标');
    });
  }

  it('几份缓存、散着的图片放在一起也能读', async () => {
    const other = toFiles(caches.blockfile).map((file) => ({ ...file, path: `Profile 1/${file.path}` }));
    const loose = { path: '图片/3040999000_01.jpg', blob: new Blob([Buffer.from(wanted[0].content, 'base64')]) };
    const found = await collect([...toFiles(caches.simple), ...toFiles(caches.sql), ...other, loose]);
    assert.equal(found.length, 5 * 3 + 1);
    assert.ok(found.some(({ key }) => key === 'npc//3040999000_01'));
  });

  it('文件残缺时跳过读不了的部分，不会出错', async () => {
    for (const [name, cache] of Object.entries(caches)) {
      for (const keep of [0, 10, 0.3, 0.6, 0.9]) {
        const cut = toFiles(cache).map(({ path, blob }) => ({ path, blob: blob.slice(0, keep < 1 ? Math.floor(blob.size * keep) : keep) }));
        const found = await collect(cut);
        assert.ok(found.length <= 5, `${name} 留下 ${keep}`);
      }
    }
  });

  it('内容被改坏时也不会卡住，好的部分照样读出来', async () => {
    const random = createRandom(3);
    for (const [name, cache] of Object.entries(caches)) {
      for (let round = 0; round < 12; round += 1) {
        const damaged = Object.entries(cache).map(([path, content]) => {
          const bytes = Buffer.from(content, 'base64');
          for (let i = 0; i < 40; i += 1) bytes[Math.floor(random() * Math.min(bytes.length, 20_000))] = Math.floor(random() * 256);
          return { path, blob: new Blob([bytes]) };
        });
        const found = await collect(damaged);
        assert.ok(found.length <= 5, name);
      }
    }
  });
});
