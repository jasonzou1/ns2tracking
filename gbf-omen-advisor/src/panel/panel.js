/**
 * 侧边栏入口：切换页面，把玩家的操作发回后台。
 */
import { openCalculator } from './calculator/index.js';
import { h, replaceContent } from './dom.js';
import { openNoticeBar } from './notice-bar.js';
import { history } from './pages/history.js';
import { home } from './pages/home.js';
import { createHost } from './pages/host.js';
import { players } from './pages/players.js';
import { settings } from './pages/settings.js';
import { status } from './pages/status.js';
import { renderView } from './render.js';

const send = (message) => chrome.runtime.sendMessage(message);
const [view, calculator, pageRoot] = ['view', 'calculator', 'page'].map((id) => document.getElementById(id));

/* ---------- 战斗页：后台算好的内容一更新就重新显示 ---------- */

/** 展开过的折叠区，重新显示时保持展开。 */
const actions = { send, openSections: new Set() };
const showBattle = (content = { phase: 'waiting' }) => replaceContent(view, ...renderView(content, actions));

chrome.storage.session.onChanged.addListener(({ view: changed }) => {
  if (changed) showBattle(changed.newValue);
});
chrome.storage.session.get('view').then(({ view: content }) => showBattle(content));

/* ---------- 切换页面 ---------- */

const host = createHost(pageRoot, send);

/** 没有写 `page` 的，自己管自己的显示。 */
const TABS = [
  { id: 'battle', label: '战斗', title: '这一回合怎么打', root: view },
  { id: 'status', label: '战况', title: '这一场打得怎么样、敌我身上的状态、房间里的人', page: status },
  { id: 'history', label: '记录', title: '打过的战斗、掉落统计', page: history },
  { id: 'calculator', label: '计算', title: '伤害计算', root: calculator, open: () => openCalculator(calculator) },
  { id: 'home', label: '主页', title: '资源、点数、今天打了什么、活动', page: home },
  { id: 'players', label: '玩家', title: '标记过的玩家', page: players },
  { id: 'settings', label: '设置', title: '提醒、主页怎么排、数据与诊断', page: settings },
];

const buttons = TABS.map((tab) => h('button', { type: 'button', title: tab.title, onclick: () => open(tab) }, tab.label));
document.querySelector('nav').append(...buttons);

function open(tab) {
  buttons.forEach((button, i) => (button.ariaCurrent = String(TABS[i] === tab)));
  for (const root of [view, calculator]) root.hidden = root !== tab.root;
  if (tab.page) host.show(tab.page);
  else host.hide();
  tab.open?.();
  chrome.storage.session.set({ tab: tab.id });
}

openNoticeBar(document.getElementById('notices'), send);

/** 关掉侧边栏再打开，回到刚才那一页。 */
const { tab: last } = await chrome.storage.session.get('tab');
open(TABS.find(({ id }) => id === last) ?? TABS[0]);
