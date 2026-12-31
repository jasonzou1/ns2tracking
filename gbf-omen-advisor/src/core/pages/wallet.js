/**
 * 抽卡资源：宝晶石和传说抽奖券，够抽几井。
 */
import { gameDay, japanClock, listOf, toNumber } from './read.js';

/** 奖券的编号，和一张抵多少宝晶石。 */
const TICKETS = { single: { id: 20011, worth: 300 }, ten: { id: 20010, worth: 3000 } };
const DRAW_COST = 300;
/** 抽满这么多次可以任选一个。 */
export const DRAWS_PER_SPARK = 300;
const DAY = 86_400_000;

function countTickets(lineup, { id }) {
  const tickets = listOf(lineup).flatMap(({ legend_gacha_ticket_list: list }) => listOf(list));
  return toNumber(tickets.find(({ ticket_id: ticket }) => Number(ticket) === id)?.ticket_num) ?? 0;
}

export const wallet = {
  /** `since` 从哪天开始攒的，由玩家点「从今天开始数」。 */
  initial: { at: null, stones: null, single: null, ten: null, since: null },
  on: {
    gachaList(state, { response }, { now, miss }) {
      const stones = toNumber(response?.stone_num);
      const lineup = response?.legend?.lineup;
      if (stones === null) miss('宝晶石的数量');
      if (!lineup) miss('传说抽奖券的数量');
      const tickets = lineup ? { single: countTickets(lineup, TICKETS.single), ten: countTickets(lineup, TICKETS.ten) } : {};
      return { ...state, at: now, stones: stones ?? state.stones, ...tickets };
    },
  },
  actions: {
    restart: (state, _payload, now) => ({ ...state, since: gameDay(now) }),
    stopCounting: (state) => ({ ...state, since: null }),
  },
};

/** @returns 还没读到时是 null */
export function viewWallet({ at, stones, single, ten, since }, now) {
  if (stones === null) return null;
  const draws = Math.floor((stones + (single ?? 0) * TICKETS.single.worth + (ten ?? 0) * TICKETS.ten.worth) / DRAW_COST);
  return {
    at,
    stones,
    single: single ?? 0,
    ten: ten ?? 0,
    draws,
    sparks: Math.floor(draws / DRAWS_PER_SPARK),
    rest: draws % DRAWS_PER_SPARK,
    /** 攒井第几天，没在数就是 null。 */
    day: since === null ? null : Math.round((japanClock(gameDay(now), 0) - japanClock(since, 0)) / DAY) + 1,
  };
}
