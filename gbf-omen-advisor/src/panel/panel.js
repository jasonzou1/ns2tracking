/**
 * 侧边栏入口：切换页面，把玩家的操作发回后台。
 */
import { openCalculator, redrawCalculator } from './calculator/index.js';
import { completePages } from '../core/pages/index.js';
import { textSizeOf } from '../core/pages/display.js';
import { h } from './dom.js';
import { isOnDemand, loadPictures } from './game-image.js';
import { openNoticeBar } from './notice-bar.js';
import { artifacts } from './pages/artifacts.js';
import { battle } from './pages/battle.js';
import { dungeon } from './pages/dungeon.js';
import { gacha } from './pages/gacha.js';
import { history } from './pages/history.js';
import { home } from './pages/home.js';
import { createHost } from './pages/host.js';
import { party } from './pages/party.js';
import { players } from './pages/players.js';
import { settings } from './pages/settings.js';
import { war } from './pages/war.js';
import { weapons } from './pages/weapons.js';
import { openWindow, watchWindow } from './window.js';

const send = (message) => chrome.runtime.sendMessage(message);
const [calculator, pageRoot] = ['calculator', 'page'].map((id) => document.getElementById(id));

/* ---------- 字有多大 ---------- */

const showSize = (saved) => (document.documentElement.style.fontSize = `${textSizeOf(completePages(saved).display)}px`);
chrome.storage.local.onChanged.addListener(({ display }) => display && showSize({ display: display.newValue }));
showSize(await chrome.storage.local.get('display'));

/* ---------- 切换页面 ---------- */

const windowId = await watchWindow(send);
const host = createHost(pageRoot, { send, windowId, open: (id) => open(TABS.find((tab) => tab.id === id)) });
/** 打开了向服务器要图的开关，就不能说什么都不发送。 */
const showPromise = () => (document.querySelector('footer').textContent = `只读取游戏发来的数据，不替你操作，${isOnDemand() ? '除了向图片服务器要缺的图，' : '也'}不向游戏发送任何东西。`);
await loadPictures(() => (showPromise(), host.refresh(), redrawCalculator()));
showPromise();

/** 没有写 `page` 的，自己管自己的显示。 */
const TABS = [
  { id: 'battle', label: '战斗', title: '这一回合怎么打；这一场打得怎么样、敌我身上的状态、房间里的人', page: battle },
  { id: 'history', label: '记录', title: '打过的战斗、掉落统计', page: history },
  { id: 'calculator', label: '计算', title: '伤害计算', root: calculator, open: () => openCalculator(calculator) },
  { id: 'party', label: '编队', title: '看过的队伍、两支队伍比较、打过的配置', page: party },
  { id: 'home', label: '主页', title: '资源、点数、今天打了什么、活动', page: home },
  { id: 'artifacts', label: '神器', title: '哪些神器值得留、哪些可以清理', page: artifacts },
  { id: 'weapons', label: '武器', title: '武器列表里的禁祸武器', page: weapons },
  { id: 'dungeon', label: '肉鸽', title: '沙盒迷宫的地图和导本', page: dungeon },
  { id: 'gacha', label: '抽卡', title: '卡池的概率、抽卡记录、模拟', page: gacha },
  { id: 'war', label: '团战', title: '古战场接战的比分和预测', page: war },
  { id: 'players', label: '玩家', title: '自己的友招、标记过的玩家', page: players },
  { id: 'settings', label: '设置', title: '导入游戏的图片、字的大小、提醒、主页怎么排、数据与诊断', page: settings },
];

const buttons = TABS.map((tab) => h('button', { type: 'button', title: tab.title, onclick: () => open(tab) }, tab.label));
/** 练习场要宽一点的地方，开在新的标签页里。 */
const practice = h('a', { className: 'button', href: '../practice/index.html', target: '_blank', title: '练习场：不连游戏，用任何角色、武器盘、召唤石和 Boss 打一场（开在新标签页）' }, '练习');
const bigger = h('button', { type: 'button', title: '在单独的大窗口里打开，可以拉宽、放到另一个屏幕上', onclick: openWindow }, '大窗');
bigger.hidden = windowId === null;
document.querySelector('nav').append(...buttons, practice, bigger);

function open(tab) {
  buttons.forEach((button, i) => (button.ariaCurrent = String(TABS[i] === tab)));
  calculator.hidden = tab.root !== calculator;
  if (tab.page) host.show(tab.page);
  else host.hide();
  tab.open?.();
  chrome.storage.session.set({ tab: tab.id });
}

openNoticeBar(document.getElementById('notices'), send);

/** 关掉侧边栏再打开，回到刚才那一页。 */
const { tab: last } = await chrome.storage.session.get('tab');
open(TABS.find(({ id }) => id === last) ?? TABS[0]);
