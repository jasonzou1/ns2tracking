/**
 * 玩家：自己放出去的友招；标记过的人，写备注、打分。
 */
import { formatAgo } from '../../core/clock.js';
import { supportsAsText, viewSupports } from '../../core/pages/profile.js';
import { card, h } from '../dom.js';
import { gameImages } from '../game-image.js';
import { controls, copyButton, detail, downloadLink, facts, field, filePicker, note, pictureButtons, riskyButton, titled, toggle, waiting } from './parts.js';

const STARS = [1, 2, 3, 4, 5];

function playerCard(player, { now, edit }) {
  const change = (part) => edit('players', 'edit', { id: player.id, ...part });
  // 再点一次同样的分数就取消。
  const stars = STARS.map((value) => toggle('★', `rating:${player.id}:${value}`, value <= player.rating, () => change({ rating: value === player.rating ? 0 : value }), { ariaLabel: `${value} 分` }));
  return card(
    '',
    h('div', { className: 'title' }, h('h2', {}, player.name || '（没有名字）'), h('span', { className: 'muted age' }, player.at > 0 && `${formatAgo(player.at, now)}标记`)),
    detail([player.rank && `Rank ${player.rank}`, `ID ${player.id}`].filter(Boolean).join(' · ')),
    controls(
      h('div', { className: 'segments stars', role: 'group', ariaLabel: `给 ${player.name} 打几分` }, stars),
      riskyButton('删掉', `unmark:${player.id}`, () => edit('players', 'remove', player.id)),
    ),
    field('备注', `comment:${player.id}`, player.comment, (comment) => change({ comment }), { className: 'stretched' }),
  );
}

/** 一排友招：有图时照游戏里的样子横着排，没有就一行一个名字。 */
function supportRow(items) {
  const images = gameImages(items);
  if (!images.some(Boolean)) return h('span', { lang: 'ja' }, items.map(({ name }) => h('span', { className: 'line' }, name)));
  return h('ol', { className: 'board', lang: 'ja' }, items.map(({ name }, i) => h('li', { title: name }, images[i], h('span', { className: 'name' }, name))));
}

function supportCard({ profile }, { now }) {
  if (profile.at === null) return waiting('我的友招', '在游戏里打开自己的资料页，这里会列出放出去的好友召唤石，可以复制成文字发给别人。');
  const rows = viewSupports(profile).map(({ label, items }) => [label, supportRow(items)]);
  const element = titled(
    '我的友招',
    profile.at,
    now,
    detail([profile.name, profile.id && `ID ${profile.id}`].filter(Boolean).join(' · ')),
    rows.length > 0
      ? facts(rows)
      : detail(profile.supports ? '没有放友招。放了却没有显示的话，在游戏里再打开一次自己的资料页。' : '友招没有读出来，这一页的格式插件还不认识。可以把「设置」里「有些页面没读全」的内容复制了发给开发者。'),
    controls(copyButton('复制友招', 'copy-supports', () => supportsAsText(profile)), pictureButtons('友招', { pick: () => [element] }), profile.id && copyButton('复制 ID', 'copy-id', () => profile.id)),
  );
  return element;
}

/** @type {import('./host.js').Page} */
export const players = {
  id: 'players',
  keys: ['players', 'profile'],
  render({ players: list, profile }, ui) {
    const transfer = titled(
      '标记的玩家',
      null,
      ui.now,
      detail('在「战斗」页的「房间里的人」里可以标记。下次在房间里遇到，会显示这里的分数和备注。'),
      controls(
        filePicker('导入', 'import-players', '.json,application/json', (text) => {
          const read = parse(text);
          ui.set({ message: read ? `读到 ${read.length} 个人。` : '这个文件里没有玩家名单。' });
          if (read) ui.edit('players', 'merge', read);
        }),
        list.length > 0 && downloadLink('导出', 'export-players', 'gbf-omen-advisor-players.json', () => JSON.stringify(list, null, 1)),
      ),
      ui.local.message && h('p', { className: 'note', role: 'status' }, ui.local.message),
      note('只存在这台电脑上，不会上传，对方也不会知道。'),
    );
    return [supportCard({ profile }, ui), transfer, ...(list.length > 0 ? list.map((player) => playerCard(player, ui)) : [waiting('还没有标记过谁', '进多人战之后，在「战斗」页的「房间里的人」里点「标记」。')])];
  },
};

function parse(text) {
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}
