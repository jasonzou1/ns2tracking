/**
 * 打过的副本带的是什么队伍、打得怎么样，下次进同一个副本之前可以翻出来看。
 * 看过结算页的战斗才会记。
 */
import { findPartyOf, lineupOf } from '../party.js';
import { summarizeBattle } from '../record/battles.js';
import { listParties } from './current.js';
import { raidIdIn } from './quests.js';

const MAX_LOADOUTS = 80;
const MAX_RESULTS = 5;

/**
 * @typedef {object} Result
 * @property {number} at
 * @property {number} turn
 * @property {number} elapsed
 * @property {number} damage
 * @property {number|null} speed 每分钟的伤害
 * @property {number} honor
 * @property {boolean} isSolo
 * @property {boolean} isReloaded
 *
 * @typedef {object} Loadout
 * @property {string} key
 * @property {string} questId
 * @property {string} name     副本的名字
 * @property {import('../party.js').Party} party
 * @property {number} runs
 * @property {Result[]} results 最近的在前
 */

const resultOf = (record, now) => {
  const { damage, elapsed, speed } = summarizeBattle(record);
  return { at: now, turn: record.turn, elapsed, damage, speed, honor: record.honor, isSolo: record.isSolo, isReloaded: record.isReloaded };
};

export const loadouts = {
  initial: {
    /** 正要进的是哪个副本。 @type {string|null} */
    questId: null,
    /** 最近用过的在前。 @type {Loadout[]} */
    list: [],
  },
  on: {
    supporter: (state, { path }) => {
      const questId = /\/supporter\w*\/(\d+)/.exec(path)?.[1];
      return questId && questId !== state.questId ? { ...state, questId } : state;
    },
    questCheck: (state, { request }) => (request?.quest_id && String(request.quest_id) !== state.questId ? { ...state, questId: String(request.quest_id) } : state),
    result(state, { path }, { now, data }) {
      const record = data.battles.find(({ raidId }) => raidId === raidIdIn(path));
      // 已经有掉落的，是又打开了一次结算页。
      if (!record?.questId || record.rewards) return state;
      const found = findPartyOf(listParties(data).filter(({ gear, isPartial }) => gear && !isPartial), record.fighters.map(({ id }) => id));
      if (!found) return state;
      const { before: _, ...party } = found;
      const key = `${record.questId}:${lineupOf(party)}`;
      const known = state.list.find((loadout) => loadout.key === key);
      const loadout = { key, questId: record.questId, name: record.name, party, runs: (known?.runs ?? 0) + 1, results: [resultOf(record, now), ...(known?.results ?? [])].slice(0, MAX_RESULTS) };
      return { ...state, list: [loadout, ...state.list.filter((other) => other !== known)].slice(0, MAX_LOADOUTS) };
    },
  },
  actions: {
    remove: (state, key) => ({ ...state, list: state.list.filter((loadout) => loadout.key !== key) }),
  },
};

/** 打过哪些副本，正要进的排在最前面。 @param {typeof loadouts.initial} state */
export function viewLoadouts({ questId, list }) {
  const quests = [...new Map(list.map((loadout) => [loadout.questId, loadout.name])).entries()].map(([id, name]) => ({ id, name, count: list.filter((loadout) => loadout.questId === id).length }));
  return { current: quests.some(({ id }) => id === questId) ? questId : null, quests: quests.sort((a, b) => Number(b.id === questId) - Number(a.id === questId)) };
}

/** 队伍的属性看主手武器。 */
export const elementOfParty = ({ gear }) => gear.weapons[0]?.element ?? '';

/** 打得最快的一次，每分钟多少伤害。刷新过页面的不准，不算。 @param {Loadout} loadout */
export const bestSpeed = ({ results }) => Math.max(0, ...results.filter(({ isReloaded }) => !isReloaded).map(({ speed }) => speed ?? 0));

/**
 * 一个副本打过的配置。
 * @param {typeof loadouts.initial} state
 * @param {{questId: string, element?: string, isSolo?: boolean, isFastest?: boolean}} filter isFastest 打得快的排前面，否则最近打的在前
 */
export function listLoadouts({ list }, { questId, element = '', isSolo = false, isFastest = false }) {
  const found = list.filter((loadout) => loadout.questId === questId && (!element || elementOfParty(loadout.party) === element) && (!isSolo || loadout.results.some((result) => result.isSolo)));
  return isFastest ? found.sort((a, b) => bestSpeed(b) - bestSpeed(a)) : found;
}
