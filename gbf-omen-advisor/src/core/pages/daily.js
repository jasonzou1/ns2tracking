/**
 * 每日统计：今天打了哪些副本、花了多少体力、掉了什么。日本时间早上 5 点换一天。
 */
import { itemPicture, questPicture } from '../pictures.js';
import { gameDay, toNumber } from './read.js';
import { raidIdOf } from './quests.js';
import { addRewards, rewardsIn } from './rewards.js';

/** 小红一瓶回复的 AP。 */
const AP_PER_HALF = 75;

/**
 * @typedef {object} DailyQuest
 * @property {number} count    今天打了几次
 * @property {number} cost     一次的消耗
 * @property {boolean} isSandbox 用的是沙盒的 AAP
 * @property {boolean} isPinned 钉住的，明天也列出来
 */

const emptyDay = () => ({ ap: 0, aap: 0, bp: 0, raids: [], rewards: {} });
const NEW_QUEST = { count: 0, cost: 0, isSandbox: false, isPinned: false };

/** 换了一天就清零，钉住的副本留着。 */
function onDay(state, now) {
  const day = gameDay(now);
  if (state.day === day) return state;
  const pinned = Object.entries(state.quests).filter(([, { isPinned }]) => isPinned);
  return { day, ...emptyDay(), quests: Object.fromEntries(pinned.map(([id, quest]) => [id, { ...quest, count: 0 }])) };
}

function changeQuest(state, id, change) {
  const quest = state.quests[id] ?? NEW_QUEST;
  return { ...state, quests: { ...state.quests, [id]: { ...quest, ...change(quest) } } };
}

const questIdOf = (request) => (request?.quest_id ? String(request.quest_id) : null);

/** 开本之前会先问一次要花多少体力。 */
const readCost = (field, isSandbox) => (state, { request, response }, { now, miss }) => {
  const [id, cost] = [questIdOf(request), toNumber(response?.[field])];
  if (!id || cost === null) {
    miss('副本的消耗');
    return state;
  }
  return changeQuest(onDay(state, now), id, () => ({ cost, isSandbox }));
};

function spend(state, id) {
  const { cost = 0, isSandbox = false } = state.quests[id] ?? {};
  return isSandbox ? { ...state, aap: state.aap + cost } : { ...state, ap: state.ap + cost };
}

const enter = (state, raidId) => (raidId ? { ...state, raids: [...state.raids, String(raidId)] } : state);

export const daily = {
  initial: { day: null, ...emptyDay(), quests: {} },
  on: {
    questCost: readCost('action_point', false),
    replicardCost: readCost('consume_aap', true),
    questStart: (state, { request, response }, { now }) => enter(spend(onDay(state, now), questIdOf(request)), response?.raid_id),
    raidJoin(state, { request }, { now }) {
      const today = onDay(state, now);
      return enter({ ...today, bp: today.bp + (toNumber(request?.select_bp) ?? 0) }, request?.raid_id);
    },
    questSkip(state, { request }, { now }) {
      const id = questIdOf(request);
      return id ? changeQuest(spend(onDay(state, now), id), id, ({ count }) => ({ count: count + 1 })) : state;
    },
    /** 真正开打才算一次。中途刷新会再来一遍，所以算过的房间要去掉。 */
    start(state, event, { now }) {
      const today = onDay(state, now);
      const raidId = raidIdOf(event);
      const questId = questIdOf(event.response);
      if (!questId || !today.raids.includes(raidId)) return today;
      const entered = { ...today, raids: today.raids.filter((id) => id !== raidId) };
      return changeQuest(entered, questId, ({ count }) => ({ count: count + 1 }));
    },
    result(state, { response }, { now }) {
      const rewards = rewardsIn(response);
      if (!rewards) return state;
      const today = onDay(state, now);
      return { ...today, rewards: addRewards(today.rewards, rewards) };
    },
  },
  actions: {
    pin: (state, id) => (state.quests[id] ? changeQuest(state, id, ({ isPinned }) => ({ isPinned: !isPinned })) : state),
  },
};

/** @param {Record<string, {name: string}>} names 副本编号 → 名字，见 quests.js */
export function viewDaily(state, names, now) {
  const { day, ap, aap, bp, quests, rewards } = onDay(state, now);
  const list = Object.entries(quests).map(([id, quest]) => ({ id, name: names[id]?.name ?? `副本 ${id}`, picture: questPicture(id), ...quest }));
  const played = list.filter(({ count, isPinned }) => count > 0 || isPinned).sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.count - a.count);
  const drops = Object.entries(rewards).map(([key, { name, count, image }]) => ({ key, name, count, picture: itemPicture(image) }));
  if (played.length === 0 && drops.length === 0 && ap + aap + bp === 0) return null;
  return {
    day,
    ap,
    aap,
    bp,
    /** 相当于几瓶小红。 */
    halves: Math.ceil(ap / AP_PER_HALF),
    runs: played.reduce((sum, { count }) => sum + count, 0),
    quests: played,
    drops: drops.sort((a, b) => b.count - a.count),
  };
}
