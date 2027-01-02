import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fetchAll, isSettled } from '../src/core/cache/fetch-all.js';

/**
 * 假的服务器和存放处。
 * @param {Record<string, string[]|number|true>} server 动画的名字 → 用哪些动作图；图片的键 → true；写数字的是服务器回的状态
 */
function pretend(server, { stored = {}, lacking = [], keep = () => {} } = {}) {
  const have = new Map(Object.entries(stored));
  const absent = new Set(lacking);
  const asked = [];
  let [running, most] = [0, 0];
  const depot = {
    asked,
    have,
    absent,
    get most() {
      return most;
    },
    has: (type, name) => have.has(name),
    lacks: (type, name) => absent.has(name),
    sheetsOf: (name) => (Array.isArray(have.get(name)) ? have.get(name) : null),
    readSheets: async (name) => (have.set(name, server[name] ?? []), have.get(name)),
    async get(type, name, signal) {
      asked.push(name);
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      if (signal.aborted) throw new Error('aborted');
      const found = typeof server[name] === 'function' ? server[name]() : server[name];
      if (found === 'broken') return { status: 200 };
      if (found === 'offline') throw new TypeError('Failed to fetch');
      if (found === undefined) return { status: 404 };
      return typeof found === 'number' ? { status: found } : { status: 200, content: found, size: 10 };
    },
    async keep(type, name, content) {
      await keep(name);
      have.set(name, content);
    },
    miss: async (type, name) => void absent.add(name),
  };
  return depot;
}
const motion = (...names) => ({ type: 'motion', names });
const picture = (...names) => ({ type: 'picture', names });
const quick = { pauses: [1, 1], parallel: 2 };

describe('下载缺的文件', () => {
  it('动画连着动作图一起下，已经有的跳过', async () => {
    const depot = pretend({ npc_3040000000_01: ['npc_3040000000_01_a', 'npc_3040000000_01_b'], 'atlas//npc_3040000000_01_a': true, 'atlas//npc_3040000000_01_b': true, 'npc/s/1': true }, { stored: { 'atlas//npc_3040000000_01_a': true } });
    const wants = [motion('npc_3040000000_01'), picture('npc/s/1')];
    assert.deepEqual(wants.map((want) => isSettled(want, depot)), [false, false]);
    const seen = [];
    const result = await fetchAll(wants, depot, { ...quick, onProgress: (progress) => seen.push(progress.done) });
    assert.deepEqual(result, { total: 2, done: 2, files: 3, bytes: 30, absent: 0, failed: 0, isWaiting: false, reason: 'finished', detail: '' });
    assert.deepEqual(depot.asked.toSorted(), ['atlas//npc_3040000000_01_b', 'npc/s/1', 'npc_3040000000_01']);
    assert.deepEqual(seen, [1, 2]);
    assert.deepEqual(wants.map((want) => isSettled(want, depot)), [true, true]);
    depot.asked.length = 0;
    assert.equal((await fetchAll(wants, depot, quick)).files, 0);
    assert.deepEqual(depot.asked, [], '第二次一个也不用要');
  });

  it('排在前面的服务器上没有，再试后面的；没有的记下来，下次不再问', async () => {
    const depot = pretend({ pld_sw_1_01: ['pld_sw_1_01'], 'atlas//pld_sw_1_01': true });
    const want = motion('pld_sp_1_01', 'pld_sw_1_01');
    const result = await fetchAll([want], depot, quick);
    assert.deepEqual([result.files, result.absent, [...depot.absent], isSettled(want, depot)], [2, 1, ['pld_sp_1_01'], true]);
    const nothing = picture('npc/s/404');
    await fetchAll([nothing], depot, quick);
    assert.equal(isSettled(nothing, depot), true, '都没有的也算看过了');
    depot.asked.length = 0;
    await fetchAll([want, nothing], depot, quick);
    assert.deepEqual(depot.asked, []);
  });

  it('自己的动作图少一张就换下一个；手上的武器、盾牌没有不要紧', async () => {
    const server = { npc_3040000000_02: ['npc_3040000000_02'], npc_3040000000_01: ['npc_3040000000_01'], 'atlas//npc_3040000000_01': true, pld_sw_1_01: ['pld_sw_1_01', 'weapon', 'shield'], 'atlas//pld_sw_1_01': true, 'atlas//1040000000': true };
    const depot = pretend(server);
    await fetchAll([motion('npc_3040000000_02', 'npc_3040000000_01'), { ...motion('pld_sw_1_01', 'pld_sw_0_01'), weapon: '1040000000' }], depot, quick);
    assert.ok(depot.has('motion', 'npc_3040000000_01'));
    assert.equal(isSettled(motion('npc_3040000000_02', 'npc_3040000000_01'), depot), true);
    assert.equal(isSettled(motion('npc_3040000000_02', 'npc_3040000000_03'), depot), false, '前一个放不了，后一个还没问过');
    assert.ok(depot.has('picture', 'atlas//1040000000'));
    assert.ok(!depot.asked.includes('pld_sw_0_01'), '盾牌没有也算齐了');
    const unarmed = pretend(server);
    await fetchAll([motion('pld_sw_1_01')], unarmed, quick);
    assert.ok(!unarmed.asked.includes('atlas//1040000000'), '不知道拿哪把武器就不要');
  });

  it('两样东西用同一个文件时只要一次，同时要的不超过规定的个数', async () => {
    const server = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`npc/s/${i}`, true]));
    const depot = pretend({ ...server, phit_sw_0001: ['phit_sw_0001'], 'atlas//phit_sw_0001': true });
    await fetchAll([motion('phit_sw_0001'), motion('phit_sw_0001'), ...Object.keys(server).map((key) => picture(key))], depot, { ...quick, parallel: 3 });
    assert.equal(depot.asked.filter((name) => name === 'phit_sw_0001').length, 1);
    assert.equal(depot.most, 3);
  });

  it('以前导入的动画还没看过用哪些动作图，看一遍再补缺的', async () => {
    const depot = pretend({ enemy_7300000: ['enemy_7300000'], 'sheet//7300000': true }, { stored: { enemy_7300000: true } });
    const want = motion('enemy_7300000');
    assert.equal(isSettled(want, depot), false);
    const result = await fetchAll([want], depot, quick);
    assert.deepEqual([result.files, depot.asked, isSettled(want, depot)], [1, ['sheet//7300000'], true]);
  });
});

describe('下载到一半停下来', () => {
  const many = Array.from({ length: 30 }, (_, i) => picture(`npc/s/${i}`));
  const full = Object.fromEntries(many.map(({ names: [name] }) => [name, true]));

  it('服务器不让下了，马上停，不再试', async () => {
    for (const status of [403, 429]) {
      const depot = pretend({ ...full, 'npc/s/4': status });
      const result = await fetchAll(many, depot, { ...quick, parallel: 1 });
      assert.deepEqual([result.reason, result.detail, result.files, depot.asked.length], ['refused', String(status), 4, 5]);
    }
  });

  it('连不上、服务器出错，等一下再试几次，好了就接着下', async () => {
    let tries = 0;
    const flaky = pretend({ ...full, 'npc/s/1': () => ((tries += 1) < 3 ? (tries === 1 ? 'offline' : 503) : true) });
    assert.deepEqual([(await fetchAll(many, flaky, quick)).reason, tries], ['finished', 3]);
    const offline = await fetchAll(many, pretend({ ...full, 'npc/s/1': 'offline' }), quick);
    const broken = await fetchAll(many, pretend({ ...full, 'npc/s/1': 502 }), quick);
    assert.deepEqual([offline.reason, broken.reason, broken.detail], ['offline', 'refused', '502']);
  });

  it('玩家按了停止，正在下的也停；接着下不会从头来', async () => {
    const control = new AbortController();
    const depot = pretend(full);
    const result = await fetchAll(many, depot, { ...quick, signal: control.signal, onProgress: ({ done }) => done === 10 && control.abort() });
    assert.equal(result.reason, 'stopped');
    assert.ok(result.done >= 10 && result.done < 14, String(result.done));
    const rest = await fetchAll(many, depot, quick);
    assert.deepEqual([rest.reason, rest.files + result.files, depot.have.size], ['finished', 30, 30]);
    assert.equal((await fetchAll(many, depot, { ...quick, signal: control.signal })).reason, 'stopped', '已经停了的不会再开始');
  });

  it('等着重试的时候按停止，不用等完', async () => {
    const control = new AbortController();
    setTimeout(() => control.abort(), 5);
    const started = performance.now();
    const result = await fetchAll([picture('npc/s/1')], pretend({ 'npc/s/1': 'offline' }), { pauses: [60_000], signal: control.signal });
    assert.equal(result.reason, 'stopped');
    assert.ok(performance.now() - started < 5_000);
  });

  it('硬盘满了停下来；偶尔一个存不进去不要紧，连着存不进去才停', async () => {
    const fail = (name) => Object.assign(new Error('no'), { name });
    const disk = pretend(full, { keep: (name) => { if (name === 'npc/s/6') throw fail('QuotaExceededError'); } });
    assert.equal((await fetchAll(many, disk, { ...quick, parallel: 1 })).reason, 'full');
    const once = pretend(full, { keep: (name) => { if (name === 'npc/s/6') throw fail('UnknownError'); } });
    const result = await fetchAll(many, once, quick);
    assert.deepEqual([result.reason, result.files, result.failed, once.lacks('picture', 'npc/s/6')], ['finished', 29, 1, false]);
    const never = await fetchAll(many, pretend(full, { keep: () => { throw fail('UnknownError'); } }), quick);
    assert.deepEqual([never.reason, never.detail, never.files], ['unsaved', 'UnknownError，no', 0]);
  });

  it('给的内容不对：一两个跳过，下次再试；连着不对就停，不当作服务器上没有', async () => {
    const once = pretend({ ...full, 'npc/s/3': 'broken' });
    const result = await fetchAll(many, once, quick);
    assert.deepEqual([result.reason, result.files, result.failed, result.absent, isSettled(many[3], once)], ['finished', 29, 1, 0, false]);
    const portal = pretend(Object.fromEntries(Object.keys(full).map((key) => [key, 'broken'])));
    const stopped = await fetchAll(many, portal, quick);
    assert.deepEqual([stopped.reason, stopped.files, portal.absent.size], ['broken', 0, 0]);
    assert.ok(portal.asked.length < 12, String(portal.asked.length));
  });

  it('等着再试的时候说一声，好了就收回', async () => {
    let tries = 0;
    const seen = [];
    await fetchAll([picture('npc/s/1'), picture('npc/s/2')], pretend({ 'npc/s/1': () => ((tries += 1) < 2 ? 'offline' : true), 'npc/s/2': true }), { ...quick, parallel: 1, onProgress: ({ done, isWaiting }) => seen.push([done, isWaiting]) });
    assert.deepEqual(seen, [[0, true], [1, false], [2, false]]);
  });
});
