/**
 * 本地缓存库的下载：这一场要用哪些、每一类有哪些、还缺多少，正在下的下到哪里了。
 * 换到练习场的别的页也接着下；整个页面关掉就停，下次接着下。
 */
import { describeDownload, describeEnd } from '../core/cache/download-guide.js';
import { isSettled } from '../core/cache/fetch-all.js';
import { sizeOf, wantsOfBattle, wantsOfGroup } from '../core/cache/wants.js';
import { openCatalog } from '../core/motion/catalog.js';
import { castOf } from '../core/practice/cast.js';
import { BOSS_IMAGES } from '../data/boss-images.js';
import { GAME_IDS } from '../data/game/ids.js';
import { askPermission, watchPermission } from '../images/server.js';
import { h } from '../panel/dom.js';
import { button } from '../panel/pages/parts.js';
import { askConsent } from './consent.js';

/** 至少隔这么久才改一次进度。 */
const REPORT_EVERY_MS = 200;
const REFUSED = '没有允许，所以什么都没有下载。';

const allIds = (table) => Object.values(table).flatMap((ids) => ids.split(' '));
const LISTED = { weapons: allIds(GAME_IDS.weapons), summons: allIds(GAME_IDS.summons), bosses: Object.values(BOSS_IMAGES) };

/**
 * @typedef {import('../core/cache/wants.js').Want} Want
 *
 * @typedef {object} Missing
 * @property {Want[]} left   还缺的
 * @property {number} bytes  大约多大
 * @property {number} bodies 缺的里面有几个是站在台上的人
 */

/** @param {object} app 见 store.js @param {() => void} onChange 开始、停下来、知道缺哪些了，要重新显示 */
export function openDownloads(app, onChange) {
  const { pictures } = app;
  const catalog = openCatalog();
  /** 本机有哪些，打开要一点时间。 @type {import('../core/cache/fetch-all.js').Depot|null} */
  let depot = null;
  /** @type {Map<string, Want[]>} */
  const groups = new Map();
  /** @type {{control: AbortController}|null} */
  let running = null;
  /** 上一次怎么停的。 */
  let ending = '';
  /** 上一次没下成，因为别的页正在下载。 */
  let isElsewhere = false;
  /** 在浏览器的弹窗里允许过没有。要在点按钮的那一刻就知道，所以先问好。 */
  let isAllowed = false;
  watchPermission((value) => (isAllowed = value));

  // 进度一直是同一组元素，显示在哪一页就放到哪一页。
  const bar = h('progress', { max: 1, value: 0, ariaLabel: '下载了多少' });
  const line = h('p', { className: 'note' });
  const stop = button('停下来', 'download-stop', () => running?.control.abort());
  const view = h('div', { className: 'download' }, bar, h('div', { className: 'controls' }, line, stop));
  const showRunning = (isRunning, text) => {
    bar.hidden = !isRunning;
    stop.hidden = !isRunning;
    line.textContent = text;
  };

  const load = () =>
    pictures.library().then((opened) => {
      const isNew = depot !== opened;
      depot = opened;
      if (isNew) onChange();
    });
  load();

  /** @param {string} group 见 core/cache/wants.js 的 GROUPS */
  function wantsOf(group) {
    if (!groups.has(group)) groups.set(group, wantsOfGroup(catalog, group, LISTED));
    return groups.get(group);
  }

  async function run(label, { left, bytes: expected }) {
    if (running) return;
    if (!(await askPermission())) {
      ending = REFUSED;
      onChange();
      return;
    }
    const control = new AbortController();
    running = { control };
    ending = '';
    const startedAt = performance.now();
    let reportedAt = -Infinity;
    const onProgress = (progress) => {
      const now = performance.now();
      if (now - reportedAt < REPORT_EVERY_MS && !progress.isWaiting) return;
      reportedAt = now;
      bar.value = progress.total > 0 ? progress.done / progress.total : 1;
      line.textContent = describeDownload(progress, { label, elapsed: now - startedAt, expected });
    };
    bar.value = 0;
    showRunning(true, `正在下载${label}……`);
    onChange();
    const result = await pictures.download(left, { signal: control.signal, onProgress });
    running = null;
    isElsewhere = result === null;
    ending = describeEnd(result);
    // 玩家正在打字的话要等一下才重新显示，不能让进度停在那里。
    showRunning(false, ending);
    onChange();
  }

  return {
    /** 已经知道本机有哪些了。 */
    get isReady() {
      return depot !== null;
    },
    get isRunning() {
      return running !== null;
    },
    /** 正在下载时显示的进度。 */
    view,
    /** 上一次怎么停的，看过了就是空的。 */
    get ending() {
      return ending;
    },
    dismiss() {
      ending = '';
      onChange();
    },
    /** 图片多了、少了，重新看有哪些。 */
    refresh() {
      if (isElsewhere) ending = '';
      isElsewhere = false;
      load();
    },
    wantsOf,
    /** 一场战斗要用的。 @param {import('../core/practice/setup.js').Setup} setup */
    wantsFor: (setup) => wantsOfBattle(catalog, castOf(app.faces(), setup, app.team())),
    /** 还缺哪些；还不知道时是 null。 @param {Want[]} wants @returns {Missing|null} */
    missingIn(wants) {
      if (!depot) return null;
      const left = wants.filter((want) => !isSettled(want, depot));
      return { left, bytes: sizeOf(left), bodies: left.filter(({ isBody }) => isBody).length };
    },
    /**
     * 开始下载，要在点按钮的时候叫。第一次先说明会发生什么，同意了浏览器还会弹窗问。
     * @param {string} label 下的是什么，写在进度里 @param {Missing} missing
     */
    start(label, missing) {
      if (isAllowed) run(label, missing);
      else askConsent({ label, bytes: missing.bytes, onAgree: () => run(label, missing) });
    },
  };
}
