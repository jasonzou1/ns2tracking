/**
 * 设置里关于提醒的部分。
 */
import { normalizeText } from '../../core/text.js';
import { NOTICE_KINDS } from '../../core/pages/notices.js';
import { h } from '../dom.js';
import { chime } from '../notice-bar.js';
import { button, choose, controls, detail, field, note, titled } from './parts.js';

/** 一排点一下就删掉的词。 @param {{key: string, text: string}[]} items */
const removable = (items, onRemove) => h('div', { className: 'chips' }, items.map(({ key, text }) => button(`${text} ✕`, `remove:${key}`, () => onRemove(key), { className: 'chip', ariaLabel: `删掉「${text}」` })));

/** 这场战斗里的技能和召唤，拿来挑。 */
function actionsOf(state) {
  if (!state) return [];
  const skills = state.skills.filter(({ id, name }) => id && name).map(({ id, name, member }) => [`skill:${id}`, `${state.members[member]?.name ?? ''} ${name}`.trim()]);
  const summons = state.summons.filter(({ id, name }) => id && name).map(({ id, name }) => [`summon:${id}`, `召唤 ${name}`]);
  return [...skills, ...summons];
}

export function noticeCard({ notices, quests, state }, { now, edit }) {
  const change = (action, payload) => edit('notices', action, payload);
  const kinds = Object.entries(NOTICE_KINDS).map(([kind, { label }]) =>
    h('li', {}, h('label', { className: 'inline' }, h('input', { type: 'checkbox', checked: !notices.off.includes(kind), dataset: { focusKey: `notice:${kind}` }, onchange: () => change('toggle', kind) }), label)),
  );
  const available = actionsOf(state).filter(([key]) => !(key in notices.actions));
  const honor = Object.entries(notices.honor);
  return titled(
    '提醒',
    null,
    now,
    detail('有事时插件图标上会显示数字；面板开着的话，最上面会写出来，再响一声。'),
    h('ul', { className: 'rows' }, kinds),
    h(
      'div',
      { className: 'controls' },
      h('label', { className: 'inline' }, '音量', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: notices.volume, dataset: { focusKey: 'volume' }, onchange: ({ target }) => change('setVolume', target.value) })),
      button('试听', 'chime', () => chime(notices.volume)),
    ),
    h('h3', { className: 'section' }, '想要的道具'),
    removable(notices.wanted.map((name) => ({ key: name, text: name })), (name) => change('toggleWanted', name)),
    field('加一个道具的名字，一部分也行', 'wanted', '', (value) => change('toggleWanted', normalizeText(value)), { className: 'stretched' }),
    h('h3', { className: 'section' }, '放了就提醒的技能和召唤'),
    removable(Object.entries(notices.actions).map(([key, text]) => ({ key, text })), (key) => change('toggleAction', { key })),
    available.length > 0
      ? choose('从这场战斗里选一个', 'notice-action', [['', '从这场战斗里选一个…'], ...available], '', (key) => key && change('toggleAction', { key, name: available.find(([id]) => id === key)[1] }))
      : Object.keys(notices.actions).length === 0 && detail('进入战斗后，可以从自己的技能和召唤里挑。'),
    honor.length > 0 && h('h3', { className: 'section' }, '贡献到多少提醒'),
    honor.length > 0 && removable(honor.map(([key, value]) => ({ key, text: `${quests.names[key]?.name ?? key}：${value.toLocaleString('en-US')}` })), (questId) => change('setHonor', { questId, value: 0 })),
    controls(notices.list.length > 0 && button('清空提醒的记录', 'notices-clear', () => change('clear'))),
    note('没听到声音的话，先在面板里随便点一下。贡献的目标在「战斗」页的「这一场」里设。'),
  );
}
