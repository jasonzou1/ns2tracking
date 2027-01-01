/**
 * 抽卡：卡池的概率、抽到过什么、照概率模拟着抽。都不会真的去抽。
 */
import { formatCount } from '../../core/labels.js';
import { canSimulate, chanceOf, countPrizes, DRAWS_PER_TEN, prizePicture, simulate, sumRecords } from '../../core/pages/gacha.js';
import { toNumber } from '../../core/pages/read.js';
import { card, foldable, h, table } from '../dom.js';
import { gameImages, named, WIDE } from '../game-image.js';
import { button, choose, controls, detail, field, note, riskyButton, segments, titled, waiting } from './parts.js';

const STONES_PER_DRAW = 300;
/** 抽满一井要多少次。 */
const SPARK = 300;
const HOW = '在游戏里打开抽卡页，再点「出現率」（两张表：平时的，和十连最后一抽的）。';
const KINDS = { weapon: '武器', summon: '召唤石' };
/** 没展开时只列最前面的。 */
const SHOWN = 12;

const percent = (rate, digits = 2) => `${(rate * 100).toFixed(digits)}%`;
/** 机会接近必中时多写几位，不写成 100%。 */
const chanceText = (chance) => (chance > 0.999 ? '99.9% 以上' : percent(chance, 1));
const periodOf = ({ start, end }) => [start, end].filter(Boolean).join(' ～ ');
/** 奖品的图和名字，一一对应；`describe` 写名字后面的东西。 */
function prizeNames(prizes, describe) {
  const images = gameImages(prizes.map((prize) => ({ name: prize.name, picture: prizePicture(prize) })), { className: 'art', sizes: WIDE });
  return prizes.map((prize, i) => named(images[i], prize.name, describe(prize)));
}
const describePrize = ({ character, kind, isPickup }) => [isPickup && h('span', { className: 'cap', title: '概率提升中' }, 'UP'), h('small', {}, character ? `加入 ${character}` : KINDS[kind])];

/* ---------- 卡池 ---------- */

function poolView({ gacha }, ui) {
  const { pool, rates } = gacha;
  const usual = rates[1] ?? rates[2];
  if (!usual) return [pool && titled('现在的卡池', pool.at, ui.now, detail(periodOf(pool))), waiting('还没有概率', HOW)];
  const { kind = '', search = '', isAll = false } = ui.local;
  const draws = Math.min(9999, Math.max(1, toNumber(ui.local.draws) ?? SPARK));
  const found = usual.ssr.filter((prize) => (!kind || prize.kind === kind) && (!search || `${prize.name}${prize.character}`.includes(search.trim())));
  const shown = isAll ? found : found.slice(0, SHOWN);
  const sum = usual.ssr.reduce((total, { rate }) => total + rate, 0);
  const names = prizeNames(shown, describePrize);
  return [
    titled(
      '现在的卡池',
      usual.at,
      ui.now,
      pool && detail(periodOf(pool)),
      h('dl', { className: 'tiles' }, [['SSR', sum], ['SR', usual.sr], ['R', usual.r]].map(([label, rate]) => h('div', {}, h('dt', {}, label), h('dd', {}, percent(rate))))),
      !rates[1] && note('只读到十连最后一抽的概率。再点开平时的那张表，下面的机会才准。'),
      rates[1] && !rates[2] && note('还没读到十连最后一抽的概率，先都按平时的算。'),
    ),
    titled(
      '至少抽到一个的机会',
      null,
      ui.now,
      controls(
        h('label', { className: 'inline' }, '抽', field('抽几次', 'draws', draws, (value) => ui.set({ draws: value }), { inputMode: 'numeric', size: 5 }), `次（${formatCount(draws * STONES_PER_DRAW)} 宝晶石）`),
        choose('看哪种', 'prize-kind', [['', '武器和召唤石'], ...Object.entries(KINDS)], kind, (value) => ui.set({ kind: value })),
        field('找名字', 'prize-search', search, (value) => ui.set({ search: value }), { size: 10 }),
      ),
      shown.length > 0
        ? table(['SSR', '每抽', `${draws} 抽`], shown.map((prize, i) => [names[i], percent(prize.rate, 3), chanceText(chanceOf(rates, prize.id, draws))]), { className: 'counts' })
        : detail('没有符合的。'),
      found.length > SHOWN && controls(button(isAll ? '只看前面的' : `全部 ${found.length} 种`, 'all-prizes', () => ui.set({ isAll: !isAll }))),
      note('十连的最后一抽按另一张概率表算。井（300 抽换一个）不算在内。'),
    ),
  ];
}

/* ---------- 模拟 ---------- */

function prizeList(prizes, describe = describePrize) {
  const counted = countPrizes(prizes);
  const names = prizeNames(counted, describe);
  return h('ul', { className: 'rows' }, counted.map(({ count }, i) => h('li', {}, names[i], h('span', {}, `×${count}`))));
}

function simulationView({ gacha }, ui) {
  if (!canSimulate(gacha)) return [waiting('还不能模拟', `${HOW}两张表都看过才知道怎么抽。`)];
  const { result = null } = ui.local;
  const draw = (times) => () => ui.set({ result: simulate(gacha.rates, times, result) });
  const expected = gacha.rates[1].ssr.reduce((total, { rate }) => total + rate, 0);
  return [
    titled(
      '模拟抽卡',
      null,
      ui.now,
      detail('照读到的概率在这台电脑上随机，不会真的去抽，和游戏里的结果没有关系。'),
      controls(button('抽一次十连', 'simulate-ten', draw(1)), button('一口气抽满一井', 'simulate-spark', draw(SPARK / DRAWS_PER_TEN)), result && button('重新来', 'simulate-clear', () => ui.set({ result: null }))),
      result &&
        h('dl', { className: 'tiles', role: 'status' }, [
          ['抽了', `${formatCount(result.draws)} 次`],
          ['花掉', `${formatCount(result.draws * STONES_PER_DRAW)} 石`],
          ['SSR', `${result.ssr.length} 个`],
          ['出率', percent(result.ssr.length / result.draws)],
        ].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value)))),
      result && detail(`平时 SSR 的概率是 ${percent(expected)}。`),
    ),
    result && titled('最后一次十连', null, ui.now, detail(`SSR ${result.last.ssr.length} · SR ${result.last.sr} · R ${result.last.r}`), result.last.ssr.length > 0 && prizeList(result.last.ssr)),
    result?.ssr.length > 0 && titled('一共抽到的 SSR', null, ui.now, prizeList(result.ssr)),
  ];
}

/* ---------- 记录 ---------- */

function recordCard(record, ui) {
  const { draws, ssr, rate } = sumRecords([record]);
  return titled(
    periodOf(record) || '卡池',
    null,
    ui.now,
    detail(`${draws} 抽 · SSR ${ssr} 个 · 出率 ${percent(rate ?? 0)}${record.used !== null ? ` · 井 ${record.used}/${SPARK}` : ''}`),
    record.ssr.length > 0 && foldable(ui, `record:${record.key}`, '抽到的 SSR', prizeList(record.ssr, ({ isNew }) => isNew && h('span', { className: 'cap' }, '新'))),
    controls(riskyButton('删掉', `remove-record:${record.key}`, () => ui.edit('gacha', 'removeRecord', record.key))),
  );
}

function recordsView({ gacha: { records } }, ui) {
  if (records.length === 0) return [waiting('还没有抽卡记录', '从现在开始，每次抽卡的结果会按卡池记在这里，只存在这台电脑上。以前抽的读不到。')];
  const { draws, ssr, rate } = sumRecords(records);
  return [titled('一共', null, ui.now, h('dl', { className: 'tiles' }, [['抽了', `${formatCount(draws)} 次`], ['SSR', `${ssr} 个`], ['出率', percent(rate ?? 0)]].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))))), ...records.map((record) => recordCard(record, ui))];
}

/* ---------- 入口 ---------- */

const VIEWS = { pool: { label: '概率', render: poolView }, simulate: { label: '模拟', render: simulationView }, records: { label: '记录', render: recordsView } };

/** @type {import('./host.js').Page} */
export const gacha = {
  id: 'gacha',
  keys: ['gacha'],
  render(data, ui) {
    const view = ui.local.view ?? 'pool';
    const tabs = segments('看什么', 'gacha-view', Object.entries(VIEWS).map(([id, { label }]) => [id, label]), view, (next) => ui.set({ view: next }));
    return [card('switch', tabs), ...VIEWS[view].render(data, ui)];
  },
};
