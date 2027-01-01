/**
 * 古战场的接战：每次打开活动首页，记下两边骑空团的贡献，算出谁快、什么时候会追上。
 */
import { find, findAll, hasClass, textOf } from './html.js';
import { formatLeft } from '../clock.js';
import { formatDamage } from '../labels.js';
import { japanClock, japanTime, pageOf, toNumber } from './read.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 每天早上 7 点（日本时间）开打，24 点结束。 */
const [OPENS, CLOSES] = [7, 24];
/** 隔得太近的不单独记，数字几乎没变。 */
const MIN_GAP = MINUTE;
/** 至少隔这么久才算得准速度。 */
const MIN_SPAN = 5 * MINUTE;

/**
 * @typedef {{at: number, own: number, rival: number}} Score
 * @typedef {{date: string, rival: string, own: number, rivalScore: number, mine: string, isWin: boolean}} PastWar
 * @typedef {{rank: string, name: string, lines: [string, string][]}} Ranking
 */

const numberIn = (page, selector) => toNumber(textOf(find(page, selector)));

/** 以前几天的结果。 */
const readPast = (page) =>
  findAll(find(page, '#cnt-guild-record') ?? { children: [] }, '.prt-record-list').map((element) => ({
    date: textOf(find(element, '.txt-battle-date')),
    rival: textOf(find(element, '.txt-rival-name')),
    own: numberIn(element, '.txt-guild-point') ?? 0,
    rivalScore: numberIn(element, '.txt-rival-point') ?? 0,
    mine: textOf(find(element, '.txt-user-point')),
    isWin: hasClass(element, 'win'),
  }));

function readRanking(page) {
  const element = page && find(page, '.prt-my-ranking');
  if (!element) return null;
  const lines = findAll(element, '.prt-point').map((line) => [textOf(find(line, '.txt-total')), textOf(find(line, '.txt-total-record'))]);
  return { rank: textOf(find(element, '.ico-rank-digits')), name: textOf(find(element, '.txt-name')), lines: lines.filter(([, value]) => value) };
}

/** 离上一条太近时换掉上一条，这样最后一条总是最新的。 */
function addScore(scores, score) {
  const [before, last] = scores.slice(-2);
  const isTooClose = scores.length > 2 && last.at - before.at < MIN_GAP;
  return [...(isTooClose ? scores.slice(0, -1) : scores), score];
}

export const war = {
  initial: {
    /** 第几回古战场。 @type {number|null} */
    number: null,
    /** 哪一天的接战。 */
    day: '',
    own: '',
    rival: '',
    /** 从开打的零分开始。 @type {Score[]} */
    scores: [],
    /** @type {PastWar[]} */
    past: [],
    /** 个人和骑空团的排名。 @type {{user: Ranking|null, guild: Ranking|null}} */
    ranking: { user: null, guild: null },
  },
  on: {
    eventTop(state, { path, response }, { now, miss }) {
      const number = Number(/\/teamraid(\d+)\/top\//.exec(path)?.[1]);
      const page = number ? pageOf(response) : null;
      if (!page) return state;
      const base = state.number === number ? state : { ...war.initial, number };
      const past = readPast(page);
      const next = { ...base, past: past.length > 0 ? past : base.past };
      const show = find(page, '.prt-battle-show');
      if (!show) return next;
      const [own, rival] = [numberIn(show, '.txt-guild-point'), numberIn(show, '.txt-rival-point')];
      if (own === null || rival === null) {
        miss('接战的贡献');
        return next;
      }
      const day = japanTime(now).date;
      const scores = base.day === day ? base.scores : [{ at: japanClock(day, OPENS), own: 0, rival: 0 }];
      return { ...next, day, own: textOf(find(show, '.txt-guild-name')), rival: textOf(find(show, '.txt-rival-name')), scores: addScore(scores, { at: now, own, rival }) };
    },
    eventRanking(state, { path, response }) {
      const [, number, kind] = /\/teamraid(\d+)\/ranking\/content\/(user|totalguild)/.exec(path) ?? [];
      const ranking = number && readRanking(pageOf(response));
      if (!ranking) return state;
      const base = state.number === Number(number) ? state : { ...war.initial, number: Number(number) };
      return { ...base, ranking: { ...base.ranking, [kind === 'user' ? 'user' : 'guild']: ranking } };
    },
  },
};

/* ---------- 速度和预测 ---------- */

/** 到第 `i` 条为止，每小时多少。往前找一条至少隔 5 分钟的来比。 */
function speedAt(scores, i) {
  const now = scores[i];
  const before = scores.slice(0, i).findLast(({ at }) => now.at - at >= MIN_SPAN);
  if (!before) return null;
  const hours = (now.at - before.at) / HOUR;
  return { own: (now.own - before.own) / hours, rival: (now.rival - before.rival) / hours };
}

/**
 * @typedef {object} Outlook
 * @property {number} lead     领先多少，负数是落后
 * @property {'ahead'|'behind'|'even'} now 现在谁领先
 * @property {number|null} crossesAt 照现在的速度，什么时候会追上；结束之前追不上是 null
 * @property {{own: number, rival: number}|null} final 照现在的速度，结束时的贡献
 */

/** @param {typeof war.initial} state @returns 还没读到接战时 scores 是空的；startsAt、endsAt 是当天开打和结束的时间 */
export function viewWar(state) {
  const scores = state.scores.map((score, i) => ({ ...score, speed: speedAt(state.scores, i) }));
  const last = scores.at(-1);
  if (!last) return { ...state, scores, startsAt: null, endsAt: null, speed: null, outlook: null };
  const startsAt = japanClock(state.day, OPENS);
  const endsAt = japanClock(state.day, CLOSES);
  const lead = last.own - last.rival;
  const hoursLeft = Math.max(0, endsAt - last.at) / HOUR;
  const gain = last.speed ? last.speed.own - last.speed.rival : 0;
  // 落后的一方更快才追得上。
  const crossesAt = lead * gain < 0 ? last.at + (Math.abs(lead) / Math.abs(gain)) * HOUR : null;
  return {
    ...state,
    scores,
    startsAt,
    endsAt,
    speed: last.speed,
    outlook: {
      lead,
      now: lead > 0 ? 'ahead' : lead < 0 ? 'behind' : 'even',
      crossesAt: crossesAt !== null && crossesAt < endsAt ? crossesAt : null,
      final: last.speed && { own: last.own + last.speed.own * hoursLeft, rival: last.rival + last.speed.rival * hoursLeft },
    },
  };
}

const large = (value) => (Math.abs(value) < 1 ? '0' : formatDamage(Math.abs(value)));

/**
 * 一句话说清楚形势。
 * @param {ReturnType<typeof viewWar>} view
 * @returns {{tone: 'good'|'warn'|'bad'|'', text: string, advice: string}|null}
 */
export function describeOutlook({ outlook, scores, speed, endsAt }, now) {
  if (!outlook) return null;
  const { lead, crossesAt, now: side } = outlook;
  const isOver = now >= endsAt;
  const gap = { ahead: `领先 ${large(lead)}`, behind: `落后 ${large(lead)}`, even: '打平' }[side];
  if (isOver) return { tone: '', text: `最后看到的时候${gap}`, advice: '这一天的接战已经结束，最后的结果看「以前几天」。' };
  if (!speed) return { tone: '', text: gap, advice: '过几分钟再打开一次活动首页，就能算出两边的速度。' };
  const left = `${formatLeft(Math.max(0, (crossesAt ?? endsAt) - now))}后`;
  if (side === 'even') return { tone: 'warn', text: gap, advice: speed.own === speed.rival ? '两边一样快。' : `${speed.own > speed.rival ? '我方' : '对方'}更快。` };
  if (side === 'ahead') return crossesAt ? { tone: 'warn', text: gap, advice: `对方更快，照现在的速度约 ${left}被追上。` } : { tone: 'good', text: gap, advice: '照现在的速度能保持到结束。' };
  if (crossesAt) return { tone: 'good', text: gap, advice: `我方更快，照现在的速度约 ${left}追上。` };
  // 对方按现在的速度打下去，我方每小时要打多少才能在结束时追平。
  const hoursLeft = (endsAt - scores.at(-1).at) / HOUR;
  const needed = speed.rival - lead / hoursLeft;
  return { tone: 'bad', text: gap, advice: `照现在的速度追不上。要在结束前追平，每小时得打 ${large(needed)}。` };
}
