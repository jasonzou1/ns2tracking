/**
 * 战斗：这回合怎么打，和这一场打得怎么样，放在一起看。
 * 面板窄的时候从上往下排，拉宽之后并排，见 pages.css 的「战斗」。
 */
import { formatCount } from '../../core/labels.js';
import { fightIn, raidsOn } from '../../core/live/fights.js';
import { card, h, withOriginal } from '../dom.js';
import { gameImage, lacksPictures } from '../game-image.js';
import { renderAdvice } from '../render-advice.js';
import { renderBuffs } from '../render-buffs.js';
import { renderData } from './battle-data.js';
import { othersRow } from './battle-others.js';
import { roomCard, teamCard } from './battle-team.js';
import { button, controls, countdown, waiting } from './parts.js';

/* ---------- 最上面一条：敌人的情况，往下翻也一直看得到 ---------- */

/** HP 条，刻度是会出预兆的地方。 */
function hpBar({ name, hpPercent, hpLines }) {
  const lines = hpLines.map((percent) => {
    const line = h('i', { title: `HP ${percent}% 会出预兆` });
    line.style.left = `${percent}%`;
    return line;
  });
  return h('div', { className: 'hp-bar' }, h('progress', { value: hpPercent, max: 100, ariaLabel: `${name}的 HP` }), lines);
}

/** 敌人身上挡我方的状态：要紧的各占一行，其余的写在一起，见 foe-guard.js。 @param {ReturnType<typeof import('../../core/foe-guard.js').viewFoeGuards>} [guards] 上个版本存下的画面里没有 */
function guardLines(guards = []) {
  if (guards.length === 0) return null;
  const write = ({ name, time, text, removal }) => `${name && `「${name}」`}${time && `${time}：`}${[text, removal].filter(Boolean).join('，')}`;
  const calm = guards.filter(({ tone }) => tone === 'muted');
  return h(
    'div',
    { className: 'boss-guards' },
    guards.filter(({ tone }) => tone !== 'muted').map((guard) => h('p', { className: guard.tone }, write(guard))),
    calm.length > 0 && h('p', { className: 'muted' }, calm.map(write).join('；')),
  );
}

const describeLine = ({ percent, left }) => (left ? `到 ${percent}% 还要打 ${left}` : `已经过了 ${percent}% 的线`);

const bossRow = (boss) =>
  h(
    'div',
    { className: 'boss' },
    gameImage(boss.picture, boss.name),
    h('h1', {}, withOriginal(boss.name, boss.original)),
    h('span', { className: 'boss-hp' }, `HP ${boss.hpPercent}%`),
    boss.ctMax > 0 && h('span', { className: boss.ct === boss.ctMax ? 'boss-ct full' : 'boss-ct', title: '蓄力，满了这回合就放特殊技' }, `CT ${boss.ct}/${boss.ctMax}`),
    hpBar(boss),
    h('p', { className: 'boss-numbers' }, h('span', {}, `${formatCount(boss.hp)} / ${formatCount(boss.hpMax)}`), boss.nextLine && h('span', {}, describeLine(boss.nextLine))),
    guardLines(boss.guards),
  );

function topBar({ turn, bosses }, { state, room }, now) {
  const live = !state.ended && room?.raidId === state.raidId ? room : null;
  return h(
    'header',
    { className: 'fight' },
    h(
      'p',
      { className: 'clock' },
      h('strong', {}, `第 ${turn} 回合`),
      live?.endsAt && h('span', {}, '副本还剩 ', countdown(live.endsAt)),
      live?.gauge?.endsAt > now && h('span', {}, '特殊时限 ', countdown(live.gauge.endsAt)),
      live?.readyAt > now && h('span', { className: 'warn' }, '刚刷新过，还要等 ', countdown(live.readyAt, { isFine: true, done: '0 秒' }), ' 才能行动'),
    ),
    bosses.map(bossRow),
  );
}

/* ---------- 入口 ---------- */

/** 还没有图片时说一声，点了「不用了」就不再出现。 */
const pictureHint = ({ display }, { open, edit }) =>
  lacksPictures() &&
  !display.isHintHidden &&
  card('hint', h('p', {}, '从浏览器的缓存里导入一次游戏的图片，这里就会显示头像和图标。'), controls(button('去导入', 'hint-open', () => open('settings')), button('不用了', 'hint-hide', () => edit('display', 'hideHint'))));

const errorCard = ({ message }) =>
  card(
    'plan impossible',
    h('h2', {}, '处理战斗数据时出错了'),
    h('p', { className: 'detail' }, '刷新游戏页面通常可以恢复。如果反复出现，请在「设置」里下载诊断文件反馈。'),
    h('pre', {}, message),
  );

/** @type {import('./host.js').Page} */
export const battle = {
  id: 'battle',
  keys: ['room', 'battles', 'players', 'pins', 'notices', 'statusNames', 'display', 'probe'],
  live: ['view', 'state', 'live', 'seat', 'parked'],
  hasOwnLayout: true,
  render(saved, ui) {
    if (saved.view?.phase === 'error') return [errorCard(saved.view)];
    const all = { parked: {}, ...saved };
    const raids = raidsOn(all, ui.windowId, ui.local.pick);
    const data = { ...all, ...(raids.shown && fightIn(all, raids.shown)) };
    const { view, state, battles } = data;
    const hint = pictureHint(data, ui);
    const others = othersRow(all, raids, ui);
    if (!view || view.phase === 'waiting') return [others, hint, roomCard(data, ui), waiting('等待战斗数据', '进入战斗后这里会自动显示。已经在战斗里的话，刷新一下游戏页面。')];
    if (view.phase === 'error') return [others, errorCard(view)];
    const record = battles.find(({ raidId }) => raidId === state.raidId);
    const [fight, ...details] = record ? renderData(data, record, ui) : [];
    const advice = renderAdvice(view, ui);
    // 三栏的时候队友放在建议下面：没有预兆的回合，那里空着一大片。
    const team = teamCard(data, ui);
    const isWide = ui.columns >= 3;
    const parts = { ...advice, now: [...advice.now, isWide && team], data: [renderBuffs(view), fight, !isWide && team, ...details] };
    // 没有预兆的回合，最要紧的是后面的预兆要留什么，从上往下排时放在数据前面。
    const order = view.omens.length > 0 ? ['now', 'data', 'later'] : ['now', 'later', 'data'];
    return [topBar(view, data, ui.now), others, hint, h('div', { className: 'battle' }, order.map((part) => h('div', { className: `part-${part}` }, parts[part])))];
  },
};
