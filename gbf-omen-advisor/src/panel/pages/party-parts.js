/**
 * 编队页各处共用的部分：队员、武器、召唤石、合计。
 * 有游戏的图片时，武器盘和召唤石照游戏里的样子排成格子；没有时写成表格。
 */
import { formatAgo } from '../../core/clock.js';
import { TALL } from '../../core/cache/image-index.js';
import { GRID_SIZE } from '../../core/party-view.js';
import { foldable, h, table } from '../dom.js';
import { gameImage, gameImages, named, WIDE, withImages } from '../game-image.js';
import { detail, facts } from './parts.js';

const ROLES = { front: '前排', bench: '后备' };

/** 全自动时放哪几个技能。 */
function describeAutos(autos) {
  const on = autos.flatMap((isAuto, i) => (isAuto ? [i + 1] : []));
  if (on.length === autos.length) return '全自动时技能都会放';
  return on.length === 0 ? '全自动时不放技能' : `全自动时放第 ${on.join('、')} 个技能`;
}

/* ---------- 队员 ---------- */

function memberRow({ id, name, tags, autos, details, at }, image, { now, ...ui }, scope) {
  const more = details.map(({ title, items }) => [h('h3', { className: 'section' }, title), facts(items.map((item) => [item.name, item.value]))]);
  return h(
    'li',
    {},
    named(image, h('strong', {}, name), ' ', h('span', { className: 'muted' }, tags.join(' · ')), autos.length > 0 && h('small', {}, describeAutos(autos))),
    details.length > 0 && foldable(ui, `${scope}:member:${id}`, `${details.map(({ title }) => title).join('、')}${at ? `（${formatAgo(at, now)}看的）` : ''}`, more),
  );
}

export function memberList(members, ui, scope) {
  const faces = gameImages(members);
  const list = (isWanted) => h('ul', { className: 'rows stacked' }, members.flatMap((member, i) => (isWanted(member) ? [memberRow(member, faces[i], ui, scope)] : [])));
  return [list(({ role }) => role !== 'bench'), members.some(({ role }) => role === 'bench') && [h('h3', { className: 'section' }, ROLES.bench), list(({ role }) => role === 'bench')]];
}

/* ---------- 武器 ---------- */

/** 一格：图，下面写名字和别的。 @param {string} hint 停在上面时写全 */
const tile = (image, name, note, hint, className = '') => h('li', { className, title: hint }, image, h('span', { className: 'name' }, name), note && h('small', {}, note));

/** 主手在左边占三行，其他九把排在右边，追加的在最下面。空着的格子留着位置。 */
function weaponBoard(weapons, images) {
  const last = Math.max(GRID_SIZE - 1, weapons.at(-1).slot);
  const cells = Array.from({ length: last + 1 }, (_, slot) => {
    const i = weapons.findIndex((weapon) => weapon.slot === slot);
    if (i < 0) return h('li', { className: 'vacant' });
    const { label, name, element, level, notes } = weapons[i];
    return tile(images[i], name, [element, level && `Lv${level}`, ...notes].filter(Boolean).join(' · '), `${label}：${name}`);
  });
  return h('ol', { className: 'board weapon-board' }, cells);
}

export function weaponTable(weapons, ui, scope) {
  // 只知道主手一把时写成一行，不画一大片空格子。
  const isGrid = weapons.length > 1;
  const images = gameImages(weapons.map(({ slot, name, picture }) => ({ name, picture, sizes: isGrid && slot === 0 ? TALL : WIDE })), { className: 'art' });
  const rows = () => weapons.map(({ label, name, element, level, notes }, i) => [label, named(images[i], name, notes.length > 0 && h('small', {}, notes.join(' · '))), element, level ? String(level) : '']);
  const skills = weapons.filter((weapon) => weapon.skills.length > 0);
  const skillList = (weapon) => {
    const icons = gameImages(weapon.skills, { className: 'symbol' });
    return h('dl', { className: 'skills', lang: 'ja' }, weapon.skills.flatMap(({ name, text }, i) => [h('dt', {}, named(icons[i], name)), h('dd', {}, text)]));
  };
  return [
    isGrid && images.some(Boolean) ? weaponBoard(weapons, images) : table(['格子', '武器', '属性', '等级'], rows(), { className: 'grid-weapons' }),
    skills.length > 0 &&
      foldable(ui, `${scope}:weapon-skills`, '每把武器的技能', h('ul', { className: 'rows stacked' }, skills.map((weapon) => h('li', {}, h('strong', {}, `${weapon.label} ${weapon.name}`), skillList(weapon))))),
  ];
}

/* ---------- 召唤石、合计 ---------- */

export function summonList(summons) {
  const images = gameImages(summons, { className: 'art', sizes: WIDE });
  if (!images.some(Boolean)) return facts(summons.map(({ label, name, isQuick }) => [label, isQuick ? `${name}（一键召唤）` : name]));
  return h('ol', { className: 'board' }, summons.map(({ label, name, isQuick }, i) => tile(images[i], name, isQuick ? `${label} · 一键召唤` : label, `${label}：${name}`)));
}

export function totalTable(totals) {
  if (totals.length === 0) return detail('游戏没有给出武器技能的合计。');
  return table(
    ['武器技能合计', ''],
    totals.map(({ label, picture, text, isMax }) => [named(gameImage(picture, label, { className: 'ribbon' }), label), h('span', {}, text, isMax && h('span', { className: 'cap', title: '已经到上限' }, '满'))]),
    { className: 'counts' },
  );
}

/** 换下的和换上的，一行一个。 */
export function swapRows(items, sign, className) {
  const names = withImages(items);
  return items.map(({ count }, i) => h('li', {}, h('span', { className }, `${sign} `, names[i], count > 1 && ` ×${count}`)));
}
