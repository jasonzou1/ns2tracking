/**
 * 在单独的窗口里打开面板。侧边栏的宽度插件改不了，窗口可以想多宽就多宽，还能放到另一个屏幕上。
 */
import { firstBounds } from '../core/pages/display.js';

/** 停止拖动多久之后才记下来。 */
const SETTLE_MS = 400;

/** 已经开着的就切过去，没有就新开一个，照着上次的大小和位置。 */
export async function openWindow() {
  const [{ panelWindow }, { display }] = await Promise.all([chrome.storage.session.get('panelWindow'), chrome.storage.local.get('display')]);
  const isShown = panelWindow !== undefined && (await chrome.windows.update(panelWindow, { focused: true }).then(() => true, () => false));
  if (isShown) return;
  const create = (bounds) => chrome.windows.create({ url: chrome.runtime.getURL('src/panel/index.html'), type: 'popup', ...bounds });
  // 上次放在哪个屏幕上，那个屏幕可能已经拔掉了，浏览器会拒绝。
  await create(display?.bounds ?? firstBounds(screen)).catch(() => create(firstBounds(screen)));
}

/**
 * 面板开在浏览器的哪个窗口里。开在单独的窗口里时是 null，这时记住玩家调的大小和位置。
 * @param {(message: object) => void} send
 * @returns {Promise<number|null>}
 */
export async function watchWindow(send) {
  const { id, type } = await chrome.windows.getCurrent();
  if (type !== 'popup') return id;
  chrome.storage.session.set({ panelWindow: id });
  let timer;
  chrome.windows.onBoundsChanged.addListener(({ id: changed, state, left, top, width, height }) => {
    if (changed !== id || state !== 'normal') return;
    clearTimeout(timer);
    timer = setTimeout(() => send({ type: 'edit', store: 'display', action: 'setBounds', payload: { left, top, width, height } }), SETTLE_MS);
  });
  return null;
}
