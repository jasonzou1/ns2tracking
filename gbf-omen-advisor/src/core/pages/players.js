/**
 * 标记过的玩家：打分、写备注，下次在房间里遇到时能认出来。只存在这台电脑上。
 */
import { isOn, listOf, toNumber } from './read.js';

const MAX_RATING = 5;

/** @typedef {{id: string, name: string, rank: number|null, rating: number, comment: string, at: number}} MarkedPlayer */

const change = (state, id, edit) => state.map((player) => (player.id === id ? { ...player, ...edit } : player));

export const players = {
  /** 最近标记的在前。 @type {MarkedPlayer[]} */
  initial: [],
  on: {},
  actions: {
    /** 已经标记过的，更新成现在的名字和等级。 */
    mark(state, { id, name, rank }, now) {
      if (state.some((player) => player.id === id)) return change(state, id, { name, rank });
      return [{ id, name, rank, rating: 0, comment: '', at: now }, ...state];
    },
    edit: (state, { id, ...edit }) => change(state, id, edit),
    remove: (state, id) => state.filter((player) => player.id !== id),
    /** 从文件里读进来的，和现有的合并；同一个人用文件里的。 */
    merge(state, list) {
      const added = readPlayers(list);
      return [...added, ...state.filter(({ id }) => !added.some((player) => player.id === id))];
    },
  },
};

/** 文件里的内容不一定对，格式不对的跳过。 */
export const readPlayers = (list) =>
  listOf(list).flatMap((player) => {
    const id = String(player?.id ?? '');
    if (!/^\d+$/.test(id)) return [];
    // 别的插件导出的叫 rate。
    const rating = Math.min(MAX_RATING, Math.max(0, toNumber(player.rating ?? player.rate) ?? 0));
    return [{ id, name: String(player.name ?? ''), rank: toNumber(player.rank), rating, comment: String(player.comment ?? ''), at: isOn(player.at) ? Number(player.at) : 0 }];
  });
