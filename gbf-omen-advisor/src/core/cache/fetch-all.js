/**
 * 把缺的文件一个一个下载下来存好。这里只管先后、重试、什么时候停；怎么联网、怎么存由外面给。
 *
 * 已经有的跳过，所以随时可以停，下次从头再来一遍就会接着下。服务器不让下了就马上停，不换别的办法再试。
 */
import { keyOfSheet } from '../motion/sheets.js';
import { isMotionName } from './motion-key.js';
import { isFull } from './save.js';

/** 同时要这么多个，和看网页差不多。 */
const PARALLEL = 4;
/** 连不上、服务器出错时，等这么久再试，都不行就停。 */
const PAUSES_MS = [2_000, 8_000, 20_000, 60_000, 120_000];
/** 连着这么多个不行，就不是某一个文件的问题了。 */
const MOST_FAILED = 8;

const [OK, NOT_FOUND, SERVER_ERROR] = [200, 404, 500];

/**
 * @typedef {'motion'|'picture'} Type
 * @typedef {{status: number, content?: any, size?: number}} Answer status 是 200 但没有 content 的，是内容不对
 *
 * @typedef {object} Depot 本机的存放处
 * @property {(type: Type, name: string) => boolean} has
 * @property {(type: Type, name: string) => boolean} lacks      问过，服务器上没有
 * @property {(name: string) => string[]|null} sheetsOf         本机有的动画用哪些动作图，还没看过是 null
 * @property {(name: string) => Promise<string[]>} readSheets   看一遍记下来
 * @property {(type: Type, name: string, signal: AbortSignal) => Promise<Answer>} get 连不上时抛出错误
 * @property {(type: Type, name: string, content: any) => Promise<void>} keep
 * @property {(type: Type, name: string) => Promise<void>} miss 记下服务器上没有
 *
 * @typedef {object} Progress
 * @property {number} total  一共几样
 * @property {number} done   看过几样
 * @property {number} files  新下载了几个文件
 * @property {number} bytes
 * @property {number} absent 服务器上没有的
 * @property {number} failed 内容不对、没存进去的，下次会再试
 * @property {boolean} isWaiting 连不上，正等着再试
 *
 * @typedef {'finished'|'stopped'|'refused'|'offline'|'broken'|'full'|'unsaved'} Reason 为什么停：
 *   都看完了；玩家停的；服务器不让下；连不上；给的内容不对；硬盘满了；存不进去
 * @typedef {Progress & {reason: Reason, detail: string}} Result
 */

/** 停下来，不再往下做。 */
class Halt extends Error {
  /** @param {Reason} reason @param {string} [detail] */
  constructor(reason, detail = '') {
    super(detail || reason);
    this.reason = reason;
    this.detail = detail;
  }
}
const wordsOf = (error) => [error?.name, error?.message].filter(Boolean).join('，');

/** 动画自己的动作图，少一张就缺胳膊少腿；武器、盾牌没有也能放。 */
const isNeeded = (sheet) => isMotionName(sheet);

/**
 * 一样东西已经齐了没有：排在前面的已经有了，或者服务器上没有、后面的有。都没有的也不用再要。
 * @param {import('./wants.js').Want} want @param {Depot} depot
 */
export function isSettled({ type, names, weapon }, depot) {
  for (const name of names) {
    if (depot.lacks(type, name)) continue;
    if (!depot.has(type, name)) return false;
    if (type === 'picture') return true;
    const sheets = depot.sheetsOf(name);
    if (!sheets) return false;
    const keys = sheets.map((sheet) => ({ sheet, key: keyOfSheet(sheet, weapon) })).filter(({ key }) => key);
    if (!keys.every(({ key }) => depot.has('picture', key) || depot.lacks('picture', key))) return false;
    // 自己的动作图服务器上也没有，这个放不了，看下一个。
    if (keys.every(({ sheet, key }) => !isNeeded(sheet) || depot.has('picture', key))) return true;
  }
  return true;
}

const rest = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * @param {import('./wants.js').Want[]} wants
 * @param {Depot} depot
 * @param {{signal?: AbortSignal, onProgress?: (progress: Progress) => void, parallel?: number, pauses?: number[]}} [options]
 * @returns {Promise<Result>}
 */
export async function fetchAll(wants, depot, { signal, onProgress = () => {}, parallel = PARALLEL, pauses = PAUSES_MS } = {}) {
  const progress = { total: wants.length, done: 0, files: 0, bytes: 0, absent: 0, failed: 0, isWaiting: false };
  const report = () => onProgress({ ...progress });
  const control = new AbortController();
  const stop = () => control.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  let failedInARow = 0;

  /** 一两个不行跳过，连着不行就停。 */
  function fail(reason, detail = '') {
    progress.failed += 1;
    failedInARow += 1;
    if (failedInARow >= MOST_FAILED) throw new Halt(reason, detail);
    return false;
  }

  /** @returns {Promise<Answer>} 有，或者没有；别的情况都停下来 */
  async function ask(type, name) {
    for (let tries = 0; ; tries += 1) {
      /** @type {Answer} */
      let answer;
      try {
        answer = await depot.get(type, name, control.signal);
      } catch {
        answer = { status: 0 };
      }
      if (control.signal.aborted) throw new Halt('stopped');
      const { status } = answer;
      if (status === OK || status === NOT_FOUND) {
        progress.isWaiting = false;
        return answer;
      }
      const isOffline = status === 0;
      if (!isOffline && status < SERVER_ERROR) throw new Halt('refused', String(status));
      if (tries >= pauses.length) throw isOffline ? new Halt('offline') : new Halt('refused', String(status));
      progress.isWaiting = true;
      report();
      await rest(pauses[tries], control.signal);
      if (control.signal.aborted) throw new Halt('stopped');
    }
  }

  async function download(type, name) {
    const { status, content, size = 0 } = await ask(type, name);
    if (status === NOT_FOUND) {
      progress.absent += 1;
      await depot.miss(type, name);
      return false;
    }
    if (!content) return fail('broken');
    try {
      await depot.keep(type, name, content);
    } catch (error) {
      if (isFull(error)) throw new Halt('full');
      return fail('unsaved', wordsOf(error));
    }
    failedInARow = 0;
    progress.files += 1;
    progress.bytes += size;
    return true;
  }

  /** 正在下载的，别的也要时一起等。 @type {Map<string, Promise<boolean>>} */
  const busy = new Map();
  function obtain(type, name) {
    if (depot.has(type, name)) return true;
    if (depot.lacks(type, name)) return false;
    const key = `${type} ${name}`;
    if (!busy.has(key)) busy.set(key, download(type, name).finally(() => busy.delete(key)));
    return busy.get(key);
  }

  /** @returns {Promise<boolean>} 脚本和动作图都齐了 */
  async function obtainMotion(name, weapon) {
    if (!(await obtain('motion', name))) return false;
    const sheets = depot.sheetsOf(name) ?? (await depot.readSheets(name));
    let isWhole = true;
    for (const sheet of sheets) {
      const key = keyOfSheet(sheet, weapon);
      const isFound = Boolean(key) && (await obtain('picture', key));
      if (!isFound && isNeeded(sheet)) isWhole = false;
    }
    return isWhole;
  }

  let next = 0;
  async function work() {
    while (next < wants.length) {
      if (control.signal.aborted) throw new Halt('stopped');
      const want = wants[next];
      next += 1;
      if (!isSettled(want, depot)) {
        for (const name of want.names) if (await (want.type === 'motion' ? obtainMotion(name, want.weapon) : obtain('picture', name))) break;
      }
      progress.done += 1;
      report();
    }
  }

  /** 一个停了，别的也跟着停；记下最先停的原因。 @type {Halt|null} */
  let halted = null;
  await Promise.all(
    Array.from({ length: parallel }, () =>
      work().catch((error) => {
        halted ??= error instanceof Halt ? error : new Halt('unsaved', wordsOf(error));
        stop();
      }),
    ),
  );
  signal?.removeEventListener('abort', stop);
  return { ...progress, isWaiting: false, reason: halted?.reason ?? 'finished', detail: halted?.detail ?? '' };
}
