/**
 * 编队页各处共用的部分：队员、武器、召唤石、合计。
 */
import { formatAgo } from '../../core/clock.js';
import { foldable, h, table } from '../dom.js';
import { detail, facts } from './parts.js';

const ROLES = { front: '前排', bench: '后备' };

/** 全自动时放哪几个技能。 */
function describeAutos(autos) {
  const on = autos.flatMap((isAuto, i) => (isAuto ? [i + 1] : []));
  if (on.length === autos.length) return '全自动时技能都会放';
  return on.length === 0 ? '全自动时不放技能' : `全自动时放第 ${on.join('、')} 个技能`;
}

function memberRow({ id, name, tags, autos, details, at }, { now, ...ui }, scope) {
  const more = details.map(({ title, items }) => [h('h3', { className: 'section' }, title), facts(items.map((item) => [item.name, item.value]))]);
  return h(
    'li',
    {},
    h('span', {}, h('strong', {}, name), ' ', h('span', { className: 'muted' }, tags.join(' · ')), autos.length > 0 && h('small', {}, describeAutos(autos))),
    details.length > 0 && foldable(ui, `${scope}:member:${id}`, `${details.map(({ title }) => title).join('、')}${at ? `（${formatAgo(at, now)}看的）` : ''}`, more),
  );
}

export const memberList = (members, ui, scope) => [
  h('ul', { className: 'rows stacked' }, members.filter(({ role }) => role !== 'bench').map((member) => memberRow(member, ui, scope))),
  members.some(({ role }) => role === 'bench') && [
    h('h3', { className: 'section' }, ROLES.bench),
    h('ul', { className: 'rows stacked' }, members.filter(({ role }) => role === 'bench').map((member) => memberRow(member, ui, scope))),
  ],
];

export function weaponTable(weapons, ui, scope) {
  const rows = weapons.map(({ label, name, element, level, notes }) => [label, h('span', {}, name, notes.length > 0 && h('small', {}, notes.join(' · '))), element, level ? String(level) : '']);
  const skills = weapons.filter((weapon) => weapon.skills.length > 0);
  return [
    table(['格子', '武器', '属性', '等级'], rows, { className: 'grid-weapons' }),
    skills.length > 0 &&
      foldable(
        ui,
        `${scope}:weapon-skills`,
        '每把武器的技能',
        h('ul', { className: 'rows stacked' }, skills.map((weapon) => h('li', {}, h('strong', {}, `${weapon.label} ${weapon.name}`), h('dl', { className: 'skills', lang: 'ja' }, weapon.skills.flatMap(({ name, text }) => [h('dt', {}, name), h('dd', {}, text)]))))),
      ),
  ];
}

export const summonList = (summons) => facts(summons.map(({ label, name, isQuick }) => [label, isQuick ? `${name}（一键召唤）` : name]));

export function totalTable(totals) {
  if (totals.length === 0) return detail('游戏没有给出武器技能的合计。');
  return table(['武器技能合计', ''], totals.map(({ label, text, isMax }) => [label, h('span', {}, text, isMax && h('span', { className: 'cap', title: '已经到上限' }, '满'))]), { className: 'counts' });
}
