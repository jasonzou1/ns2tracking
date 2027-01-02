/**
 * 编队：看过的队伍、两支队伍比较、每个副本打过的配置。
 */
import { formatAgo, formatDuration, formatMoment } from '../../core/clock.js';
import { formatCount, formatDamage } from '../../core/labels.js';
import { currentParty, listParties, SOURCES } from '../../core/pages/current.js';
import { elementOfParty, listLoadouts, viewLoadouts } from '../../core/pages/loadouts.js';
import { comparables, compareParties, partyAsText, usualPair, viewParty } from '../../core/party-view.js';
import { card, foldable, h, table } from '../dom.js';
import { crowd, gameImage, named } from '../game-image.js';
import { button, choose, controls, copyButton, detail, note, pictureButtons, riskyButton, segments, titled, toggle, waiting } from './parts.js';
import { memberList, summonList, swapRows, totalTable, weaponTable } from './party-parts.js';

const HOW = '在游戏里打开编队页，就会记下看到的队伍，保留最近 12 支。';
const HOW_NOW = '进一场战斗，这里就会显示带的是哪支队伍。';

/** 名字、角色详细页、玩家在「计算」页给图标指定过的含义。 */
const knownFrom = ({ characters, names, calculator }) => ({ characters, names, icons: calculator?.icons ?? {} });

/* ---------- 队伍 ---------- */

const PARTIAL = '只从战斗里读到了队员、召唤石和主手武器。在游戏里打开一次这支队伍的编队页，就能补上其他武器和武器技能的合计。';
const STALE = '后备或者召唤石和看编队页的时候不一样了，武器盘可能也换过。在游戏里打开一次这支队伍的编队页就会更新。';

/** 选哪支队伍来看。不选就一直跟着现在用的那支。 */
function partyChoice(parties, chosen, current, ui) {
  const label = ({ id, name, at }) => (id === current?.party.id ? `${name}（现在用的）` : `${name}（${formatAgo(at, ui.now)}看的）`);
  return choose('看哪支队伍', 'party', parties.map((party) => [party.id, label(party)]), chosen.id, (id) => ui.set({ partyId: id === current?.party.id ? '' : id }));
}

/** 为什么说它是现在用的，还缺什么。 */
const sourceLines = ({ from, at, isStale, party }, now) => [
  detail(`现在用的队伍：${formatAgo(at, now)}，${SOURCES[from]}。`),
  party.isPartial && h('p', { className: 'detail warn' }, PARTIAL),
  isStale && h('p', { className: 'detail warn' }, STALE),
];

/** 只有读过编队页的队伍才有的：游戏给的预测伤害。 */
const estimateTiles = ({ estimate, place }) => [
  h(
    'dl',
    { className: 'tiles' },
    [['对有利属性', estimate.strong], ['对普通属性', estimate.even]].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value > 0 ? formatCount(value) : '不知道'))),
  ),
  detail([place, '游戏给的预测伤害'].filter(Boolean).join(' · ')),
];

function partyView(data, ui) {
  const current = currentParty(data);
  const parties = listParties(data).filter(({ gear }) => gear);
  if (parties.length === 0) return [waiting('还没有队伍', `${HOW}${HOW_NOW}`)];
  const chosen = parties.find(({ id }) => id === ui.local.partyId) ?? parties[0];
  const view = viewParty(chosen, knownFrom(data));
  return [
    titled(
      view.name,
      view.at,
      ui.now,
      parties.length > 1 && controls(partyChoice(parties, chosen, current, ui)),
      chosen === current?.party && sourceLines(current, ui.now),
      !view.isPartial && estimateTiles(view),
      controls(
        copyButton('复制成文字', 'copy-party', () => partyAsText(view)),
        pictureButtons(view.name, { columns: 2 }),
        !view.isPartial && [
          button('存下来比较', 'keep-party', () => {
            ui.edit('snapshots', 'add', chosen);
            ui.set({ saved: chosen.id });
          }, { title: '编队页每次打开都会更新。先存一份现在的样子，改完之后到「比较」里看差多少' }),
          riskyButton('从列表里去掉', 'remove-party', () => ui.edit('parties', 'remove', chosen.id)),
        ],
      ),
      ui.local.saved === chosen.id && h('p', { className: 'note', role: 'status' }, '存好了，在「比较」里可以选。'),
    ),
    titled('队员', null, ui.now, memberList(view.members, ui, 'party'), note('觉醒和指环在编队页上就有；自动技能、EX 强化、耳环和神器要在游戏里点开过角色的详细页才知道。')),
    titled('武器', null, ui.now, view.weapons.length > 0 && weaponTable(view.weapons, ui, 'party'), view.isPartial && detail('其他武器还没读到。')),
    titled('召唤石', null, ui.now, summonList(view.summons)),
    !view.isPartial && titled('合计', null, ui.now, totalTable(view.totals)),
  ];
}

/* ---------- 比较 ---------- */

const signed = (diff, unit) => `${diff > 0 ? '▲ +' : '▼ −'}${formatCount(Math.abs(diff))}${unit}`;
const differenceCell = ({ diff, unit = '' }) => (diff === 0 ? h('span', { className: 'muted' }, '一样') : h('span', { className: diff > 0 ? 'good' : 'bad' }, signed(diff, unit)));
const amount = (value, unit = '') => `${formatCount(value)}${unit}`;
const differenceRow = (row) => [named(gameImage(row.picture, row.label, { className: 'ribbon' }), row.label), amount(row.before, row.unit), h('span', {}, amount(row.after, row.unit), row.isMax && h('span', { className: 'cap', title: '已经到上限' }, '满')), differenceCell(row)];

const swapList = ({ label, removed, added }) => [h('h3', { className: 'section' }, label), h('ul', { className: 'rows' }, swapRows(removed, '换下', 'bad'), swapRows(added, '换上', 'good'))];

function compareView(data, ui) {
  const choices = comparables(data.parties, data.snapshots, ui.now);
  const usual = usualPair(choices);
  if (!usual) return [waiting('还没有可以比较的', `${HOW}改了武器之后会自动留着改之前的样子；也可以在「队伍」里先存一份。`)];
  const keyOf = (slot, usualKey) => (choices.some(({ key }) => key === ui.local[slot]) ? ui.local[slot] : usualKey);
  const [beforeKey, afterKey] = [keyOf('before', usual[0]), keyOf('after', usual[1])];
  const partyOf = (wanted) => choices.find(({ key }) => key === wanted).party;
  const { estimate, totals, swaps } = compareParties(partyOf(beforeKey), partyOf(afterKey), knownFrom(data));
  const [changed, same] = [totals.filter(({ diff }) => diff !== 0), totals.filter(({ diff }) => diff === 0)];
  const options = choices.map(({ key, label }) => [key, label]);
  const pick = (label, slot, value) => h('label', { className: 'pair' }, h('span', { className: 'muted' }, label), choose(label, `compare-${slot}`, options, value, (key) => ui.set({ [slot]: key })));
  return [
    titled('比较', null, ui.now, pick('之前', 'before', beforeKey), pick('之后', 'after', afterKey), controls(button('对调', 'swap', () => ui.set({ before: afterKey, after: beforeKey })))),
    titled(
      '差多少',
      null,
      ui.now,
      table(['', '之前', '之后', '差'], [...estimate, ...changed].map(differenceRow), { className: 'counts' }),
      changed.length === 0 && detail('武器技能的合计都一样。'),
      same.length > 0 && foldable(ui, 'compare-same', `一样的合计 ${same.length} 项`, table(['', '之前', '之后', '差'], same.map(differenceRow), { className: 'counts' })),
      note('前两行是游戏给的预测伤害。想知道上限、连击这些对实际伤害的影响，到「计算」里比。'),
    ),
    titled('换了什么', null, ui.now, swaps.length > 0 ? swaps.map(swapList) : detail('武器、召唤石和队员都一样。')),
    data.snapshots.length > 0 && snapshotCard(data, ui),
  ];
}

const snapshotCard = ({ snapshots }, { now, edit }) =>
  titled('存下来的', null, now, h('ul', { className: 'rows' }, snapshots.map(({ key, at, party }) => h('li', {}, h('span', {}, party.name, h('small', {}, formatMoment(at, now))), riskyButton('删掉', `remove-saved:${key}`, () => edit('snapshots', 'remove', key))))));

/* ---------- 打过的配置 ---------- */

const resultRow = (now) => (result) =>
  [
    h('span', {}, formatMoment(result.at, now), (result.isSolo || result.isReloaded) && h('small', {}, [result.isSolo && '单人', result.isReloaded && '中途刷新过'].filter(Boolean).join(' · '))),
    String(result.turn),
    formatDuration(result.elapsed),
    result.speed ? formatDamage(result.speed) : '',
  ];

function loadoutCard(loadout, data, ui) {
  const view = viewParty(loadout.party, knownFrom({ ...data, characters: {} }));
  const scope = `loadout:${loadout.key}`;
  return titled(
    view.name,
    null,
    ui.now,
    detail(`打过 ${loadout.runs} 次 · `, crowd(view.members.filter(({ role }) => role !== 'bench'))),
    table(['时间', '回合', '用时', '每分钟'], loadout.results.map(resultRow(ui.now)), { className: 'counts' }),
    foldable(ui, `${scope}:grid`, '武器和召唤石', weaponTable(view.weapons, ui, scope), summonList(view.summons)),
    controls(copyButton('复制成文字', `copy:${loadout.key}`, () => partyAsText(view)), riskyButton('删掉', `remove:${loadout.key}`, () => ui.edit('loadouts', 'remove', loadout.key))),
  );
}

function loadoutView(data, ui) {
  const { current, quests } = viewLoadouts(data.loadouts);
  if (quests.length === 0) return [waiting('还没有打过的配置', '看过编队页、再打完一场并打开结算页，就会记下这场用的是哪支队伍、打得怎么样。只存你自己的，存在这台电脑上。')];
  const { isSolo = false, isFastest = false, element = '' } = ui.local;
  const questId = quests.some(({ id }) => id === ui.local.questId) ? ui.local.questId : (current ?? quests[0].id);
  const elements = [...new Set(data.loadouts.list.filter((loadout) => loadout.questId === questId).map(({ party }) => elementOfParty(party)))].filter(Boolean);
  const found = listLoadouts(data.loadouts, { questId, isSolo, isFastest, element: elements.includes(element) ? element : '' });
  return [
    titled(
      '打过的配置',
      null,
      ui.now,
      questId === current && detail('正要进的就是这个副本。'),
      controls(choose('副本', 'loadout-quest', quests.map(({ id, name, count }) => [id, `${name}（${count} 套）`]), questId, (id) => ui.set({ questId: id }))),
      controls(
        elements.length > 1 && choose('属性', 'loadout-element', [['', '全部属性'], ...elements.map((label) => [label, label])], element, (label) => ui.set({ element: label })),
        toggle('只看单人', 'loadout-solo', isSolo, () => ui.set({ isSolo: !isSolo })),
        toggle('打得快的在前', 'loadout-fast', isFastest, () => ui.set({ isFastest: !isFastest })),
      ),
    ),
    ...(found.length > 0 ? found.map((loadout) => loadoutCard(loadout, data, ui)) : [card('quiet', detail('没有符合的配置。'))]),
  ];
}

/* ---------- 入口 ---------- */

const VIEWS = { party: { label: '队伍', render: partyView }, compare: { label: '比较', render: compareView }, loadouts: { label: '打过的配置', render: loadoutView } };

/** @type {import('./host.js').Page} */
export const party = {
  id: 'party',
  keys: ['parties', 'current', 'snapshots', 'characters', 'names', 'loadouts', 'calculator'],
  render(data, ui) {
    const view = ui.local.view ?? 'party';
    const tabs = segments('看什么', 'party-view', Object.entries(VIEWS).map(([id, { label }]) => [id, label]), view, (next) => ui.set({ view: next }));
    return [card('switch', tabs), ...VIEWS[view].render(data, ui)];
  },
};
