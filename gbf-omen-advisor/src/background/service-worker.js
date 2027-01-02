/**
 * 扩展后台：消息逐条交给 brain.js 处理，把结果存起来给面板显示。
 * 全程不联网，数据只留在本机的 `chrome.storage` 里。
 */
import { countUnseen } from '../core/pages/notices.js';
import { createBrain, emptySession } from './brain.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

/** 后台随时可能被浏览器休眠，醒来后从存储里恢复。 @type {ReturnType<typeof createBrain>|null} */
let brain = null;

async function wake() {
  if (brain) return;
  const [stored, session] = await Promise.all([chrome.storage.local.get(null), chrome.storage.session.get(emptySession())]);
  brain = createBrain(stored, session);
  showBadge();
}

const isEmpty = (changes) => Object.keys(changes).length === 0;
const write = (area, changes) => (isEmpty(changes) ? null : area.set(changes));

async function handle(message, from) {
  await wake();
  brain.handle(message, from, Date.now());
  const { session, log, local } = brain.takeChanges();
  // 诊断记录和学习数据比较大，等面板更新之后再存，不拖慢显示。
  await write(chrome.storage.session, session);
  await write(chrome.storage.session, log);
  if ('notices' in local) showBadge();
  await write(chrome.storage.local, local);
}

/** 插件图标上的数字：还有几条提醒没看。 */
function showBadge() {
  const count = countUnseen(brain.data.notices);
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
}

/** 「计算」页的设置由它自己存，这边预测伤害时也要用。 */
chrome.storage.local.onChanged.addListener(({ calculator }) => {
  if (brain && calculator) brain.data.calculator = calculator.newValue;
});

/** 打开浏览器时图标上的数字是空的，重新写上。 */
chrome.runtime.onStartup.addListener(wake);

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender) => {
  if (typeof message?.type !== 'string') return;
  const from = { tab: sender.tab?.id ?? null, window: sender.tab?.windowId ?? null };
  // 逐条处理，保证前一次行动的结果已经写入。
  queue = queue.then(() => handle(message, from)).catch(console.error);
});
