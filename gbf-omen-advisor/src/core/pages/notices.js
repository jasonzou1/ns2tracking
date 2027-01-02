/**
 * 提醒：打完了、掉了想要的东西、贡献够了……
 * 插件图标上显示数字，面板打开时写在最上面，再响一声。
 */
import { totalHp } from '../live/live.js';
import { questOfRaid, raidIdIn } from './quests.js';
import { isOn } from './read.js';
import { rewardsIn } from './rewards.js';

const MAX_NOTICES = 20;

/** 每一种提醒。`isOff` 的默认不提醒。 */
export const NOTICE_KINDS = {
  hell: { label: '结算后出现 HELL' },
  chest: { label: '沙盒出现宝箱' },
  drop: { label: '掉了想要的道具' },
  goal: { label: '素材凑够目标数量' },
  honor: { label: '贡献到了定好的数' },
  late: { label: 'Boss 快打完了，贡献还没到定好的数' },
  other: { label: '另一个窗口的副本快打完了、打完了' },
  line: { label: '队友把 Boss 打到了会出预兆的 HP', isOff: true },
  action: { label: '放了指定的技能或召唤' },
  expedition: { label: '探险队回来了' },
  win: { label: '战斗结束', isOff: true },
  lose: { label: '队伍全灭' },
};

/** @typedef {{id: string, kind: keyof typeof NOTICE_KINDS, text: string, at: number, isSeen: boolean}} Notice */

const flip = (list, item) => (list.includes(item) ? list.filter((other) => other !== item) : [...list, item]);

export const notices = {
  initial: {
    /** 最近的在前。 @type {Notice[]} */
    list: [],
    off: Object.entries(NOTICE_KINDS).flatMap(([kind, { isOff }]) => (isOff ? [kind] : [])),
    /** 存下来的时候有哪些种类。以后多出来的，照新的默认来，见 upgrade.js。 */
    kinds: Object.keys(NOTICE_KINDS),
    /** 提示音的音量，0 是不响。 */
    volume: 0.5,
    /** 想要的道具，名字里包含就算。 @type {string[]} */
    wanted: [],
    /** 每个副本想打到多少贡献：副本编号 → 数值。 @type {Record<string, number>} */
    honor: {},
    /** 放了要提醒的技能和召唤：`skill:123` → 名字。 @type {Record<string, string>} */
    actions: {},
  },
  on: {},
  actions: {
    seen: (state) => ({ ...state, list: state.list.map((notice) => ({ ...notice, isSeen: true })) }),
    clear: (state) => ({ ...state, list: [] }),
    toggle: (state, kind) => ({ ...state, off: flip(state.off, kind) }),
    setVolume: (state, volume) => ({ ...state, volume: Math.min(1, Math.max(0, Number(volume) || 0)) }),
    toggleWanted: (state, name) => (name ? { ...state, wanted: flip(state.wanted, name) } : state),
    setHonor(state, { questId, value }) {
      const { [questId]: _, ...honor } = state.honor;
      return { ...state, honor: value > 0 ? { ...honor, [questId]: value } : honor };
    },
    toggleAction(state, { key, name }) {
      const { [key]: known, ...actions } = state.actions;
      return { ...state, actions: known === undefined ? { ...actions, [key]: name } : actions };
    },
    /** 探险队到时间了。后台不会自己醒来，由面板来说。 */
    expeditionBack: (state, { name, endsAt }, now) => addNotices(state, [{ kind: 'expedition', id: `expedition:${endsAt}`, text: `「${name}」的探险队回来了` }], now),
  },
};

/** 关掉的、已经提醒过的不加。 @param {{kind: string, id: string, text: string}[]} found */
export function addNotices(state, found, now) {
  const added = found.filter(({ kind, id }) => !state.off.includes(kind) && !state.list.some((notice) => notice.id === id)).map((notice) => ({ ...notice, at: now, isSeen: false }));
  return added.length > 0 ? { ...state, list: [...added, ...state.list].slice(0, MAX_NOTICES) } : state;
}

export const countUnseen = ({ list }) => list.filter(({ isSeen }) => !isSeen).length;

/* ---------- 这一次有什么要提醒的 ---------- */

/** 结算页。 */
function fromResult({ path, response }, { quests, notices: { wanted } }) {
  const result = response?.option?.result_data;
  const found = [];
  const dropped = (rewardsIn(response) ?? []).filter(({ name }) => wanted.some((word) => name.includes(word))).map(({ name, count }) => (count > 1 ? `${name} ×${count}` : name));
  if (dropped.length > 0) found.push({ kind: 'drop', id: `drop:${path}`, text: `${questOfRaid(quests, raidIdIn(path))?.name ?? '刚才的副本'} 掉了 ${dropped.join('、')}` });
  if (isOn(result?.appearance?.is_quest) && !isOn(result.appearance.is_retry)) found.push({ kind: 'hell', id: `hell:${path}`, text: '出现了 HELL 副本' });
  if (isOn(result?.replicard?.has_occurred_event)) found.push({ kind: 'chest', id: `chest:${path}`, text: '沙盒出现了宝箱' });
  return found;
}

function fromBattle(record, before, { honor, actions }) {
  const found = [];
  const { raidId, questId, name } = record;
  if (record.result && !before?.result) {
    if (record.result === 'lose') found.push({ kind: 'lose', id: `lose:${raidId}`, text: `${name}：队伍全灭` });
    else found.push({ kind: 'win', id: `win:${raidId}`, text: `${name}：战斗结束` });
  }
  const aim = honor[questId];
  if (aim && record.honor >= aim && (before?.honor ?? 0) < aim) found.push({ kind: 'honor', id: `honor:${raidId}`, text: `${name}：贡献到了 ${aim.toLocaleString('en-US')}` });
  const count = (battle) => battle?.turns.reduce((sum, turn) => sum + turn.actions.length, 0) ?? 0;
  const used = count(record) > count(before) ? record.turns.flatMap((turn) => turn.actions).at(-1) : null;
  const key = used && `${used.kind}:${used.id}`;
  if (key && actions[key]) found.push({ kind: 'action', id: `${key}:${raidId}:${count(record)}`, text: `放了「${actions[key]}」` });
  return found;
}

/** Boss 剩百分之几时，说贡献还不够、另一场快打完了。 */
const LATE_HP = 20;
const NEAR_HP = 10;

/**
 * 队友打了一下之后，这一场有什么要提醒的。
 * @param {import('../live/fights.js').Fight} before
 * @param {import('../live/fights.js').Fight} after
 * @param {{settings: typeof notices.initial, isFront: boolean}} known isFront 是不是正在打的那一场
 */
export function findTeamNotices(before, after, { settings, isFront }) {
  const { state, live, room, view } = after;
  const { raidId, questId } = state;
  const name = room?.name || state.bosses[0]?.name || '副本';
  const [from, to] = [before, after].map((fight) => totalHp(fight.state));
  const crosses = (line) => from > line && to <= line;
  const found = [];
  if (state.ended) {
    // 「战斗结束」开着的话，那边会说。
    if (!before.state.ended && !isFront && settings.off.includes('win')) found.push({ kind: 'other', id: `other:${raidId}:over`, text: `${name}：队友打完了` });
    return found;
  }
  const aim = settings.honor[questId];
  const points = live.members.find(({ id }) => id === live.me)?.points ?? 0;
  if (aim && points < aim && crosses(LATE_HP)) found.push({ kind: 'late', id: `late:${raidId}`, text: `${name}：只剩 ${LATE_HP}% 了，贡献才 ${points.toLocaleString('en-US')}，还差 ${(aim - points).toLocaleString('en-US')}` });
  if (!isFront && crosses(NEAR_HP)) found.push({ kind: 'other', id: `other:${raidId}:near`, text: `${name}：只剩 ${NEAR_HP}% 了` });
  const line = (view?.lines ?? []).findLast(crosses);
  if (line !== undefined) found.push({ kind: 'line', id: `line:${raidId}:${line}`, text: `${name}：队友打到 ${line}% 了，留意预兆` });
  return found;
}

function fromGoals(items, before) {
  const isMet = (item) => item && item.goal > 0 && item.count >= item.goal;
  return items.filter((item) => isMet(item) && before.some((known) => known.key === item.key && !isMet(known))).map(({ key, name, count, goal }) => ({ kind: 'goal', id: `goal:${key}:${goal}`, text: `${name} 够了：${count}/${goal}` }));
}

/**
 * 比较这一次前后的资料，找出要提醒的事。
 * @param {import('./index.js').PageEvent} event
 * @param {Record<string, any>} before
 * @param {Record<string, any>} after
 */
export function findNotices(event, before, after) {
  const { notices: settings, battles, goals } = after;
  const changed = battles.filter((record) => !before.battles.includes(record));
  const found = event.endpoint === 'result' ? fromResult(event, after) : changed.flatMap((record) => fromBattle(record, before.battles.find(({ raidId }) => raidId === record.raidId), settings));
  return [
    ...found,
    ...(goals === before.goals ? [] : fromGoals(goals.items, before.goals.items)),
  ];
}
