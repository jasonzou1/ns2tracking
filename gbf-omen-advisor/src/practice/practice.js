/**
 * 练习场的入口：编队、战斗、素材三页，每页自己管自己的显示。
 */
import { h } from '../panel/dom.js';
import { openBattle } from './battle/index.js';
import { whenCalm } from './calm.js';
import { openMaterials } from './materials.js';
import { openSetup } from './setup/index.js';
import { openPractice } from './store.js';
import { hideTip, openTips } from './tooltip.js';

const holder = document.getElementById('screen');
let shown = null;

const app = await openPractice(whenCalm(() => shown && refresh()));
openTips();

const start = () => {
  battle.start();
  show('battle');
};
const setup = openSetup(app, { start });
const battle = openBattle(app, { leave: () => show('setup') });

const TABS = [
  { id: 'setup', label: '编队', screen: setup },
  { id: 'battle', label: '战斗', screen: battle },
  { id: 'materials', label: '素材和资料', screen: openMaterials(app) },
];
const buttons = TABS.map(({ id, label }) => h('button', { type: 'button', onclick: () => show(id) }, label));
document.querySelector('nav').append(...buttons);

function show(id) {
  hideTip();
  shown = TABS.find((tab) => tab.id === id);
  buttons.forEach((button, i) => (button.ariaCurrent = String(TABS[i] === shown)));
  holder.replaceChildren(shown.screen.root);
  refresh();
}

/** 有没有在联网，要照实说。 */
const describeNetwork = () => {
  if (app.downloads.isRunning) return '全部在本机运算，正在从游戏的文件服务器下载素材';
  return app.pictures.isOnDemand ? '全部在本机运算，缺的图向游戏的图片服务器要' : '全部在本机运算，不连游戏服务器';
};

function refresh() {
  document.querySelector('.offline').textContent = describeNetwork();
  shown.screen.refresh();
}

show('setup');
