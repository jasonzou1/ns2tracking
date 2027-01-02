/**
 * 从游戏带入：现在用的编队、最近打过的 Boss。没有自己排过、选过时，一直跟着走。
 */
import { formatAgo } from '../../core/clock.js';
import { SOURCES } from '../../core/pages/current.js';
import { card, foldable, h } from '../../panel/dom.js';
import { button, detail } from '../../panel/pages/parts.js';

const HOW = '在游戏里打开一次编队页，或者进一场战斗，这里就能带入现在用的编队和正在打的 Boss。只读取，不会改动游戏里的编队。';

const line = (label, name, source, isFollowing, bring) =>
  h('li', {}, h('h3', {}, label), h('div', { className: 'what' }, h('strong', {}, name), h('small', {}, source)), isFollowing ? h('span', { className: 'following' }, '✓ 正在用') : bring);

export function followCard(app, ui) {
  const { inUse, lastMet, settings } = app;
  const title = h('h2', {}, '从游戏带入');
  if (!inUse && !lastMet) return card('follow', title, detail(HOW));
  const now = Date.now();
  const [needsTeam, needsFoe] = [inUse && settings.team !== null, lastMet && app.foe().foe.id !== lastMet.id];
  const bring = ({ team = false, foe = false }) =>
    ui.change(() => {
      if (team) app.useTeam(null);
      if (foe) settings.boss = '';
    });
  return card(
    'follow',
    h('div', { className: 'title' }, title, needsTeam && needsFoe && button('编队和 Boss 一起带入', 'follow-both', () => bring({ team: true, foe: true }), { className: 'strong' })),
    h(
      'ul',
      { className: 'sources' },
      inUse && line('编队', inUse.party.name, `${formatAgo(inUse.at, now)}，${SOURCES[inUse.from]}`, !needsTeam, button('带入编队', 'follow-team', () => bring({ team: true }), { title: '换成游戏里现在用的编队。自己排的要留着的话，先在「换一套编队」里存下来' })),
      lastMet && line('Boss', lastMet.name, `${formatAgo(lastMet.at, now)}打过`, !needsFoe, button('带入 Boss', 'follow-foe', () => bring({ foe: true }))),
    ),
    !needsTeam && inUse && inUse.notes.length > 0 && foldable(ui, 'follow-notes', `这支编队有 ${inUse.notes.length} 处是估计的或者没带进来`, h('ul', { className: 'plain' }, inUse.notes.map((text) => h('li', {}, text)))),
    !needsTeam && inUse && detail('游戏里换了编队，这里会跟着换。改动任何一格之后就变成自己的，不再跟着换。'),
  );
}
