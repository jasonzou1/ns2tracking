import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fetchAll, isSettled } from '../src/core/cache/fetch-all.js';
import { openDepot } from '../src/images/depot.js';
import { openMotions } from '../src/images/motions.js';
import { npcFile } from './motion-files.js';

const HOST = 'https://prd-game-a-granbluefantasy.akamaized.net';
const NPC = 'npc_3040000000_01';

/** 和数据库里的一张表用法一样。 */
function fakeTable(entries = []) {
  const rows = new Map(entries);
  const sorted = () => [...rows].sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    rows,
    keys: async () => sorted().map(([key]) => key),
    entries: async () => sorted(),
    get: async (key) => rows.get(key),
    put: async (more) => more.forEach(([key, value]) => rows.set(key, structuredClone(value))),
    clear: async () => rows.clear(),
  };
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 1, 2]);

/** 假的文件服务器。 @type {Record<string, string|Uint8Array>} */
let files = {};
let asked = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  files = {};
  asked = [];
  globalThis.fetch = async (address, options) => {
    asked.push({ address, options });
    const body = files[address.slice(HOST.length)];
    return body === undefined ? new Response('not found', { status: 404 }) : new Response(body, { status: 200 });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
const paths = () => asked.map(({ address }) => address.slice(HOST.length));

async function open({ motions: rows = [], absent = [] } = {}) {
  const tables = { motions: fakeTable(rows), sheets: fakeTable(), absent: fakeTable(absent) };
  const motions = await openMotions(tables);
  const images = new Map();
  const depot = await openDepot({ images: { has: (key) => images.has(key), put: async (key, blob) => void images.set(key, blob) }, motions, absent: tables.absent });
  return { tables, motions, images, depot };
}

describe('战斗动画存在本机', () => {
  const found = (source, version = 1_700_000_000, name = NPC) => ({ motion: { name, version }, source });

  it('压缩着存，拿出来还是原文；0.9.1 以前没压缩的照样能读', async () => {
    const source = npcFile(NPC);
    const { tables, motions } = await open({ motions: [['npc_3040000001_01', { source: npcFile('npc_3040000001_01'), version: 1 }]] });
    assert.deepEqual(await motions.keep([found(source)]), { saved: 1, unsaved: 0 });
    const stored = tables.motions.rows.get(NPC);
    assert.deepEqual([Object.keys(stored).sort(), stored.packed.length < source.length / 3], [['packed', 'version'], true]);
    for (const name of [NPC, 'npc_3040000001_01']) assert.deepEqual((await motions.open(name)).pictures.toSorted(), [`${name}_a`, `${name}_b`]);
    assert.equal(await motions.open('npc_3040000002_01'), null);
  });

  it('同一个动画留新的；一样的不用再存', async () => {
    const { motions } = await open();
    await motions.keep([found(npcFile(NPC), 0)]);
    assert.equal((await motions.keep([found(npcFile(NPC), 5)])).saved, 0, '内容一样');
    assert.equal((await motions.keep([found(npcFile(NPC, { isNew: true }), 5)])).saved, 1, '导入的比下载的新');
    assert.equal((await motions.keep([found(npcFile(NPC), 4)])).saved, 0, '更旧的');
  });

  it('记着用哪些动作图，换了内容跟着换；读不懂的当作没有', async () => {
    const { motions, tables } = await open({ motions: [['npc_3040000001_01', { source: npcFile('npc_3040000001_01'), version: 1 }]] });
    await motions.keep([found(npcFile(NPC)), found('坏的', 0, 'npc_3040000002_01')]);
    assert.deepEqual(motions.sheetsOf(NPC).toSorted(), [`${NPC}_a`, `${NPC}_b`]);
    assert.deepEqual(motions.sheetsOf('npc_3040000002_01'), []);
    assert.equal(motions.sheetsOf('npc_3040000001_01'), null, '以前存的还没看过');
    assert.equal((await motions.readSheets('npc_3040000001_01')).length, 2);
    assert.deepEqual([...tables.sheets.rows.keys()].toSorted(), [NPC, 'npc_3040000001_01', 'npc_3040000002_01']);
    await motions.refresh();
    assert.equal(motions.sheetsOf('npc_3040000001_01').length, 2);
    await motions.clear();
    assert.deepEqual([motions.names.size, motions.sheetsOf(NPC), tables.sheets.rows.size], [0, null, 0]);
  });
});

describe('本地缓存库', () => {
  const body = { type: 'motion', names: [NPC] };

  it('脚本和动作图放进平常用的两张表，地址对得上', async () => {
    files = { [`/assets/js/cjs/${NPC}.js`]: npcFile(NPC), [`/assets/img/sp/cjs/${NPC}_a.png`]: PNG, [`/assets/img/sp/cjs/${NPC}_b.jpg`]: JPG };
    const { depot, images, motions } = await open();
    const result = await fetchAll([body], depot, { parallel: 1 });
    assert.deepEqual([result.reason, result.files, isSettled(body, depot)], ['finished', 3, true]);
    assert.ok((await motions.open(NPC)).pictures.length === 2);
    assert.deepEqual([...images].map(([key, { type }]) => [key, type]), [[`atlas//${NPC}_a`, 'image/png'], [`atlas//${NPC}_b`, 'image/jpeg']]);
    assert.deepEqual(paths(), [`/assets/js/cjs/${NPC}.js`, `/assets/img/sp/cjs/${NPC}_a.png`, `/assets/img/sp/cjs/${NPC}_b.png`, `/assets/img/sp/cjs/${NPC}_b.jpg`], '动作图找不到 png 时试一次 jpg');
  });

  it('不带账号，不留在浏览器的缓存里，只读不改', async () => {
    const { depot } = await open();
    await depot.get('picture', 'npc/s/3040000000_01', new AbortController().signal);
    const [{ address, options }] = asked;
    assert.equal(address, `${HOST}/assets/img/sp/assets/npc/s/3040000000_01.jpg`);
    assert.deepEqual([options.method, options.body, options.headers, options.credentials, options.cache, options.redirect], [undefined, undefined, undefined, 'omit', 'no-store', 'error']);
  });

  it('皮肤的图多一层文件夹，存的时候没有这一层', async () => {
    files = { '/assets/img/sp/assets/npc/s/skin/3710178000_01_s1.jpg': JPG };
    const { depot, images } = await open();
    const skin = { type: 'picture', names: ['npc/s/skin/3710178000_01_s1'] };
    await fetchAll([skin], depot);
    assert.deepEqual([...images.keys()], ['npc/s/3710178000_01_s1']);
    assert.equal(isSettled(skin, depot), true);
  });

  it('服务器上没有的记一个月', async () => {
    const day = 24 * 60 * 60 * 1000;
    const { depot, tables } = await open({ absent: [['picture npc/s/1', Date.now() - day], ['picture npc/s/2', Date.now() - 40 * day]] });
    assert.deepEqual(['1', '2'].map((name) => depot.lacks('picture', `npc/s/${name}`)), [true, false]);
    await fetchAll([{ type: 'picture', names: ['npc/s/2'] }], depot);
    assert.equal(depot.lacks('picture', 'npc/s/2'), true);
    assert.ok(tables.absent.rows.get('picture npc/s/2') > Date.now() - day);
  });

  it('给的是网页不是素材，不存', async () => {
    files = { [`/assets/js/cjs/${NPC}.js`]: '<html>请先登录</html>', '/assets/img/sp/assets/npc/s/3040000000_01.jpg': '<html>' };
    const { depot, images, motions } = await open();
    const result = await fetchAll([body, { type: 'picture', names: ['npc/s/3040000000_01'] }], depot);
    assert.deepEqual([result.files, result.failed, images.size, motions.names.size], [0, 2, 0, 0]);
  });
});
