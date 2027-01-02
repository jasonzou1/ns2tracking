/**
 * 缓存样本由真实的 Chrome 159 访问一个假的游戏页面写出来，四种都有：
 * 一项一个文件、块文件、SQLite，以及浏览器还开着、数据一半在日志里的 SQLite。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { brotliCompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { cacheFolderOf, describeProgress, describeResult } from '../src/core/cache/guide.js';
import { imageKeyOf, imageTypeOf, pathOf, sheetKey } from '../src/core/cache/image-key.js';
import { motionOf } from '../src/core/cache/motion-key.js';
import { findGameFiles } from '../src/core/cache/read-cache.js';
import { describeFailure, saveEach } from '../src/core/cache/save.js';
import { createRandom } from '../src/core/damage/simulate.js';

/** 下面「动画的脚本」那一份，事先压好，旧的 Node 没有 Zstandard。 */
const ZSTD_SCRIPT = 'KLUv/SBgRQIAkgMNEbA9f0uOd4SMyZmVtPBMPhwPxF8B15IMfsnANq7wM6jXb52U+iv2V6LOUda3BWsPC4snBAYASRVAVV7OBljc1RTAGsoT';

const { expected, caches } = JSON.parse(gunzipSync(readFileSync(new URL('cache-samples.json.gz', import.meta.url))));
const toFiles = (cache) => Object.entries(cache).map(([path, content]) => ({ path, blob: new Blob([Buffer.from(content, 'base64')]) }));

async function collect(files, onProgress) {
  const found = [];
  for await (const { image, blob } of findGameFiles(files, onProgress)) {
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
    assert.equal(at('assets/img/sp/quest/scene/character/body/3040036000_02.png').key, 'body//3040036000_02');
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
    assert.equal(imageKeyOf(''), null);
  });

  it('动作图靠名字认，不管是哪个网站的', () => {
    const keyOf = (address) => imageKeyOf(address)?.key;
    assert.equal(keyOf('x://game.granbluefantasy.jp/assets/img/sp/cjs/npc_3040036000_01_a.png'), 'atlas//npc_3040036000_01_a');
    assert.equal(keyOf('x://files.example.com/gbf/a/ab/Npc_3040036000_01.png?2023'), 'atlas//npc_3040036000_01', '维基会把第一个字母变成大写');
    assert.equal(keyOf('x://example.com/img/cjs/enemy_7300553_b.png'), 'sheet//7300553_b');
    assert.equal(keyOf('nsp_3040036000_02_s2_a.png'), 'atlas//nsp_3040036000_02_s2_a', '单独存下来的');
    assert.equal(keyOf('x://game.granbluefantasy.jp/assets/img/sp/cjs/1040016800_1.png'), 'atlas//1040016800_1', '主角手里的武器');
    assert.equal(keyOf('x://example.com/thumb/300px-Npc_3040036000_01.png'), undefined, '缩小过的拼不起来');
    for (const name of ['npc_3040036000_01_a', 'enemy_7300553', '1040016800_1']) assert.equal(pathOf(sheetKey(name)), `cjs/${name}.png`);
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

describe('认动画', () => {
  const nameOf = (address) => motionOf(address)?.name;

  it('从地址认出名字和版本', () => {
    assert.deepEqual(motionOf('x://prd-game-a-granbluefantasy.akamaized.net/assets/1735545600/js/cjs/npc_3040036000_01.js'), { name: 'npc_3040036000_01', version: 1_735_545_600 });
    assert.deepEqual(motionOf('x://example.com/js/cjs/Enemy_7300553.js?version=1735545600'), { name: 'enemy_7300553', version: 0 });
    assert.equal(nameOf('cache\\gbf\\js\\cjs\\nsp_3040036000_02_s2.js'), 'nsp_3040036000_02_s2');
  });

  it('人物、奥义、敌人、命中、技能、召唤都认得，别的脚本不要', () => {
    for (const name of ['npc_3040036000_01_f1', 'kks_sw_1_01', 'nsp_3040036000_02_s3_b', 'sp_1040016800_1_s2', 'sp_ax_01210001', 'mu1_gu_0_01', 'npc_3890005141_0_01', 'phit_3040257000', 'phit_3040088000_st2_f1', 'phit_racer', 'summon_2010002000', 'summon_2040428000_attack', 'enemy_9102383', 'esp_9102383_08_all', 'ehit_7300553', 'phit_3040036000_02', 'phit_sw_0001', 'ab_3040036000_02', 'ab_all_2040433000_01_hit11', 'ab_enemy_action', 'summon_2040417000_01_attack', 'raid_effect_buff', 'burst_001'])
      assert.equal(nameOf(`x://a.b/js/cjs/${name}.js`), name);
    for (const path of ['js/model/manifest/npc_3040036000_01.js', 'js/cjs/npc_3040036000_01.png', 'js/lib/raid/motion.js', 'js/jquery.js', 'js/cjs/', ''])
      assert.equal(nameOf(`x://a.b/${path}`), undefined, path);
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
    const textOf = (progress) => describeResult({ seen: 0, found: 0, motions: 0, saved: 0, savedMotions: 0, broken: 0, ...progress }).text;
    assert.equal(describeProgress({ seen: 120, found: 8, motions: 0 }), '看过 120 项，找到 8 张图……');
    assert.equal(describeProgress({ seen: 120, found: 8, motions: 3 }), '看过 120 项，找到 8 张图、3 个动画……');
    assert.equal(textOf({ seen: 900, found: 60, saved: 50 }), '导入好了：找到 60 张图，新存了 50 张图。');
    assert.equal(textOf({ seen: 900, found: 60, motions: 9, savedMotions: 9 }), '导入好了：找到 60 张图、9 个动画，新存了 0 张图、9 个动画。');
    assert.match(textOf({ seen: 900, found: 60, saved: 50, broken: 2 }), /新存了 50 张图，2 处读不出来/);
    assert.match(textOf({ seen: 900, found: 60 }), /以前导入过/);
    assert.match(textOf({ seen: 900 }), /没有游戏的图/);
    assert.match(textOf({}), /没有浏览器的缓存/);
  });

  it('读不出来的比找到的还多，多半是文件被占用', () => {
    const isLocked = (found, broken, motions = 0) => describeResult({ seen: 900, found, motions, saved: found, savedMotions: motions, broken }).isLocked;
    assert.deepEqual([isLocked(0, 3), isLocked(60, 3), isLocked(0, 0), isLocked(0, 3, 5)], [true, false, false, false]);
  });
});

describe('存进数据库', () => {
  const entries = ['甲', '乙', '丙'].map((key) => [key, 1]);
  /** 一个要么全部存好、要么一个都不存的表。 @param {(key: string) => Error|undefined} faultOf */
  const tableWith = (faultOf) => {
    const stored = [];
    return {
      stored,
      async put(batch) {
        for (const [key] of batch) if (faultOf(key)) throw faultOf(key);
        stored.push(...batch.map(([key]) => key));
      },
    };
  };
  const broken = new DOMException('Failed to write blobs (IOError)', 'DataError');
  const full = new DOMException('', 'QuotaExceededError');

  it('一批里有一个存不进去，只丢掉那一个', async () => {
    const { stored, put } = tableWith((key) => (key === '乙' ? broken : undefined));
    assert.deepEqual(await saveEach(entries, put), new Set(['乙']));
    assert.deepEqual(stored, ['甲', '丙']);
    assert.deepEqual(await saveEach([], put), new Set());
  });

  it('碰巧失败一次的，再试一次就存好了', async () => {
    let times = 0;
    const { stored, put } = tableWith(() => ((times += 1) === 1 ? broken : undefined));
    assert.deepEqual(await saveEach(entries.slice(0, 1), put), new Set());
    assert.deepEqual(stored, ['甲']);
  });

  it('一个都存不进去、硬盘满了：停下来，说清楚为什么、前面的还在不在', async () => {
    await assert.rejects(saveEach(entries, tableWith(() => broken).put), broken);
    const { stored, put } = tableWith(() => full);
    await assert.rejects(saveEach(entries, put), full);
    assert.deepEqual(stored, []);
    assert.equal(describeFailure(full, 50), '硬盘空间不够，存不下了。已经存好的 50 个照样能用。空出一些地方，再导入一次会接着存。');
    assert.match(describeFailure(broken, 0), /^没能导完：DataError，Failed to write blobs \(IOError\)。把浏览器完全关掉/);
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
      assert.deepEqual(progress, { seen: Object.keys(expected).length + 2, found: 5, motions: 0, broken: 0 }, '多看的两项是游戏页面和它的图标');
    });
  }

  it('几份缓存、散着的图片放在一起也能读', async () => {
    const other = toFiles(caches.blockfile).map((file) => ({ ...file, path: `Profile 1/${file.path}` }));
    const loose = { path: '图片/3040999000_01.jpg', blob: new Blob([Buffer.from(wanted[0].content, 'base64')]) };
    const found = await collect([...toFiles(caches.simple), ...toFiles(caches.sql), ...other, loose]);
    assert.equal(found.length, 5 * 3 + 1);
    assert.ok(found.some(({ key }) => key === 'npc//3040999000_01'));
  });

  const script = '!function(a,b,c){}(lib=lib||{},images=images||{},createjs=createjs||{});var lib,images,createjs;';

  it('找到的图已经读进内存，原来的缓存文件后来被浏览器删掉也不影响存', async () => {
    const content = Buffer.from(wanted[0].content, 'base64');
    let isGone = false;
    /** 硬盘上的一个文件：只有去读的时候才碰得到内容，删掉之后就读不了了。 */
    const onDisk = (bytes) => ({
      size: bytes.length,
      slice: (from, to) => onDisk(bytes.subarray(from, to)),
      async arrayBuffer() {
        if (isGone) throw new Error('文件不见了');
        return new Uint8Array(bytes).buffer;
      },
    });
    const files = [1, 2].map((number) => ({ path: `img/sp/assets/npc/s/304000${number}000_01.jpg`, blob: onDisk(content) }));
    const found = findGameFiles(files);
    const { value } = await found.next();
    isGone = true;
    assert.deepEqual(Buffer.from(await value.blob.arrayBuffer()), content);
    assert.equal((await found.next()).done, true, '后面那张读不到，跳过，不出错');
  });

  it('缓存工具的文件夹：照地址一层层放，旁边的说明文件不看', async () => {
    const picture = Buffer.from(wanted[0].content, 'base64');
    const files = {
      'img/sp/assets/npc/s/3040036000_01.jpg': picture,
      'img/sp/cjs/npc_3040036000_01.png': picture,
      'img/sp/ui/common/button.png': picture,
      '1780000000/js/cjs/npc_3040036000_01.js': gzipSync(script),
      '1790000000/js/cjs/npc_3040036000_01.js': script,
      '1790000000/js/model/manifest/npc_3040036000_01.js': 'define([])',
      'sound/voice/3040036000_v_001.mp3': '声音',
    };
    const found = [];
    let progress;
    for await (const { motion, source, image } of findGameFiles(
      Object.entries(files).flatMap(([path, content]) => [
        { path: `acgpower/cache/gbf/https/assets/${path}`, blob: new Blob([content]) },
        { path: `acgpower/cache/gbf/https/assets/${path}.ext`, blob: new Blob(['{"ETag":"1"}']) },
      ]),
      (now) => (progress = now),
    ))
      found.push(motion ? `${motion.name} ${motion.version} ${source === script}` : image.key);
    assert.deepEqual(found.sort(), ['atlas//npc_3040036000_01', 'npc/s/3040036000_01', 'npc_3040036000_01 1780000000 true', 'npc_3040036000_01 1790000000 true']);
    assert.deepEqual(progress, { seen: 6, found: 2, motions: 2, broken: 0 });
  });

  it('动画的脚本：压缩过的解开，没压缩的照读，不是动画的不要', async () => {
    const files = {
      'cjs/npc_3040036000_01.js': script,
      'cjs/npc_3040036000_02.js': gzipSync(script),
      'cjs/npc_3040036000_03.js': '<!DOCTYPE html><title>404</title>',
      'cjs/npc_3040036000_04.js': gzipSync(script).subarray(0, 30),
      'cjs/npc_3040037000_01.js': brotliCompressSync(script),
      'cjs/npc_3040037000_02.js': Buffer.from(ZSTD_SCRIPT, 'base64'),
      'cjs/npc_3040037000_04.js': Buffer.from('28b52ffd0458', 'hex'),
      'cjs/npc_3040037000_03.js': '',
      'cjs/npc_3040036000_01.png': Buffer.from(wanted[0].content, 'base64'),
    };
    const found = [];
    let progress;
    for await (const { motion, source, image } of findGameFiles(
      Object.entries(files).map(([path, content]) => ({ path, blob: new Blob([content]) })),
      (now) => (progress = now),
    ))
      found.push(motion ? [motion.name, source === script] : image.key);
    const same = (name) => [name, true];
    assert.deepEqual(found, [...['npc_3040036000_01', 'npc_3040036000_02', 'npc_3040037000_01', 'npc_3040037000_02'].map(same), 'atlas//npc_3040036000_01']);
    assert.deepEqual(progress, { seen: 9, found: 1, motions: 4, broken: 2 });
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
