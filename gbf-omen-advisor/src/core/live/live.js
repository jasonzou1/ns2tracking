/**
 * 一场多人战里大家的动静：谁有多少贡献、谁刚出了手、Boss 的 HP 是怎么掉下来的。
 * 队友的部分全靠服务器的推送，见 push.js；自己的行动从战斗接口来，两边在这里合到一起。
 *
 * 推送只说「Boss 变了」「谁的贡献涨了」，没说是谁做了什么。同时发生的算作同一件事，所以「谁打的」是推断。
 */
import { hpRatio, testKey } from '../battle-state.js';
import { listOf } from '../pages/read.js';
import { readPlayer } from '../record/room.js';
import { toList } from '../scenario.js';
import { familyOf, statusesOf } from '../status-names.js';
import { othersIn } from './personal.js';
import { rankingIn } from './push.js';

/** Boss 变了和贡献涨了可能分两条来，隔这么久以内算同一件事。 */
const SAME_DEED_MS = 1500;
/** 同一个人接连出手，合成一条。 */
const SAME_STREAK_MS = 8000;
const MAX_FEED = 60;

/**
 * @typedef {object} Extra
 * @property {number|null} points   贡献，还没报过的是 null
 * @property {number|null} joinedAt 看着他进来的时刻，之前就在的是 null
 * @property {number|null} joinedHp 他进来时 Boss 还剩百分之几
 * @property {number|null} movedAt  最近一次涨贡献的时刻
 * @typedef {import('../record/room.js').Player & Extra} Member
 *
 * @typedef {{id: string, name: string}} Status 名字是当时认得的，不认识的是空的
 *
 * @typedef {object} Deed 发生的一件事
 * @property {'hit'|'join'|'gauge'|'chat'|'over'} kind
 * @property {number} at
 * @property {string[]} by       谁做的；'hit' 是推断的，推断不出来时是空的
 * @property {boolean} [isSure]  只有这一个人，而且 Boss 的变化和他写在同一条消息里
 * @property {number} [times]    接连几次
 * @property {number} [points]   涨了多少贡献
 * @property {[number, number]|null} [hp] 敌人的 HP 从百分之几到百分之几
 * @property {Status[]} [debuffs] 敌人多出来的弱体
 * @property {Status[]} [buffs]   敌人多出来的强化，多半是它自己上的
 * @property {Status[]} [lost]    敌人身上没了的：到时间了、被驱散了，分不出来
 * @property {Status[]} [locals]  他给敌人上的、只对他自己有效的。数据里写着是谁上的，不用推断
 * @property {string} [name]      聊天的人叫什么
 * @property {string} [text]
 *
 * @typedef {object} Sample Boss 的 HP 每低过一个整数百分比记一次，当时的情况
 * @property {number} at
 * @property {number} hp
 * @property {(number|null)[]} points 和 members 一一对应，后面才来的没有
 * @property {string[]} by 谁打下来的
 *
 * @typedef {object} Live
 * @property {string} raidId
 * @property {string} me           自己的账号
 * @property {number} openedAt     从什么时候开始看的
 * @property {number|null} heardAt 最近一次收到推送
 * @property {Member[]} members    先后顺序不变，新来的加在后面
 * @property {Record<number, Record<string, import('./personal.js').Personal[]>>} marks 第几个敌人 → 参战者 → 敌人身上只对他算数的状态
 * @property {Sample[]} track
 * @property {Deed[]} feed         最近的在前
 * @property {Pending|null} pending 只听到一半的事
 * @property {number} listed       上一次的排名里有几个人，还没收到过是 0
 * @property {boolean} isTopOnly   游戏只报前几名：有人挤进了名单，名单却没有变长
 * @property {boolean} isOver
 *
 * @typedef {{at: number, change: Change|null, gains: Record<string, number>, isSure: boolean}} Pending
 * @typedef {Pick<Deed, 'hp'|'debuffs'|'buffs'|'lost'|'locals'>} Change
 */

const stranger = (id) => ({ id, name: '', rank: null, element: '', job: '', isDead: false, isHost: false, group: null, points: null, joinedAt: null, joinedHp: null, movedAt: null });

/** 所有敌人加起来还剩百分之几。只有一个敌人时就是它的 HP。 */
export function totalHp({ bosses }) {
  const sum = (key) => bosses.reduce((total, boss) => total + Math.max(0, boss[key]), 0);
  return hpRatio({ hp: sum('hp'), hpMax: sum('hpMax') });
}

/* ---------- 名单和贡献 ---------- */

const put = (members, member) => (members.some(({ id }) => id === member.id) ? members.map((known) => (known.id === member.id ? { ...known, ...member } : known)) : [...members, { ...stranger(member.id), ...member }]);
const pointsOf = (members) => members.map(({ points }) => points);

/** 换成新的排名。 @returns {{live: Live, gains: Record<string, number>}} gains 是谁涨了多少 */
function rank(live, ranking, at) {
  if (ranking.length === 0) return { live, gains: {} };
  const isFirst = live.listed === 0;
  // 名单变长了，多出来的人是刚开始有贡献的。没变长却换了人，就是只报前几名，不知道他以前有多少。
  const isGrown = !isFirst && ranking.length > live.listed;
  const gains = {};
  let { members, isTopOnly, track } = live;
  for (const { id, points } of ranking) {
    const before = members.find((member) => member.id === id)?.points ?? null;
    const gain = before !== null ? points - before : isGrown ? points : 0;
    if (before === null && !isFirst && !isGrown) isTopOnly = true;
    if (gain > 0) gains[id] = gain;
    members = put(members, { id, points, ...(gain > 0 && { movedAt: at }) });
  }
  // 第一次看到排名时，不知道是什么时候涨上来的，就当作刚开始看的时候已经有了。
  if (isFirst) track = track.map((sample) => ({ ...sample, points: members.map(({ points }, i) => sample.points[i] ?? points) }));
  return { live: { ...live, members, track, isTopOnly, listed: ranking.length }, gains };
}

/** 自己的贡献，战斗接口里写着，不用等排名。排名先到的话不会重复算。 @param {number} honor 这一场到现在一共多少 */
function earn(live, honor, at) {
  const mine = live.members.find(({ id }) => id === live.me);
  const gain = mine ? honor - (mine.points ?? 0) : 0;
  return gain > 0 ? { live: { ...live, members: put(live.members, { id: live.me, points: honor, movedAt: at }) }, gain } : { live, gain: 0 };
}

/** Boss 的 HP 第一次低到这里，记下当时的情况。 @param {string[]} by */
function mark(live, hp, at, by) {
  const last = live.track.at(-1);
  if (last && Math.ceil(hp) >= Math.ceil(last.hp)) return live;
  return { ...live, track: [...live.track, { at, hp, points: pointsOf(live.members), by }] };
}

/** 换成新的专属状态。 @param {[number, object|null][]} conditions 第几个敌人、身上的状态 */
const markPersonal = (live, conditions) => (conditions.length === 0 ? live : { ...live, marks: { ...live.marks, ...Object.fromEntries(conditions.map(([pos, condition]) => [pos, othersIn(condition, live.me)])) } });

/** 多出来的专属状态：是谁的、哪些。 @returns {[string, Status[]][]} */
function newPersonal(before, after, names) {
  const added = {};
  for (const [pos, owners] of Object.entries(after)) {
    for (const [owner, all] of Object.entries(owners)) {
      const had = before[pos]?.[owner] ?? [];
      const found = all.filter(({ family }) => !had.some((other) => other.family === family));
      const marks = Object.fromEntries(found.map(({ id, family }) => [id, family === id ? {} : { family }]));
      if (found.length > 0) (added[owner] ??= []).push(...statusesOf({ statuses: Object.keys(marks), marks }, names).map(({ id, name }) => ({ id, name })));
    }
  }
  return Object.entries(added);
}

/* ---------- 发生了什么 ---------- */

const note = (live, deed) => ({ ...live, feed: [deed, ...live.feed].slice(0, MAX_FEED) });

const LISTS = ['debuffs', 'buffs', 'lost', 'locals'];
/** @returns {Change} */
const noChange = () => ({ hp: null, ...Object.fromEntries(LISTS.map((key) => [key, []])) });
/** 只是掉了血，没有上状态。 */
const isPlain = (change) => LISTS.every((key) => change[key].length === 0);

/** 敌人前后有什么不同，没有就是 null。 @returns {Change|null} */
function changeBetween(before, after, names) {
  const hp = [totalHp(before), totalHp(after)];
  const change = { ...noChange(), hp: hp[0] === hp[1] ? null : hp };
  after.bosses.forEach((boss, i) => {
    const earlier = before.bosses[i];
    if (!earlier || !boss.alive) return;
    // 过了一回合编号会变，去掉回合数再比。
    const keysOf = ({ statuses, marks }) => new Set(statuses.map((id) => testKey(marks, id)));
    const [had, has] = [keysOf(earlier), keysOf(boss)];
    const added = statusesOf(boss, names).filter(({ id }) => !had.has(testKey(boss.marks, id)));
    const gone = statusesOf(earlier, names).filter(({ id }) => !has.has(testKey(earlier.marks, id)));
    const write = ({ id, name }) => ({ id, name });
    change.debuffs.push(...added.filter(({ id }) => boss.debuffs.includes(id)).map(write));
    change.buffs.push(...added.filter(({ id }) => !boss.debuffs.includes(id)).map(write));
    // 层数变了的，已经写在多出来的里面。
    change.lost.push(...gone.filter(({ id }) => !added.some((other) => familyOf(other.id) === familyOf(id))).map(write));
  });
  return change.hp || !isPlain(change) ? change : null;
}

function joinChanges(a, b) {
  if (!a || !b) return a ?? b;
  return { hp: a.hp && b.hp ? [a.hp[0], b.hp[1]] : (a.hp ?? b.hp), ...Object.fromEntries(LISTS.map((key) => [key, [...a[key], ...b[key]]])) };
}

const sameList = (a, b) => a.length === b.length && a.every((item) => b.includes(item));

/** 同一个人接着打的，和上一条合在一起。 */
function addHit(live, deed) {
  const [last, ...rest] = live.feed;
  const isStreak = last?.kind === 'hit' && sameList(last.by, deed.by) && deed.at - last.at <= SAME_STREAK_MS && (isPlain(last) || isPlain(deed));
  if (!isStreak) return note(live, deed);
  const merged = {
    ...last,
    at: deed.at,
    isSure: last.isSure && deed.isSure,
    // 一次出手可能分两条来：先看到 Boss 变了，过一会儿才看到贡献。
    times: last.times + (last.points > 0 && deed.points > 0 ? 1 : 0),
    points: last.points + deed.points,
    ...joinChanges(last, deed),
  };
  return { ...live, feed: [merged, ...rest] };
}

/** 不再等了，把听到的写下来。 @param {Live} live */
export function settle(live) {
  const { pending } = live;
  if (!pending) return live;
  const { at, change, gains, isSure } = pending;
  const by = Object.keys(gains);
  const points = Object.values(gains).reduce((sum, gain) => sum + gain, 0);
  const deed = { kind: 'hit', at, by, isSure: isSure && by.length === 1, times: 1, points, ...noChange(), ...change };
  const noted = addHit({ ...live, pending: null }, deed);
  return deed.hp ? mark(noted, deed.hp[1], at, by) : noted;
}

/** 两半都听到了就写下来，只有一半就等一会儿。 */
function gather(live, change, gains, at) {
  const hasGains = Object.keys(gains).length > 0;
  if (!change && !hasGains) return live;
  // 一条消息里两样都有，就是完整的一件事，不和前面没着落的混在一起。
  const isWhole = Boolean(change) && hasGains;
  const ready = isWhole ? settle(live) : live;
  const { pending } = ready;
  const next = { ...ready, pending: { at, change: joinChanges(pending?.change ?? null, change), gains: { ...pending?.gains, ...gains }, isSure: isWhole } };
  return next.pending.change && Object.keys(next.pending.gains).length > 0 ? settle(next) : next;
}

/* ---------- 对外接口 ---------- */

/** 进战斗时敌人身上的状态：第几个敌人、身上的。 */
const conditionsIn = (response) => toList(response.boss?.param).map(({ condition }, pos) => [pos, condition]);
/** 行动的回放里敌人身上的状态，同一个敌人有好几条的以最后一条为准。 */
const conditionsAfter = (response) => toList(response.scenario).filter(({ cmd, to }) => cmd === 'condition' && to === 'boss').map(({ pos, condition }) => [Number(pos), condition]);

/**
 * 进战斗，或者刷新了页面。刷新之前听到的都留着。
 * @param {Live|null} known
 * @param {object} response 进战斗时返回的数据
 * @param {object} state    战斗状态，见 battle-state.js
 * @param {number} honor    这一场自己已经有多少贡献，只算装了插件以后看到的
 * @returns {Live}
 */
export function openLive(known, response, state, honor, now) {
  const earlier = known?.raidId === state.raidId ? settle(known) : null;
  const blank = { raidId: state.raidId, me: state.me, openedAt: now, heardAt: null, members: [], marks: {}, track: [], feed: [], pending: null, listed: 0, isTopOnly: false, isOver: false };
  const opened = { ...blank, ...earlier, me: state.me, isOver: state.ended };
  opened.members = listOf(response.multi_raid_member_info).map(readPlayer).filter(({ id }) => id).reduce(put, opened.members);
  const mine = opened.members.find(({ id }) => id === state.me);
  // 第 1 回合就看到了的，才知道自己是从 0 开始的。
  if (mine?.points === null && state.turn <= 1) opened.members = put(opened.members, { id: state.me, points: 0 });
  const ranked = rank(earn(opened, honor, now).live, rankingIn(response), now).live;
  return mark(markPersonal(ranked, conditionsIn(response)), totalHp(state), now, []);
}

/**
 * 听到一条推送。
 * @param {Live} live
 * @param {import('./push.js').Push} push
 * @param {{before: object, after: object}} states 敌人变化前后的战斗状态
 * @param {import('../status-names.js').StatusNames} names
 * @returns {Live}
 */
export function hear(live, push, { before, after }, names, at) {
  const { bosses, ranking, joined, gauge, chat, finished } = push;
  const hp = totalHp(after);
  let next = { ...(live.pending && at - live.pending.at > SAME_DEED_MS ? settle(live) : live), heardAt: at };
  if (joined) {
    const isNew = !next.members.some(({ id }) => id === joined.id);
    next.members = put(next.members, { ...joined, ...(isNew && { points: 0, joinedAt: at, joinedHp: hp }) });
    if (isNew) next = note(next, { kind: 'join', at, by: [joined.id], hp: [hp, hp] });
  }
  const marked = markPersonal(next, bosses.filter(({ condition }) => condition).map(({ pos, condition }) => [pos, condition]));
  const personal = newPersonal(next.marks, marked.marks, names);
  const locals = personal.length > 0 ? { ...noChange(), locals: personal.flatMap(([, statuses]) => statuses) } : null;

  const ranked = rank(marked, ranking, at);
  const isEnding = Boolean(finished) && !next.isOver;
  // 谁上的专属状态、最后一下是谁打的，消息里写着，没涨贡献也算他的。
  const named = [...personal.map(([owner]) => owner), ...(isEnding && finished.by ? [finished.by] : [])];
  next = gather(ranked.live, joinChanges(changeBetween(before, after, names), locals), { ...Object.fromEntries(named.map((id) => [id, 0])), ...ranked.gains }, at);
  if (gauge) next = note(next, { kind: 'gauge', at, by: gauge.by ? [gauge.by] : [], points: gauge.added ?? 0, text: gauge.value === null ? '' : String(gauge.value) });
  // 贴图只有编号，写不出是什么。
  if (chat?.text && !chat.isStamp) next = note(next, { kind: 'chat', at, by: [chat.by], name: chat.name, text: chat.text });
  if (isEnding) next = { ...note(settle(next), { kind: 'over', at, by: finished.by ? [finished.by] : [] }), isOver: true };
  return next;
}

/**
 * 自己行动之后。推送可能比接口的返回先到一步，那时听到的变化就是自己打的。
 * @param {Live} live
 * @param {{before: object, after: object, honor: number, response: object}} action honor 是这一场自己一共有多少贡献
 * @returns {Live}
 */
export function act(live, { before, after, honor, response }, names, at) {
  // 只听到贡献的，是别人的。
  const ready = live.pending && !live.pending.change ? settle(live) : live;
  const { live: earned, gain } = earn(ready, honor, at);
  const own = changeBetween(before, after, names);
  // 推送先报了更低的 HP，接口里的是更早一点的，不是 Boss 回了血。
  const isStale = own?.hp && own.hp[1] > own.hp[0];
  const fresh = isStale ? (isPlain(own) ? null : { ...own, hp: null }) : own;
  const change = joinChanges(ready.pending?.change ?? null, fresh);
  // 没连上推送时，队友打掉的也全混在里面，不能都算成自己的。
  const isMine = live.heardAt !== null || live.members.length <= 1;
  const isWorthNoting = change !== null || gain > 0;
  const noted = isWorthNoting ? settle({ ...earned, pending: { at, change, gains: isMine ? { [live.me]: gain } : {}, isSure: isMine } }) : { ...earned, pending: null };
  const next = markPersonal(noted, conditionsAfter(response));
  return after.ended ? { ...next, isOver: true } : next;
}
