/**
 * 掉落统计：每个副本打了几次、各种道具出了多少。只算自己的，存在这台电脑上。
 */
import { itemPicture } from '../pictures.js';
import { listOf, nameOf } from './read.js';
import { questOfRaid, raidIdIn } from './quests.js';
import { historyIn, rewardsIn } from './rewards.js';

const MAX_QUESTS = 200;
/** 记住算过的房间，重新打开结算页或历史记录时不会重复算。 */
const MAX_COUNTED = 3000;

/**
 * @typedef {object} QuestDrops
 * @property {string} name
 * @property {number} runs  有几次看到了掉落
 * @property {number} at    最近一次
 * @property {Record<string, {name: string, box: string, times: number, count: number, image?: string}>} items
 *   键是「箱子:道具」；times 是有几次出过，count 是一共几个
 */

function countRun(state, { raidId, quest, rewards }, now) {
  const id = quest.questId ?? quest.name;
  const known = state.quests[id] ?? { name: quest.name, runs: 0, items: {} };
  const items = { ...known.items };
  const seen = new Set();
  for (const { box, key, name, count, image } of rewards) {
    const slot = `${box}:${key}`;
    const item = items[slot] ?? { name, box, times: 0, count: 0 };
    items[slot] = { ...item, ...(image && { image }), name, times: item.times + (seen.has(slot) ? 0 : 1), count: item.count + count };
    seen.add(slot);
  }
  const all = { ...state.quests, [id]: { name: quest.name || known.name, runs: known.runs + 1, at: now, items } };
  const kept = Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_QUESTS);
  return { quests: Object.fromEntries(kept), counted: [raidId, ...state.counted].slice(0, MAX_COUNTED) };
}

export const drops = {
  /** @type {{quests: Record<string, QuestDrops>, counted: string[]}} */
  initial: { quests: {}, counted: [] },
  on: {
    result(state, { path, response }, { now, data, miss }) {
      const raidId = raidIdIn(path);
      if (!raidId || state.counted.includes(raidId)) return state;
      const rewards = rewardsIn(response, miss);
      if (!rewards) return state;
      const quest = questOfRaid(data.quests, raidId);
      // 不知道是哪个副本就不算，不然会混在一起。
      return quest ? countRun(state, { raidId, quest, rewards }, now) : state;
    },
    resultDetail(state, { path, response }, { now, data, miss }) {
      const raidId = raidIdIn(path);
      if (!raidId || state.counted.includes(raidId)) return state;
      const history = historyIn(response);
      if (!history || !history.name) {
        miss('历史记录里的掉落');
        return state;
      }
      const quest = questOfRaid(data.quests, raidId) ?? { questId: questIdByName(data.quests, history.name), name: history.name };
      return countRun(state, { raidId, quest, rewards: history.rewards }, now);
    },
  },
  actions: {
    remove(state, id) {
      const { [id]: _, ...quests } = state.quests;
      return { ...state, quests };
    },
    clear: (state) => ({ ...state, quests: {} }),
  },
};

const questIdByName = ({ names }, name) => Object.entries(names).find(([, quest]) => nameOf(quest.name) === nameOf(name))?.[0] ?? null;

/** 打得最多的排前面，道具按出现的次数排。 */
export function viewDrops({ quests }) {
  return Object.entries(quests)
    .map(([id, { name, runs, at, items }]) => ({
      id,
      name,
      runs,
      at,
      items: listOf(items)
        .map((item) => ({ ...item, picture: itemPicture(item.image), rate: item.times / runs, average: item.count / runs }))
        .sort((a, b) => b.times - a.times || b.count - a.count),
    }))
    .sort((a, b) => b.runs - a.runs);
}
