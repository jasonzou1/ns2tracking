/**
 * 打过的副本叫什么，最近进过的房间是哪个副本。
 * 结算、历史记录这些页面只有房间编号，要靠这里对上号。
 */
import { listOf, nameOf, pastMoment } from './read.js';

const MAX_NAMES = 300;
const MAX_RAIDS = 60;

/** 房间的编号，开战时在返回的数据里，之后的行动在请求里。 */
export const raidIdOf = ({ request, response }) => {
  const id = response?.raid_id ?? request?.raid_id;
  return id === undefined || id === null ? null : String(id);
};
/** 结算页的地址以房间编号结尾：`/resultmulti/content/index/12345`。 */
export const raidIdIn = (path) => /\/(\d+)(?:\/\d*)?\/?$/.exec(path)?.[1] ?? null;

/** 第一个敌人的名字，带等级，例如「Lv200 ウィルナス」。 */
export function questName(response) {
  const [boss] = listOf(response?.boss?.param);
  return nameOf(boss?.monster) || nameOf(boss?.name);
}

const newest = (list, limit) => list.sort((a, b) => b.at - a.at).slice(0, limit);

function rememberRaid(raids, raid) {
  const known = raids.find(({ id }) => id === raid.id);
  // 已经知道是哪个副本的，不要被没写副本编号的记录盖掉。
  if (known?.questId && !raid.questId) return raids;
  return newest([{ ...known, ...raid }, ...raids.filter(({ id }) => id !== raid.id)], MAX_RAIDS);
}

export const quests = {
  /** names：副本编号 → 名字；raids：最近的房间，从新到旧。 */
  initial: { names: {}, raids: [] },
  on: {
    start(state, event, { now }) {
      const { response } = event;
      const name = questName(response);
      const questId = response?.quest_id ? String(response.quest_id) : null;
      const id = raidIdOf(event);
      if (!name) return state;
      const raids = id ? rememberRaid(state.raids, { id, questId, name, at: now }) : state.raids;
      if (!questId || state.names[questId]?.name === name) return { ...state, raids };
      const names = newest([...Object.entries(state.names).map(([key, value]) => ({ key, ...value })), { key: questId, name, at: now }].filter(({ key, name: own }) => key !== questId || own === name), MAX_NAMES);
      return { raids, names: Object.fromEntries(names.map(({ key, ...value }) => [key, value])) };
    },
    unclaimedRaids(state, { response }, { now }) {
      const raids = listOf(response?.list).reduce(
        (all, { raid_id: id, chapter_name: name, finish_time: finished }) => rememberRaid(all, { id: String(id), questId: null, name: nameOf(name), at: pastMoment(finished, now) ?? now }),
        state.raids,
      );
      return { ...state, raids };
    },
  },
};

/** @returns {{questId: string|null, name: string}|null} */
export const questOfRaid = ({ raids }, raidId) => raids.find(({ id }) => id === raidId) ?? null;
