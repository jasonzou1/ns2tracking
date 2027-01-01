/**
 * 肉鸽：沙盒迷宫的地图、队伍还剩多少 HP、拿到的导本、商店。
 */
import { BOOK_RARITIES, CLEARED, CURSED, MAP_SIZE, NODE_KINDS } from '../../data/dungeon.js';
import { viewDungeon } from '../../core/pages/dungeon.js';
import { h, svg } from '../dom.js';
import { gameImages, named } from '../game-image.js';
import { controls, detail, note, riskyButton, segments, titled, toggle, waiting, wide } from './parts.js';

/** 看整张地图时格子画大一点，不然看不清；只看附近时按游戏里的大小。 */
const ZOOMS = { whole: { label: '整张', radius: 72 }, near: { label: '附近', radius: 52, width: 1100, height: 760 } };
/** 要打的格子。 */
const isFight = (type) => [1, 2, 3, 4, 11].includes(type);

/** 连线只画一次，两头都写着对方。 */
function edgesOf(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set();
  return nodes.flatMap((from) =>
    from.next.flatMap((id) => {
      const key = [from.id, id].sort((a, b) => a - b).join();
      const to = byId.get(id);
      if (!to || seen.has(key)) return [];
      seen.add(key);
      return [{ from, to }];
    }),
  );
}

const clamp = (value, max) => Math.min(Math.max(0, value), max);

/** 附近：把现在的位置放在中间，不超出地图的边。 */
function viewBoxOf(nodes, { width = MAP_SIZE.width, height = MAP_SIZE.height }) {
  const { x = 0, y = 0 } = nodes.find(({ isCurrent }) => isCurrent) ?? {};
  return [clamp(x - width / 2, MAP_SIZE.width - width), clamp(y - height / 2, MAP_SIZE.height - height), width, height].join(' ');
}

function map(nodes, highlighted, zoom) {
  const { radius } = zoom;
  const lines = edgesOf(nodes).map(({ from, to }) => svg('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y }));
  const marks = nodes.map((node) => {
    const isOff = node.type === CLEARED || (highlighted !== null && node.label !== highlighted);
    const classes = ['node', isFight(node.type) && 'fight', node.type === CLEARED && 'cleared', isOff && 'faded', node.isCurrent && 'current', highlighted === node.label && 'picked'].filter(Boolean).join(' ');
    return svg(
      'g',
      { class: classes, transform: `translate(${node.x} ${node.y})` },
      svg('title', {}, node.isCurrent ? `${node.label}（现在在这里）` : node.label),
      svg('circle', { r: node.type === CLEARED ? radius / 2 : radius }),
      node.type !== CLEARED && svg('text', { dy: '0.35em', 'font-size': radius * 1.1 }, NODE_KINDS[node.type]?.mark ?? '？'),
      node.isCurrent && svg('circle', { class: 'here', r: radius + 20 }),
    );
  });
  return svg('svg', { class: 'dungeon-map', viewBox: viewBoxOf(nodes, zoom), role: 'img', 'aria-label': '迷宫地图，下面的列表写着每种格子还有几个' }, svg('g', { class: 'edges' }, lines), marks);
}

function mapCard(view, ui) {
  if (view.nodes.length === 0) return waiting('地图', '在游戏里回到迷宫的地图，这里就会画出来。');
  const picked = view.kinds.some(({ label }) => label === ui.local.kind) ? ui.local.kind : null;
  const { zoom = 'whole' } = ui.local;
  return wide(
    '地图',
    view.at,
    ui.now,
    segments('看多大范围', 'map-zoom', Object.entries(ZOOMS).map(([id, { label }]) => [id, label]), zoom, (value) => ui.set({ zoom: value })),
    map(view.nodes, picked, ZOOMS[zoom]),
    h('div', { className: 'chips' }, view.kinds.map(({ label, count, nearest }) => toggle(`${label} ${count}${nearest > 0 ? `（最近 ${nearest} 步）` : ''}`, `node:${label}`, picked === label, () => ui.set({ kind: picked === label ? null : label }), { className: 'chip' }))),
    note('点一种格子，地图上只突出这一种。有红圈的是现在的位置。步数照地图上的连线算，不管路上要不要打。把面板拉宽，地图也会变大。'),
  );
}

function partyCard({ party }, { now }) {
  if (party.length === 0) return null;
  const names = party.map(({ element }, i) => `第 ${i + 1} 位${element ? ` · ${element}` : ''}`);
  const faces = gameImages(party.map(({ picture }, i) => ({ name: String(i + 1), picture })));
  return titled(
    '队伍的 HP',
    null,
    now,
    h(
      'table',
      { className: 'meters' },
      h('tbody', {}, party.map(({ hp, hpMax }, i) => h('tr', { className: hp === 0 ? 'faded' : '' }, h('th', { scope: 'row' }, named(faces[i], names[i])), h('td', { className: 'bar' }, h('progress', { value: hp, max: Math.max(1, hpMax), ariaLabel: `第 ${i + 1} 位的 HP` })), h('td', {}, hpMax > 0 ? `${Math.round((hp / hpMax) * 100)}%` : '')))),
    ),
  );
}

const rarityOf = (rarity) => BOOK_RARITIES[rarity] ?? '';

function booksCard({ books, keys }, ui) {
  const RARITIES = [['', '全部'], ['starred', '★'], ...[3, 2, 1, CURSED].map((rarity) => [String(rarity), rarityOf(rarity)])];
  const { rarity = '' } = ui.local;
  const shown = books.filter((book) => rarity === '' || (rarity === 'starred' ? book.isStarred : String(book.rarity) === rarity));
  const total = books.reduce((sum, { count }) => sum + count, 0);
  return titled(
    '导本',
    null,
    ui.now,
    h('ul', { className: 'chips' }, keys.map(({ label, amount, text }) => h('li', { className: amount > 0 ? 'tag good' : 'tag faded' }, `${amount > 0 ? '✓' : '·'} ${label}${text && ` ${text}`}`))),
    detail(`一共 ${total} 本。`),
    books.length > 0 && segments('看哪种导本', 'book-rarity', RARITIES, rarity, (value) => ui.set({ rarity: value })),
    h('ul', { className: 'rows order' }, shown.map(({ id, name, count, isStarred, rarity: kind }) => h('li', {}, h('span', { className: kind === CURSED ? 'bad' : '' }, name, h('small', {}, rarityOf(kind))), h('span', {}, `×${count}`), toggle('★', `star:${id}`, isStarred, () => ui.edit('dungeon', 'toggleStar', id), { ariaLabel: `${isStarred ? '取消标星' : '标星'}「${name}」`, title: '标星的排在最前面' })))),
    books.length === 0 && detail('还没有拿到导本，或者还没在游戏里打开过导本的列表。'),
  );
}

function shopCard({ shop }, { now }) {
  if (shop.length === 0) return null;
  return titled('商店', null, now, h('ul', { className: 'rows' }, shop.map(({ text, price, isSold, count, rarity }) => h('li', { className: isSold ? 'faded' : '' }, h('span', {}, text, h('small', {}, [rarityOf(rarity), count > 0 && `手上有 ${count} 本`].filter(Boolean).join(' · '))), h('span', { className: 'muted' }, isSold ? '买过了' : String(price))))));
}

/** @type {import('./host.js').Page} */
export const dungeon = {
  id: 'dungeon',
  keys: ['dungeon'],
  render(data, ui) {
    const view = viewDungeon(data.dungeon);
    if (!view) return [waiting('肉鸽', '在游戏里进沙盒的迷宫，这里会画出地图，列出拿到的导本、队伍的 HP 和商店。')];
    return [mapCard(view, ui), partyCard(view, ui), booksCard(view, ui), shopCard(view, ui), controls(riskyButton('清掉这一局', 'clear-dungeon', () => ui.edit('dungeon', 'clear')))];
  },
};
