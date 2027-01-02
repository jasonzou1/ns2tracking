/**
 * 设置：游戏的图片、面板的大小、提醒、主页怎么排、数据的备份和诊断。
 */
import { formatAgo } from '../../core/clock.js';
import { describeReports, REPORTS_KEY } from '../../core/pages/index.js';
import { SIZES } from '../../core/pages/display.js';
import { orderCards } from '../../core/pages/layout.js';
import { h } from '../dom.js';
import { importCard } from '../game-image.js';
import { openWindow } from '../window.js';
import { noticeCard } from './notice-settings.js';
import { button, controls, copyButton, detail, note, riskyButton, segments, titled } from './parts.js';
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

const sizeCard = ({ display }, { now, edit }) =>
  titled(
    '面板的大小',
    null,
    now,
    h('h3', { className: 'section' }, '字的大小'),
    segments('字的大小', 'text-size', Object.entries(SIZES).map(([size, { label }]) => [size, label]), display.size, (size) => edit('display', 'setSize', size)),
    h('h3', { className: 'section' }, '宽度'),
    detail('侧边栏多宽由浏览器管，插件改不了，要自己拖侧边栏和游戏之间的那条边。拉宽以后，战斗页会变成两栏：左边是建议，右边是这一场的数据；再宽就是三栏。'),
    detail('也可以放到单独的窗口里，想多宽就多宽，还能放到另一个屏幕上，下次打开照样大。'),
    controls(button('打开大窗口', 'open-window', openWindow)),
  );

function dataCard({ now, send, set, local }) {
  return titled(
    '数据与诊断',
    null,
    now,
    detail('所有数据只存在这台电脑上，不会上传。'),
    controls(diagnosticsLink(), riskyButton('清空学习记录', 'forget', () => send({ type: 'forgetLearned' }))),
    note('条件认错、建议明显不对时，可以把诊断文件发给开发者核对。里面是最近的战斗和编队数据，还有队友的实时数据长什么样（只有字段名和编号），已去掉账号、昵称、聊天和其他玩家的信息。'),
    controls(backupLink(), restorePicker(send, (message) => set({ message }))),
    note('备份文件里是这个插件存下来的全部资料，换电脑时可以恢复。里面有你的游戏资料，不要发给别人。'),
    local.message && h('p', { className: 'note', role: 'status' }, local.message),
  );
}

/** @type {import('./host.js').Page} */
export const settings = {
  id: 'settings',
  keys: ['layout', 'display', 'notices', 'quests', REPORTS_KEY],
  live: ['state'],
  render: (data, ui) => [reportsCard(data[REPORTS_KEY], ui), importCard(), sizeCard(data, ui), noticeCard(data, ui), homeCard(data, ui), dataCard(ui)],
};
