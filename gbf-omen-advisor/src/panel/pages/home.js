/**
 * 主页：资源、点数、今天打了什么、活动做到哪了。
 */
import { h } from '../dom.js';
import { HOME_CARDS, orderCards } from '../../core/pages/layout.js';
import { titled } from './parts.js';
import { CARDS } from './home-cards.js';

const STORES = ['wallet', 'points', 'goals', 'daily', 'quests', 'raids', 'skips', 'expedition', 'elixirs', 'events'];

/** @type {import('./host.js').Page} */
export const home = {
  id: 'home',
  keys: ['layout', ...STORES],
  render(data, ui) {
    const shown = orderCards(data.layout).filter(({ isHidden }) => !isHidden);
    const cards = shown.map(({ id }) => ({ id, content: CARDS[id](data, ui) }));
    const unread = cards.filter(({ content }) => content === null);
    return [
      ...cards.flatMap(({ content }) => content ?? []),
      unread.length > 0 &&
        titled(
          '还没读到的',
          null,
          ui.now,
          h('p', { className: 'detail' }, '去游戏里打开下面的页面，这里就会显示。插件自己不会去查。'),
          h('dl', { className: 'facts' }, unread.flatMap(({ id }) => [h('dt', {}, HOME_CARDS[id].label), h('dd', {}, HOME_CARDS[id].source)])),
        ),
    ];
  },
};
