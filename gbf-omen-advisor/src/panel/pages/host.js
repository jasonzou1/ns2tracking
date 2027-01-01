/**
 * 资料页的外壳：读出这一页要看的资料，一更新就重新显示。
 */
import { completePages } from '../../core/pages/index.js';
import { createColumns, watchColumns } from '../columns.js';
import { replaceContent } from '../dom.js';

/** 倒计时和「几分钟前」隔这么久更新一次。 */
const TICK_MS = 20_000;

/**
 * @typedef {object} Page
 * @property {string} id
 * @property {string[]} keys 要看哪些资料
 * @property {string[]} [live] 要看正在打的这场战斗的哪些部分，关掉浏览器就没有了
 * @property {(data: Record<string, any>, ui: Ui) => (Element|false|null)[]} render
 * @property {boolean} [hasOwnLayout] 拉宽之后怎么排由这一页自己管，其他的页把卡片分成几栏
 *
 * @typedef {object} Ui
 * @property {number} now
 * @property {(message: object) => void} send 发给后台
 * @property {(store: string, action: string, payload?: any) => void} edit 改某一块资料
 * @property {(id: string) => void} open 切到别的页
 * @property {Record<string, any>} local 只影响显示的选择，例如筛选、翻页；切到别的页再回来还在
 * @property {(change: Record<string, any>) => void} set 改 `local`，马上重新显示
 * @property {Set<string>} openSections
 * @property {() => void} onToggle
 */

/** 正在打字、挑选项、选文件时先不要重新显示，不然会被打断；确定或离开之后再补上。 */
function watchTyping(root, onDone) {
  let isTyping = false;
  const finish = () => {
    isTyping = false;
    onDone();
  };
  root.addEventListener('focusin', ({ target }) => (isTyping = target.matches('select, textarea, input:not([type=checkbox], [type=radio])')));
  root.addEventListener('input', ({ target }) => (isTyping = !target.matches('select')));
  root.addEventListener('change', finish);
  root.addEventListener('cancel', finish);
  root.addEventListener('focusout', finish);
  window.addEventListener('blur', finish);
  return () => isTyping && document.hasFocus();
}

/** @param {HTMLElement} root @param {{send: Ui['send'], open: Ui['open']}} actions */
export function createHost(root, { send, open }) {
  /** @type {Page|null} */
  let page = null;
  let saved = {};
  let isStale = false;
  /** 每一页自己的选择和展开过的折叠区。 */
  const memory = new Map();
  const columnsNow = watchColumns(() => draw());
  const showInColumns = createColumns(root);

  function draw() {
    if (!page) return;
    if (isBusy()) {
      isStale = true;
      return;
    }
    isStale = false;
    const kept = memory.get(page.id);
    const ui = {
      now: Date.now(),
      send,
      edit: (store, action, payload) => send({ type: 'edit', store, action, payload }),
      open,
      local: kept.local,
      set(change) {
        Object.assign(kept.local, change);
        draw();
      },
      openSections: kept.openSections,
      onToggle: draw,
    };
    const nodes = page.render({ ...saved, ...completePages(saved) }, ui).filter(Boolean);
    if (page.hasOwnLayout) replaceContent(root, ...nodes);
    else showInColumns(nodes, columnsNow(), `${page.id}/${JSON.stringify(kept.local)}`);
  }
  const isBusy = watchTyping(root, () => isStale && draw());

  const listen = (area, keysOf) =>
    area.onChanged.addListener((changes) => {
      const changed = page ? keysOf(page).filter((key) => key in changes) : [];
      if (changed.length === 0) return;
      for (const key of changed) saved[key] = changes[key].newValue;
      draw();
    });
  listen(chrome.storage.local, ({ keys }) => keys);
  listen(chrome.storage.session, ({ live = [] }) => live);
  setInterval(() => document.visibilityState === 'visible' && draw(), TICK_MS);

  return {
    /** @param {Page} next */
    async show(next) {
      if (!memory.has(next.id)) memory.set(next.id, { local: {}, openSections: new Set(next.openSections) });
      const [stored, live] = await Promise.all([chrome.storage.local.get(next.keys), chrome.storage.session.get(next.live ?? [])]);
      [page, saved] = [next, { ...stored, ...live }];
      root.hidden = false;
      draw();
    },
    hide() {
      page = null;
      root.hidden = true;
      root.replaceChildren();
    },
    /** 资料没变，但显示要更新，例如导入了图片。 */
    refresh: draw,
  };
}
