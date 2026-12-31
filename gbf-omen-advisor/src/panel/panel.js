/**
 * 侧边栏入口：后台算好的内容一更新就重新显示，玩家的设置发回后台。
 */
import { openCalculator } from './calculator/index.js';
import { replaceContent } from './dom.js';
import { renderView } from './render.js';

const root = document.querySelector('#view');
const actions = {
  send: (message) => chrome.runtime.sendMessage(message),
  /** 展开过的折叠区，重新显示时保持展开。 */
  openSections: new Set(),
};

const show = (view = { phase: 'waiting' }) => replaceContent(root, ...renderView(view, actions));

chrome.storage.session.onChanged.addListener(({ view }) => {
  if (view) show(view.newValue);
});
chrome.storage.session.get('view').then(({ view }) => show(view));

/* ---------- 切换页面 ---------- */

const tabs = [...document.querySelectorAll('nav button')];
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    for (const other of tabs) {
      const isCurrent = other === tab;
      other.ariaCurrent = String(isCurrent);
      document.querySelector(`#${other.dataset.page}`).hidden = !isCurrent;
    }
    if (tab.dataset.page === 'calculator') openCalculator(document.querySelector('#calculator'));
  });
}

/* ---------- 数据与诊断 ---------- */

/** 每次展开时重新生成下载内容。 */
document.querySelector('#data').addEventListener('toggle', async (event) => {
  if (!event.target.open) return;
  const link = document.querySelector('#export');
  const { log = [], view = null } = await chrome.storage.session.get(['log', 'view']);
  const { version } = chrome.runtime.getManifest();
  const content = { version, view, events: log.map((line) => JSON.parse(line)) };
  URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(new Blob([JSON.stringify(content, null, 1)], { type: 'application/json' }));
});

/** 清空不能撤销，要点两下才执行。 */
const forget = document.querySelector('#forget');
const FORGET_LABEL = forget.textContent;
forget.addEventListener('click', () => {
  if (forget.classList.toggle('confirming')) {
    forget.textContent = '再点一次确认清空';
  } else {
    forget.textContent = FORGET_LABEL;
    actions.send({ type: 'forgetLearned' });
  }
});
forget.addEventListener('blur', () => {
  forget.classList.remove('confirming');
  forget.textContent = FORGET_LABEL;
});
