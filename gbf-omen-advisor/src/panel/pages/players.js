/**
 * 玩家：标记过的人，写备注、打分。
 */
import { formatAgo } from '../../core/clock.js';
import { card, h } from '../dom.js';
import { controls, detail, downloadLink, field, filePicker, note, riskyButton, titled, toggle, waiting } from './parts.js';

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
    field('备注', `comment:${player.id}`, player.comment, (comment) => change({ comment }), { className: 'full' }),
  );
}

/** @type {import('./host.js').Page} */
export const players = {
  id: 'players',
  keys: ['players'],
  render({ players: list }, ui) {
    const transfer = titled(
      '标记的玩家',
      null,
      ui.now,
      detail('在「战况」页的名单里可以标记。下次在房间里遇到，会显示这里的分数和备注。'),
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
    return [transfer, ...(list.length > 0 ? list.map((player) => playerCard(player, ui)) : [waiting('还没有标记过谁', '进多人战之后，在「战况」页点名字旁边的「标记」。')])];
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
