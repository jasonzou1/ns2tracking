/**
 * 团战：古战场接战的比分、两边的速度、照现在的速度会怎么样。
 */
import { formatCount, formatDamage } from '../../core/labels.js';
import { japanClock, japanTime } from '../../core/pages/read.js';
import { describeOutlook, viewWar } from '../../core/pages/war.js';
import { foldable, h, table } from '../dom.js';
import { lineChart } from './line-chart.js';
import { controls, countdown, detail, facts, note, pictureButtons, titled, waiting } from './parts.js';

/** 横轴写几点，用日本时间，和游戏里的一样。 */
const HOURS = [7, 12, 18, 24];
const TONES = { good: '▲', warn: '！', bad: '▼' };

const large = (value) => (value < 1 ? '0' : formatDamage(value));
const clockOf = (at) => japanTime(at).time;

function chart({ scores, startsAt, endsAt, outlook, day }) {
  const line = (name, side) => ({ name, values: scores.map((score) => score[side]), ...(outlook.final && { final: outlook.final[side] }) });
  return lineChart({
    series: [line('我方', 'own'), line('对方', 'rival')],
    times: scores.map(({ at }) => at),
    from: startsAt,
    to: endsAt,
    ticks: HOURS.map((hour) => ({ at: japanClock(day, hour), label: `${hour} 时` })),
    format: large,
    formatTime: (at) => `日本时间 ${clockOf(at)}`,
    label: '两边骑空团的贡献随时间的变化',
  });
}

function battleCard(view, ui) {
  const { own, rival, scores, speed, endsAt, outlook } = view;
  const last = scores.at(-1);
  const { tone, text, advice } = describeOutlook(view, ui.now);
  const isOver = ui.now >= endsAt;
  return titled(
    `对 ${rival || '对方'}`,
    last.at,
    ui.now,
    h('p', { className: 'total' }, h('strong', { className: tone }, `${TONES[tone] ? `${TONES[tone]} ` : ''}${text}`), !isOver && h('span', { className: 'muted' }, '还剩 ', countdown(endsAt))),
    detail(advice),
    chart(view),
    facts(
      [
        [own || '我方', `${formatCount(last.own)}${speed ? `（每小时 ${large(speed.own)}）` : ''}`],
        [rival || '对方', `${formatCount(last.rival)}${speed ? `（每小时 ${large(speed.rival)}）` : ''}`],
        !isOver && outlook.final && ['照这样到结束', `${large(outlook.final.own)} 对 ${large(outlook.final.rival)}`],
      ].filter(Boolean),
    ),
    foldable(
      ui,
      'war-scores',
      `每次看到的比分（${scores.length} 次）`,
      table(
        ['日本时间', '我方', '对方', '每小时'],
        scores.toReversed().map(({ at, own: mine, rival: theirs, speed: pace }) => [clockOf(at), large(mine), large(theirs), pace ? `${large(pace.own)} 对 ${large(pace.rival)}` : '']),
        { className: 'counts' },
      ),
    ),
    controls(pictureButtons(`接战 ${view.day}`)),
    note('每次在游戏里打开活动首页，就会记下两边的贡献。速度是和至少 5 分钟前比出来的；半夜和早上打的人少，预测只能参考。'),
  );
}

const rankingCard = (title, ranking, now) => ranking && titled(title, null, now, facts([['排名', ranking.rank || '没有'], ...ranking.lines]));

const pastCard = (past, now) =>
  titled('以前几天', null, now, h('ul', { className: 'rows' }, past.map(({ date, rival, own, rivalScore, mine, isWin }) => h('li', {}, h('span', {}, h('span', { className: isWin ? 'good' : 'bad' }, isWin ? '✓ 赢 ' : '✗ 输 '), `${date} ${rival}`, mine && h('small', {}, `自己 ${mine}`)), h('span', {}, `${large(own)} 对 ${large(rivalScore)}`)))));

/** @type {import('./host.js').Page} */
export const war = {
  id: 'war',
  keys: ['war'],
  render(data, ui) {
    const view = viewWar(data.war);
    const { user, guild } = view.ranking;
    const isEmpty = view.scores.length === 0;
    return [
      isEmpty ? waiting(view.number ? `第 ${view.number} 回古战场` : '团战', '古战场的接战期间，在游戏里打开活动首页，这里会记下两边的贡献，算出谁更快、什么时候会追上。') : battleCard(view, ui),
      rankingCard('自己的排名', user, ui.now),
      rankingCard('骑空团的排名', guild, ui.now),
      view.past.length > 0 && pastCard(view.past, ui.now),
    ];
  },
};
