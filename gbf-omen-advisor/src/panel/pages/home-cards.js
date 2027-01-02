/**
 * 主页的每张卡片。返回 null 表示还没读到资料。
 */
import { formatAgo, formatLeft, formatMoment } from '../../core/clock.js';
import { formatCount } from '../../core/labels.js';
import { viewDaily } from '../../core/pages/daily.js';
import { ELIXIRS, elixirsAsText, viewElixirs } from '../../core/pages/elixirs.js';
import { viewEvents } from '../../core/pages/events.js';
import { ABILITIES, planExpedition, viewExpedition } from '../../core/pages/expedition.js';
import { viewGoals } from '../../core/pages/goals.js';
import { viewPoints } from '../../core/pages/points.js';
import { viewRaids, viewSkips } from '../../core/pages/raids.js';
import { DRAWS_PER_SPARK, viewWallet } from '../../core/pages/wallet.js';
import { foldable, h, table } from '../dom.js';
import { gameImages, named, WIDE, withImages } from '../game-image.js';
import { button, controls, copyButton, detail, facts, field, meters, note, titled, toggle } from './parts.js';

/* ---------- 抽卡资源 ---------- */

function walletCard({ wallet }, { now, edit }) {
  const view = viewWallet(wallet, now);
  if (!view) return null;
  const { at, stones, single, ten, draws, sparks, rest, day } = view;
  return titled(
    '抽卡资源',
    at,
    now,
    h('p', { className: 'total' }, h('strong', {}, `${formatCount(draws)} 抽`), sparks > 0 && h('span', { className: 'good' }, `够 ${sparks} 井`), h('span', { className: 'muted' }, `离${sparks > 0 ? '下' : ''}一井还差 ${DRAWS_PER_SPARK - rest} 抽`)),
    h('progress', { value: rest, max: DRAWS_PER_SPARK, ariaLabel: '攒到下一井的进度' }),
    detail(`宝晶石 ${formatCount(stones)} · 单抽券 ${single} · 十连券 ${ten}`),
    controls(
      day !== null && h('span', { className: 'muted' }, `攒到第 ${day} 天`),
      button(day === null ? '从今天开始数天数' : '从今天重新数', 'wallet-restart', () => edit('wallet', 'restart')),
      day !== null && button('不数了', 'wallet-stop', () => edit('wallet', 'stopCounting')),
    ),
  );
}

/* ---------- 点数、素材 ---------- */

function pointsCard({ points }, { now }) {
  const view = viewPoints(points);
  if (!view) return null;
  const { at, rows, unread, older } = view;
  return titled(
    '点数',
    at,
    now,
    meters(rows.flatMap(({ label, parts }) => parts.map((part) => ({ ...part, label: `${label} ${part.label}` })))),
    older.length > 0 && note(`${older.join('、')}是${formatAgo(Math.min(...rows.map((row) => row.at)), now)}读到的，打开自己的资料页会更新。`),
    unread.length > 0 && note(`${unread.join('、')}要打开一次自己的资料页才能读到。`),
  );
}

function goalsCard({ goals }, { now }) {
  const view = viewGoals(goals);
  if (!view) return null;
  if (view.items.length === 0) return titled('素材目标', view.at, now, detail('游戏里还没有登记想要的道具。'));
  const [aimed, others] = [view.items.filter(({ goal }) => goal > 0), view.items.filter(({ goal }) => goal === 0)];
  const pictures = gameImages(aimed, { className: 'symbol' });
  return titled('素材目标', view.at, now, aimed.length > 0 && meters(aimed.map(({ name, count, goal }, i) => ({ picture: pictures[i], label: name, count, limit: goal }))), others.length > 0 && itemFacts(others));
}

/** 道具和个数。 @param {{name: string, count: number, picture: import('../../core/pictures.js').Picture|null}[]} items */
function itemFacts(items) {
  const names = withImages(items, { className: 'symbol' });
  return facts(items.map(({ count }, i) => [names[i], count]));
}

/* ---------- 今天 ---------- */

function dailyCard({ daily, quests }, ui) {
  const view = viewDaily(daily, quests.names, ui.now);
  if (!view) return null;
  const { ap, aap, bp, halves, runs, quests: played, drops } = view;
  const names = withImages(played, { className: 'art' });
  const spent = [ap > 0 && `AP ${formatCount(ap)}（约 ${halves} 瓶小红）`, aap > 0 && `沙盒 AAP ${formatCount(aap)}`, bp > 0 && `BP ${bp}`].filter(Boolean);
  return titled(
    '今天打了什么',
    null,
    ui.now,
    h('p', { className: 'total' }, h('strong', {}, `${runs} 场`), h('span', { className: 'muted' }, spent.join(' · '))),
    played.length > 0 &&
      table(
        ['副本', '次数', ''],
        played.map(({ id, name, count, isPinned }, i) => [
          names[i],
          String(count),
          toggle('钉住', `pin:${id}`, isPinned, () => ui.edit('daily', 'pin', id), { title: '每天都列出来，没打的显示 0 次', ariaLabel: `钉住「${name}」` }),
        ]),
        { className: 'counts' },
      ),
    drops.length > 0 && foldable(ui, 'daily-drops', `掉落 ${drops.length} 种`, itemFacts(drops)),
    note('日本时间早上 5 点重新开始数。'),
  );
}

/* ---------- 副本 ---------- */

/** 多人战列表里的敌人图是 `qm` 这种尺寸。 */
const RAID_LIST = ['qm', ...WIDE];
/** 这么久没更新的，写上是什么时候看到的。 */
const STALE_MS = 90_000;

function raidsCard({ raids }, { now }) {
  const view = viewRaids(raids, now);
  if (!view) return null;
  const describe = ({ hpPercent, members, limit, endsAt, seenAt }) =>
    [
      hpPercent !== null && `HP ${hpPercent}%`,
      members !== null && `${members}${limit === null ? '' : `/${limit}`} 人`,
      endsAt !== null && `还剩 ${formatLeft(endsAt - now)}`,
      now - seenAt > STALE_MS && `${formatAgo(seenAt, now)}看到的`,
    ]
      .filter(Boolean)
      .join(' · ');
  const images = gameImages(view.raids, { className: 'art', sizes: RAID_LIST });
  return titled(
    '参加中的副本',
    null,
    now,
    view.raids.length > 0 ? h('ul', { className: 'rows' }, view.raids.map((raid, i) => h('li', {}, named(images[i], raid.name, h('small', {}, describe(raid)))))) : detail('现在没有。'),
    view.unclaimed > 0 && note(`还有 ${view.unclaimed} 场打完了没看结果。`),
    view.raids.length > 0 && note('页面还开着的，HP 会一直更新；关掉了的停在最后看到的时候，打开游戏里的多人战列表会刷新。'),
  );
}

function skipsCard({ skips }, { now }) {
  const view = viewSkips(skips);
  if (!view) return null;
  const { at, total, left } = view;
  const names = withImages(left, { className: 'art' });
  return titled('扫荡', at, now, left.length > 0 ? table(['副本', '还能扫荡'], left.map(({ left: count }, i) => [names[i], `${count} 次`])) : detail(total > 0 ? '今天都扫荡完了。' : '没有可以扫荡的副本。'));
}

/* ---------- 探险队 ---------- */

function expeditionCard({ expedition }, ui) {
  const view = viewExpedition(expedition, ui.now);
  if (!view) return null;
  const { run, stamina } = view;
  const status = !run ? '现在没有在探险' : run.isFinished ? `「${run.name}」已经回来了` : `「${run.name}」还要 ${formatLeft(run.endsAt - ui.now)}，${formatMoment(run.endsAt, ui.now)} 回来`;
  return titled(
    '探险队',
    expedition.run?.at ?? expedition.stamina?.at,
    ui.now,
    h('p', { className: run?.isFinished ? 'good' : '' }, status),
    stamina && meters([{ label: '体力', ...stamina }]),
    foldable(ui, 'expedition-plan', '带谁、带什么装备', ui.openSections.has('expedition-plan') && renderPlan(planExpedition(expedition))),
  );
}

function renderPlan(plan) {
  if (!plan) return detail('去游戏里打开想去的地图，这里会按它的要求推荐。');
  const names = Object.entries(ABILITIES);
  const line = (values) => names.map(([key]) => formatCount(values[key]));
  return h(
    'div',
    {},
    plan.missing.length > 0 && detail(`还缺：${plan.missing.join('、')}。`),
    table(['', ...names.map(([, label]) => label)], [[`${plan.name} 的要求`, ...line(plan.needs)]]),
    h(
      'ol',
      { className: 'rows stacked' },
      plan.teams.map(({ crew, gear, met, short, abilities }) =>
        h(
          'li',
          {},
          h('span', {}, [...crew, ...gear].join('、')),
          h('span', { className: short === 0 ? 'good' : 'muted' }, short === 0 ? '✓ 全部满足' : `满足 ${met} 项，共差 ${formatCount(short)}`),
          h('span', { className: 'muted', title: names.map(([, label]) => label).join(' / ') }, line(abilities).join(' / ')),
        ),
      ),
    ),
  );
}

/* ---------- 回复道具 ---------- */

/** 数量，下面小字写着和前一笔的差别。 */
const withChange = ({ count, change }) => h('span', {}, formatCount(count), change !== null && change !== 0 && h('small', {}, `${change > 0 ? '+' : '−'}${formatCount(Math.abs(change))}`));

function elixirsCard({ elixirs }, ui) {
  const view = viewElixirs(elixirs);
  if (!view) return null;
  const labels = Object.values(ELIXIRS).map(({ label }) => label);
  return titled(
    '回复道具',
    view.at,
    ui.now,
    h('dl', { className: 'tiles' }, view.latest.amounts.map((amount, i) => h('div', {}, h('dt', {}, labels[i]), h('dd', {}, withChange(amount))))),
    foldable(
      ui,
      'elixirs',
      `每天的记录（${view.rows.length} 天）`,
      table(['日期', ...labels, ''], view.rows.map(({ day, amounts }) => [h('span', { className: 'whole' }, day.slice(5).replace('-', '/')), ...amounts.map(withChange), button('删', `elixir:${day}`, () => ui.edit('elixirs', 'remove', day), { ariaLabel: `删掉 ${day} 的记录` })])),
      controls(copyButton('复制成表格', 'copy-elixirs', () => elixirsAsText(elixirs))),
      note('每天打开道具页时记一笔，小字是和前一笔的差别。'),
    ),
  );
}

/* ---------- 活动 ---------- */

function eventCards({ events }, { now, edit, openSections, onToggle }) {
  const views = viewEvents(events);
  if (views.length === 0) return null;
  return views.map(({ type, label, at, numbers, missions, honorGoal }) => {
    const [done, left] = [missions.filter(({ isDone }) => isDone), missions.filter(({ isDone }) => !isDone)];
    const toMeter = ({ text, reward, count, limit }) => ({ label: reward ? `${text}（${reward}）` : text, count, limit });
    return titled(
      label,
      at,
      now,
      numbers.length > 0 && facts(numbers.map(({ label: name, value, quota }) => [name, quota ? `${formatCount(quota.count)}/${formatCount(quota.limit)}` : value])),
      type === 'teamraid' && h('label', { className: 'inline' }, '目标贡献 ', field('不设目标', 'honor-goal', honorGoal, (value) => edit('events', 'setHonorGoal', value), { inputMode: 'numeric', size: 12 })),
      left.length > 0 && meters(left.map(toMeter)),
      done.length > 0 && foldable({ openSections, onToggle }, `event-done:${type}`, `已经做完的 ${done.length} 项`, meters(done.map(toMeter))),
      controls(button('不再显示', `hide:${type}`, () => edit('events', 'hide', type), { title: '再打开一次这个活动的首页就会重新出现' })),
    );
  });
}

/** 卡片的编号见 core/pages/layout.js。 @type {Record<string, (data: object, ui: import('./host.js').Ui) => Node|Node[]|null>} */
export const CARDS = { raids: raidsCard, expedition: expeditionCard, daily: dailyCard, events: eventCards, wallet: walletCard, points: pointsCard, goals: goalsCard, skips: skipsCard, elixirs: elixirsCard };
