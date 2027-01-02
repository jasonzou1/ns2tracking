/**
 * 从听到的动静里算出来的：贡献排名、每个阶段是谁打的、照这个速度还要多久。
 */
import { ELEMENTS, REAL_ELEMENTS } from '../elements.js';
import { settle } from './live.js';

/** 在三个 HP 相差很大的敌人身上量过：打 100 点伤害得 1 点贡献。上弱体、给强化也会得一点，所以反过来估伤害会偏高。 */
export const DAMAGE_PER_POINT = 100;

/** 不知道这个敌人什么时候出预兆时，按这几条线分阶段。 */
const QUARTERS = [75, 50, 25];
/** 这么久没涨贡献的，说一声。 */
const IDLE_MS = 3 * 60_000;
/** 速度看最近这么久；刚进来不到这么久的，还看不出来。 */
const PACE_MS = 60_000;
const SHORTEST_MS = 15_000;

/**
 * @typedef {import('./live.js').Member & {isMe: boolean, place: number|null, share: number|null, marks: import('./personal.js').Personal[]}} Standing
 *   place 是第几名，share 是占全房间的百分之几，marks 是敌人身上只对他算数的状态
 *
 * @typedef {object} Standings
 * @property {Standing[]} rows 贡献从高到低；没报过贡献的排在最后，没有名次
 * @property {number} total
 * @property {(Standing & {toNext: number|null, toPrevious: number|null})|null} mine 离前一名、后一名差多少
 */

/** 这么多人以内全列出来；再多就只列前几名，和自己前后的人。 */
const [MAX_SHORT, MAX_TOP] = [8, 5];

/** 先看哪些人：前几名、自己、差一点就追上的和快被追上的。 @param {Standing[]} rows @returns {{shown: Standing[], rest: Standing[]}} */
export function pickRows(rows) {
  const mine = rows.findIndex(({ isMe }) => isMe);
  const isShown = (i) => rows.length <= MAX_SHORT || i < MAX_TOP || (mine >= 0 && Math.abs(i - mine) <= 1);
  return { shown: rows.filter((_, i) => isShown(i)), rest: rows.filter((_, i) => !isShown(i)) };
}

/** 各种属性有几个人、一共占多少贡献，不知道属性的不算。 @param {Standing[]} rows @returns {{element: string, count: number, share: number}[]} */
export const elementsOf = (rows) =>
  REAL_ELEMENTS.map((key) => {
    const { label } = ELEMENTS[key];
    const people = rows.filter(({ element }) => element === label);
    return { element: label, count: people.length, share: people.reduce((sum, { share }) => sum + (share ?? 0), 0) };
  }).filter(({ count }) => count > 0);

/** 多久没涨贡献了。还在涨的、没报过贡献所以说不准的是 null。 @param {import('./live.js').Live} live @param {import('./live.js').Member} member */
export function idleOf({ openedAt, listed, isOver }, { points, movedAt, joinedAt }, now) {
  const idle = now - (movedAt ?? joinedAt ?? openedAt);
  return points !== null && listed > 0 && !isOver && idle >= IDLE_MS ? idle : null;
}

/** @param {import('./live.js').Live} live @returns {Standings} */
export function standingsOf({ members, me, marks }) {
  const total = members.reduce((sum, { points }) => sum + (points ?? 0), 0);
  const marksOf = (id) => Object.values(marks).flatMap((owners) => owners[id] ?? []);
  const sorted = members.toSorted((a, b) => (b.points ?? -1) - (a.points ?? -1));
  const rows = sorted.map((member) => {
    const isRanked = member.points !== null;
    return {
      ...member,
      isMe: member.id === me,
      // 一样多的并列。
      place: isRanked ? sorted.findIndex(({ points }) => points === member.points) + 1 : null,
      share: isRanked && total > 0 ? (member.points / total) * 100 : null,
      marks: marksOf(member.id),
    };
  });
  const at = rows.findIndex(({ isMe, place }) => isMe && place !== null);
  const gapTo = (other) => (other?.points == null ? null : Math.abs(other.points - rows[at].points));
  return { total, rows, mine: at < 0 ? null : { ...rows[at], toNext: gapTo(rows[at - 1]), toPrevious: gapTo(rows[at + 1]) } };
}

/**
 * @typedef {object} Stage 两条线之间
 * @property {number} from
 * @property {number} to
 * @property {boolean} isDone 已经打过去了
 * @property {number} took    用了多少毫秒
 * @property {{id: string, points: number, share: number}[]} people 这一段里谁涨了贡献，从多到少
 * @property {string[]} by    谁把它打过这条线
 */

/**
 * 每个阶段各是谁打的。一下子跨过好几条线的，算在一段里。
 * @param {import('./live.js').Live} live
 * @param {number[]} lines 会出预兆的 HP 百分比
 * @returns {Stage[]} 从最近的开始
 */
export function stagesOf(live, lines, now) {
  const { track, members, isTopOnly, isOver } = settle(live);
  const [first, last] = [track[0], track.at(-1)];
  // 进来时就已经打完了。
  if (!first || (isOver && track.length === 1)) return [];
  const wanted = [...new Set(lines.length > 0 ? lines : QUARTERS)].filter((line) => line < first.hp && line > 0).sort((a, b) => b - a);
  const current = isOver ? last : { at: now, points: members.map(({ points }) => points), by: [] };
  const between = (start, end, isDone) => stageBetween(start, end, members, { isDone, isTopOnly });
  const stages = [];
  let start = { ...first, line: first.hp };
  for (const line of wanted) {
    const end = track.find(({ hp }) => hp <= line);
    if (!end) return [...stages, between(start, { ...current, line: isOver ? last.hp : line }, isOver)].reverse();
    // 一下子跨过了好几条。
    if (end.at === start.at && stages.length > 0) stages.at(-1).to = line;
    else stages.push(between(start, { ...end, line }, true));
    start = { ...end, line };
  }
  if (isOver && start.at === last.at && stages.length > 0) stages.at(-1).to = last.hp;
  else stages.push(between(start, { ...current, line: isOver ? last.hp : 0 }, isOver));
  return stages.reverse();
}

function stageBetween(start, end, members, { isDone, isTopOnly }) {
  const people = members
    .flatMap(({ id }, i) => {
      const before = start.points[i] ?? null;
      // 只报前几名时，刚挤进名单的人不知道以前有多少，不能当作全是这一段打的。
      const points = before === null && isTopOnly ? 0 : (end.points[i] ?? 0) - (before ?? 0);
      return points > 0 ? { id, points } : [];
    })
    .sort((a, b) => b.points - a.points);
  const total = people.reduce((sum, { points }) => sum + points, 0);
  return {
    from: start.line,
    to: end.line,
    isDone,
    took: Math.max(0, end.at - start.at),
    people: people.map((person) => ({ ...person, share: (person.points / total) * 100 })),
    by: isDone ? end.by : [],
  };
}

/**
 * @typedef {object} Pace 时间都是毫秒
 * @property {number} perMinute 每分钟掉百分之几
 * @property {number} toEnd     照这样还要多久打完
 * @property {{percent: number, left: number}|null} toLine 离下一条会出预兆的线还有多久
 * @property {boolean|null} isInTime 时限之内打不打得完
 */

/**
 * 全房间打得多快，照这样还要多久。
 * @param {import('./live.js').Live} live
 * @param {number} hp 现在还剩百分之几
 * @param {{lines: number[], endsAt: number|null}} known
 * @returns {Pace|null} 还看不出来时是 null
 */
export function paceOf(live, hp, { lines, endsAt }, now) {
  const { track, isOver } = settle(live);
  const since = track.findLast(({ at }) => now - at >= PACE_MS) ?? track[0];
  if (!since || isOver || now - since.at < SHORTEST_MS || since.hp <= hp) return null;
  const perMs = (since.hp - hp) / (now - since.at);
  const next = Math.max(...lines.filter((line) => line < hp));
  const toEnd = hp / perMs;
  return {
    perMinute: perMs * 60_000,
    toEnd,
    toLine: Number.isFinite(next) ? { percent: next, left: (hp - next) / perMs } : null,
    isInTime: endsAt === null ? null : now + toEnd <= endsAt,
  };
}
