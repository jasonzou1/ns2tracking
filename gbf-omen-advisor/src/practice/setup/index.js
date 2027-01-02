/**
 * 编队页：左边是对手、队员、武器盘、召唤石和各种设定，右边挑东西放进选中的格子。
 */
import { h, replaceContent } from '../../panel/dom.js';
import { button } from '../../panel/pages/parts.js';
import { createOffer } from '../offer.js';
import { hideTip } from '../tooltip.js';
import { membersCard, summonsCard, weaponsCard } from './board.js';
import { itemBrowser } from './browser.js';
import { followCard } from './follow.js';
import { foeBrowser, foeCard } from './foes.js';
import { optionsCard, sumCard, teamsCard, totalsForm } from './numbers.js';
import { nextEmpty } from './slots.js';

/** @param {{start: () => void}} actions */
export function openSetup(app, { start }) {
  const board = h('div', { className: 'board' });
  const browser = h('aside', { className: 'browser', ariaLabel: '挑东西' });
  const root = h('main', { className: 'setup' }, board, browser);
  const filters = {};
  const offer = createOffer(app);

  const ui = {
    slot: { list: 'bosses', index: 0 },
    /** 对手那一栏看的是哪一页。 */
    foeTab: 'list',
    openSections: new Set(),
    onToggle: () => render(),
    /** 主角的属性，写着「跟随主手武器」的显示成它。 */
    element: 'none',
    /** 每种东西各记一份搜索条件。 */
    filter: (kind) => (filters[kind] ??= { text: '', element: '', weapon: '' }),
    pick(list, index) {
      ui.slot = { list, index };
      render();
      // 窄的时候右边那一栏排在下面，要滚过去才看得到。
      if (browser.offsetTop > board.offsetTop) browser.scrollIntoView({ block: 'start' });
    },
    /** 改设置。 */
    change(work) {
      work();
      app.save();
      render();
    },
    edit(work) {
      app.editTeam(work);
      render();
    },
    useTeam: (team) => ui.change(() => app.useTeam(team)),
    /** 主角只能在第一格，其他人不能在第一格。 */
    fits: (list, index, id) => list !== 'members' || Boolean(app.catalog.find('characters', id)?.leader) === (index === 0),
    canSwap: (list, from, to) => {
      const slots = app.team()[list];
      return ui.fits(list, to, slots[from]) && (slots[to] === null || ui.fits(list, from, slots[to]));
    },
    swap: (list, from, to) =>
      ui.edit((team) => {
        const slots = team[list];
        [slots[from], slots[to]] = [slots[to], slots[from]];
        if (list === 'members') [team.typed[from], team.typed[to]] = [team.typed[to], team.typed[from]];
      }),
    /** 放进选中的格子；原来是空的，就接着选下一个空格子，可以一路点下去。 */
    place(id) {
      const { list, index } = ui.slot;
      const wasEmpty = app.team()[list][index] === null;
      app.editTeam((team) => {
        team[list][index] = id;
        if (list !== 'members') return;
        delete team.typed[index];
        // 自己选的主角，用最近一场带的技能。
        if (index === 0) team.leader = null;
      });
      if (wasEmpty) ui.slot = { list, index: nextEmpty(app.team(), list, index) };
      render();
    },
  };

  function render() {
    hideTip();
    const team = app.team();
    const { foe, sources } = app.foe();
    const [main] = team.weapons;
    ui.element = team.grid === 'totals' ? team.totals.element : (app.catalog.find('weapons', main)?.element ?? 'fire');
    const isReady = app.canStart;
    offer.render(isReady ? app.setup() : null);
    replaceContent(
      board,
      followCard(app, ui),
      foeCard(app, ui, foe),
      h('div', { className: 'go' }, button('开始战斗', 'start', start, { className: 'strong big', disabled: !isReady }), !isReady && h('span', { className: 'muted' }, '至少要有一名队员')),
      offer.root,
      teamsCard(app, ui),
      membersCard(app, ui, team),
      weaponsCard(app, ui, team, totalsForm(ui, team)),
      summonsCard(app, ui, team),
      sumCard(app, ui, team),
      optionsCard(app, ui, team),
    );
    const top = browser.scrollTop;
    replaceContent(browser, ...[ui.slot.list === 'bosses' ? foeBrowser(app, ui, { foe, sources }) : itemBrowser(app, ui, team)].flat());
    browser.scrollTop = top;
  }

  return { root, refresh: render };
}
