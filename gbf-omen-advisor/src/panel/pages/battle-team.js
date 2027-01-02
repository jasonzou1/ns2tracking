/**
 * 战斗页上的队友：谁有多少贡献、每个阶段是谁打的、刚刚谁做了什么。
 * 数据是游戏推给页面的，见 core/live/live.js。
 */
import { formatAgo, formatDuration, formatLeft, formatSince } from '../../core/clock.js';
import { elementOf } from '../../core/elements.js';
import { formatCount, formatDamage } from '../../core/labels.js';
import { describeDeed, FEED_KINDS, joinPhrases, listPeople, namesOf, othersFeed } from '../../core/live/describe.js';
import { settle, totalHp } from '../../core/live/live.js';
import { namePersonal } from '../../core/live/personal.js';
import { DAMAGE_PER_POINT, elementsOf, idleOf, paceOf, pickRows, stagesOf, standingsOf } from '../../core/live/standings.js';
import { jobPicture, statusPicture } from '../../core/pictures.js';
import { foldable, h } from '../dom.js';
import { gameImage } from '../game-image.js';
import { detail, note, segments, titled, toggle } from './parts.js';

const VIEWS = [['total', '贡献'], ['stages', '分阶段'], ['feed', '动态']];
/** 贡献榜下面带着最近几件事。 */
const RECENT = 3;
/** 每个阶段写几个人。 */
const MAX_PEOPLE = 3;

const describeShare = (share) => (share > 0 && share < 1 ? '不到 1%' : `${Math.round(share)}%`);

/* ---------- 怎么写一个人 ---------- */

/** 主角的属性，不知道的时候没有。 @param {string} element 「火」 */
const elementMark = (element) => element && h('span', { className: 'element', title: `主角是${element}属性`, dataset: { element: elementOf(element) } }, element);

/** 自己写「你」。`draw` 前面带着主角的属性。 @param {import('../../core/live/live.js').Live} live */
function callers({ members, me }) {
  const known = namesOf(members);
  const elements = new Map(members.map(({ id, element }) => [id, element]));
  const nameOf = (id) => (id === me ? '你' : known(id));
  return { nameOf, draw: (id) => h('span', { className: 'person' }, elementMark(elements.get(id)), nameOf(id)) };
}

/* ---------- 房间里的人 ---------- */

const describeMark = ({ rating, comment }) => [rating > 0 && '★'.repeat(rating), comment].filter(Boolean).join(' ') || '标记过';

function markButton(player, mark, { edit }) {
  const label = `${mark ? '取消标记' : '标记'} ${player.name}`;
  return toggle(mark ? '★' : '☆', `mark:${player.id}`, Boolean(mark), () => (mark ? edit('players', 'remove', player.id) : edit('players', 'mark', player)), { ariaLabel: label, title: `${label}。标记过的人下次遇到会认出来，在「玩家」页能写备注`, className: 'star' });
}

const describePlayer = ({ rank, isHost, group }) => [rank && `Rank ${rank}`, isHost && '房主', group !== null && `第 ${group} 组`].filter(Boolean).join(' · ');

/** 只有名单，没有贡献。 */
function playerList(list, marked, ui) {
  const row = (player) => {
    const mark = marked.find(({ id }) => id === player.id);
    return h(
      'li',
      { className: player.isDead ? 'faded' : '' },
      h('span', {}, gameImage(jobPicture(player.job), '', { className: 'symbol' }), ' ', h('span', { className: 'person' }, elementMark(player.element), player.name), ' ', h('span', { className: 'muted' }, [describePlayer(player), player.isDead && '倒下了'].filter(Boolean).join(' · ')), mark && h('small', {}, describeMark(mark))),
      markButton(player, mark, ui),
    );
  };
  return h('ul', { className: 'rows' }, list.map(row));
}

/** 房间里（或准备室里）都有谁。不知道时是 null。 */
export function roomCard({ room, players }, ui, ...notes) {
  const list = room?.lobby ?? room?.players ?? [];
  if (list.length === 0) return null;
  return titled(room.lobby ? '准备室里的人' : '房间里的人', null, ui.now, playerList(list, players, ui), !room.lobby && note('是进房间（或刷新页面）时的名单。', ...notes));
}

/** 为什么看不到队友的贡献。 @param {import('../../core/live/probe.js').Probe} [probe] */
function describeSilence({ openedAt }, probe) {
  if (probe?.link?.isFound === false && probe.link.at >= openedAt) return '没找到游戏的实时连接，所以看不到队友的贡献。请在「设置」里下载诊断文件反馈。';
  return '队友一出手，这里就会列出每个人的贡献。一直没有的话，刷新一下游戏页面。';
}

/* ---------- 贡献榜 ---------- */

function describeMine({ place, share, toNext, toPrevious }) {
  const gaps = [toNext > 0 && `离前一名 ${formatCount(toNext)}`, toPrevious > 0 && `领先后一名 ${formatCount(toPrevious)}`].filter(Boolean).join('，');
  return h('p', {}, '你第 ', h('strong', {}, String(place)), ' 名', share !== null && ['，占 ', h('strong', {}, describeShare(share))], gaps && h('span', { className: 'muted' }, `；${gaps}`));
}

/** 全房间打得多快，照这样还要多久。 */
function describePace({ live, state, room, view }, now) {
  const pace = paceOf(live, totalHp(state), { lines: view.lines ?? [], endsAt: room?.endsAt ?? null }, now);
  if (!pace) return null;
  const { perMinute, toLine, toEnd, isInTime } = pace;
  const speed = perMinute >= 10 ? Math.round(perMinute) : Math.round(perMinute * 10) / 10;
  return detail(
    `全房间每分钟打掉 ${speed > 0 ? speed : '不到 0.1'}%，照这样约 `,
    [toLine && `${formatLeft(toLine.left)}后到 ${toLine.percent}%`, `${formatLeft(toEnd)}后打完`].filter(Boolean).join('，'),
    isInTime === false && h('span', { className: 'warn' }, '，时限之内打不完'),
  );
}

/** 房间里各种属性有几个人，停在上面能看到占多少贡献。只知道一个人的就不写。 */
function describeElements(rows) {
  const elements = elementsOf(rows);
  if (elements.reduce((sum, { count }) => sum + count, 0) < 2) return null;
  return detail('主角属性 ', elements.map(({ element, count, share }) => h('span', { className: 'tally', title: `${element}属性 ${count} 人，一共占贡献的 ${describeShare(share)}` }, elementMark(element), count)));
}

/** 状态：有图标就放图标，名字写在后面；不认识又没有图标的只写有几个。 */
function statusNames(statuses) {
  const known = statuses.map(({ id, name }) => ({ name, icon: gameImage(statusPicture(id), name || `不认识的状态（编号 ${id}）`, { className: 'symbol', isLabel: !name }) }));
  const shown = known.filter(({ name, icon }) => name || icon).map(({ name, icon }) => h('span', { className: 'mark' }, icon, name));
  const unknown = known.length - shown.length;
  return [...shown, unknown > 0 && h('span', { className: 'mark muted', title: '名字是游戏提示里见过的，没见过的不认识' }, `${unknown} 个不认识的`)];
}

function standing(row, most, { live, players, statusNames: names }, ui) {
  const { id, isMe, place, points, share, joinedHp, isDead, marks } = row;
  const mark = players.find((player) => player.id === id);
  const idle = isMe ? null : idleOf(live, row, ui.now);
  const tags = [isDead && '倒下了', joinedHp !== null && `${Math.ceil(joinedHp)}% 时来的`, idle !== null && `${formatAgo(ui.now - idle, ui.now).replace('前', '')}没动`, mark && describeMark(mark)].filter(Boolean);
  const person = { ...row, name: namesOf([row])(id) };
  return h(
    'li',
    { className: isMe ? 'standing mine' : 'standing', dataset: { key: id } },
    h('span', { className: 'place' }, place === null ? '' : String(place)),
    h('span', { className: 'who' }, gameImage(jobPicture(row.job), '', { className: 'symbol' }), elementMark(row.element), h('span', { title: [person.name, describePlayer(row)].filter(Boolean).join(' · ') }, isMe ? '你' : person.name)),
    h('span', { className: 'points', title: points > 0 ? `大约打了 ${formatDamage(points * DAMAGE_PER_POINT)} 伤害` : '' }, points === null ? '还没有' : formatCount(points)),
    h('span', { className: 'share' }, share === null ? '' : share > 0 && share < 1 ? '<1%' : describeShare(share)),
    isMe ? h('span', {}) : markButton(person, mark, ui),
    points > 0 && h('progress', { value: points, max: most, ariaLabel: `${person.name}的贡献` }),
    tags.length > 0 && h('p', { className: 'deed muted' }, tags.join(' · ')),
    marks.length > 0 && h('p', { className: 'deed' }, 'Boss 身上只对 TA 有效的：', statusNames(namePersonal(marks, names))),
  );
}

function standingsView(data, ui) {
  const { live } = data;
  const { rows, mine } = standingsOf(live);
  const [most] = rows.map(({ points }) => points ?? 0);
  const list = (some) => h('ol', { className: 'standings' }, some.map((row) => standing(row, most, data, ui)));
  const { shown, rest } = pickRows(rows);
  const recent = othersFeed(settle(live)).slice(0, RECENT);
  return [
    mine && mine.points > 0 ? describeMine(mine) : h('p', {}, '你还没有贡献。'),
    describePace(data, ui.now),
    describeElements(rows),
    list(shown),
    rest.length > 0 && foldable(ui, 'team-rest', `其余 ${rest.length} 人`, ui.openSections.has('team-rest') && list(rest)),
    recent.length > 0 && [h('h3', { className: 'section' }, '刚刚'), feedList(recent, data, ui, true)],
    note(live.isTopOnly && `游戏只报前 ${live.listed} 名，别人的贡献看不到，占比也只算这些人。`, '停在贡献上能看到大约打了多少伤害：100 点伤害算 1 点贡献。上状态也给贡献，所以会偏高。'),
  ];
}

/* ---------- 分阶段 ---------- */

function stagesView({ live, view }, ui) {
  const { draw } = callers(live);
  const stages = stagesOf(live, view.lines ?? [], ui.now);
  const write = ({ people }) => {
    const top = people.slice(0, MAX_PEOPLE);
    const mine = people.findIndex(({ id }) => id === live.me);
    const shown = mine >= MAX_PEOPLE ? [...top, people[mine]] : top;
    const rest = people.filter((person) => !shown.includes(person));
    const sum = rest.reduce((total, { share }) => total + share, 0);
    const parts = [...shown.map(({ id, share }) => [draw(id), ` ${describeShare(share)}`]), ...(rest.length > 0 ? [`其余 ${rest.length} 人 ${describeShare(sum)}`] : [])];
    return parts.map((part, i) => [i > 0 && '，', part]);
  };
  return [
    h(
      'ol',
      { className: 'stages' },
      stages.map((stage) =>
        h(
          'li',
          {},
          h('div', { className: 'title' }, h('strong', {}, `${Math.ceil(stage.from)}% → ${Math.ceil(stage.to)}%`), h('span', { className: 'muted' }, stage.isDone ? `用了 ${formatDuration(stage.took)}` : `已经 ${formatDuration(stage.took)}`)),
          h('p', {}, stage.people.length > 0 ? write(stage) : h('span', { className: 'muted' }, '还没有人涨贡献')),
          stage.by.length > 0 && stage.to > 0 && h('p', { className: 'muted' }, listPeople(stage.by, draw), ` 打过了 ${Math.ceil(stage.to)}%`),
        ),
      ),
    ),
    note((view.lines ?? []).length > 0 ? '按会出预兆的 HP 分。' : '还不知道这个敌人什么时候出预兆，先按 75%、50%、25% 分。', '从你进来的时候算起，百分比是这一段里的贡献。'),
  ];
}

/* ---------- 动态 ---------- */

function deedLine(deed, { nameOf, draw }, { now }, isShort) {
  const isGuess = deed.kind === 'hit' && !deed.isSure && deed.by.length > 0;
  const nobody = deed.kind === 'over' ? [] : ['有人'];
  const who = (write) => (deed.by.length > 0 ? listPeople(deed.by, write) : nobody);
  const phrases = describeDeed(deed, isShort);
  return h(
    'li',
    { className: 'deed', dataset: { key: String(deed.id) } },
    h('span', { className: 'muted age' }, formatSince(deed.at, now)),
    h(
      'span',
      { title: [...who(nameOf), ' ', joinPhrases(describeDeed(deed))].join('') },
      h('strong', {}, who(draw)),
      isGuess && h('span', { className: 'muted' }, '？'),
      ' ',
      phrases.map(({ text, statuses }, i) => [i > 0 && '，', text, statuses && [' ', statusNames(statuses)]]),
    ),
  );
}

/** @param {boolean} [isShort] 每条只占一行 */
function feedList(deeds, { live }, ui, isShort = false) {
  const names = callers(live);
  return h('ul', { className: isShort ? 'deeds short' : 'deeds' }, deeds.map((deed) => deedLine(deed, names, ui, isShort)));
}

function feedView(data, ui) {
  const kind = ui.local.feed ?? 'all';
  const deeds = othersFeed(settle(data.live)).filter(FEED_KINDS[kind].has);
  return [
    segments('只看哪一种', 'feed', Object.entries(FEED_KINDS).map(([key, { label }]) => [key, label]), kind, (value) => ui.set({ feed: value })),
    deeds.length > 0 ? feedList(deeds, data, ui) : h('p', { className: 'detail deeds' }, '还没有。'),
    note('推送里只有结果：Boss 的 HP 和状态、谁的贡献涨了，没有写是哪个技能。名字后面有「？」的，是按时间推断的。'),
  ];
}

/* ---------- 入口 ---------- */

/** 多人战里的队友。一个人打的没有；还没听到推送时只有名单。 */
export function teamCard(data, ui) {
  const { live, state, probe } = data;
  if (!live || live.raidId !== state.raidId || live.listed === 0) return roomCard(data, ui, live && describeSilence(live, probe));
  const view = ui.local.team ?? 'total';
  const content = { total: standingsView, stages: stagesView, feed: feedView }[view];
  return titled('队友和贡献', null, ui.now, segments('看什么', 'team', VIEWS, view, (value) => ui.set({ team: value })), ...content(data, ui));
}
