/**
 * 设置：提醒、主页怎么排、数据的备份和诊断。
 */
import { formatAgo } from '../../core/clock.js';
import { describeReports, REPORTS_KEY } from '../../core/pages/index.js';
import { orderCards } from '../../core/pages/layout.js';
import { h } from '../dom.js';
import { noticeCard } from './notice-settings.js';
import { button, controls, copyButton, detail, note, riskyButton, titled } from './parts.js';
import { backupLink, diagnosticsLink, restorePicker } from './transfer.js';

function homeCard({ layout }, { now, edit }) {
  const cards = orderCards(layout);
  const row = ({ id, label, isHidden }, i) =>
    h(
      'li',
      {},
      h('label', { className: 'inline' }, h('input', { type: 'checkbox', checked: !isHidden, dataset: { focusKey: `card:${id}` }, onchange: () => edit('layout', 'toggle', id) }), label),
      button('↑', `up:${id}`, () => edit('layout', 'move', { id, by: -1 }), { disabled: i === 0, ariaLabel: `把「${label}」往上移` }),
      button('↓', `down:${id}`, () => edit('layout', 'move', { id, by: 1 }), { disabled: i === cards.length - 1, ariaLabel: `把「${label}」往下移` }),
    );
  return titled('主页显示什么', null, now, h('ul', { className: 'rows order' }, cards.map(row)));
}

/** 哪些页面的格式和预想的不一样。 */
function reportsCard(reports, { now }) {
  const problems = describeReports(reports);
  if (problems.length === 0) return null;
  return titled(
    '有些页面没读全',
    null,
    now,
    detail('游戏页面的格式和预想的不一样，下面这些内容没有找到。把诊断文件发给开发者就能修；里面只有字段的名字，没有你的资料。'),
    h('ul', { className: 'rows' }, problems.map(({ label, missing, at }) => h('li', {}, h('span', {}, label), h('span', { className: 'muted' }, `${missing.join('、')} · ${formatAgo(at, now)}`)))),
    controls(copyButton('复制这些问题', 'copy-reports', () => JSON.stringify(problems, null, 1))),
  );
}

/** 和游戏并排放，或者放到另一个屏幕上。 */
const openWindow = () => chrome.windows.create({ url: chrome.runtime.getURL('src/panel/index.html'), type: 'popup', width: 440, height: 960 });

const windowCard = ({ now }) =>
  titled('在单独的窗口里打开', null, now, detail('不想用侧边栏，或者想把面板拉宽、放到另一个屏幕上时用。两边可以同时开着。'), controls(button('打开新窗口', 'open-window', openWindow)));

function dataCard({ now, send, set, local }) {
  return titled(
    '数据与诊断',
    null,
    now,
    detail('所有数据只存在这台电脑上，不会上传。'),
    controls(diagnosticsLink(), riskyButton('清空学习记录', 'forget', () => send({ type: 'forgetLearned' }))),
    note('条件认错、建议明显不对时，可以把诊断文件发给开发者核对。里面是最近的战斗和编队数据，已去掉账号、昵称和其他玩家的信息。'),
    controls(backupLink(), restorePicker(send, (message) => set({ message }))),
    note('备份文件里是这个插件存下来的全部资料，换电脑时可以恢复。里面有你的游戏资料，不要发给别人。'),
    local.message && h('p', { className: 'note', role: 'status' }, local.message),
  );
}

/** @type {import('./host.js').Page} */
export const settings = {
  id: 'settings',
  keys: ['layout', 'notices', 'quests', REPORTS_KEY],
  live: ['state'],
  render: (data, ui) => [reportsCard(data[REPORTS_KEY], ui), noticeCard(data, ui), homeCard(data, ui), windowCard(ui), dataCard(ui)],
};
