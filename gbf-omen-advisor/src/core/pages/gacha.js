/**
 * 抽卡：现在的卡池和概率，自己抽到过什么，按概率模拟着抽。
 */
import { summonPicture, weaponPicture } from '../pictures.js';
import { dig, isOn, listOf, nameOf, toNumber } from './read.js';

/** 游戏里稀有度的编号。 */
const [SR, SSR] = [3, 4];
/** 抽卡概率里的种类：0、1 是武器，2 是召唤石。 */
const SUMMON_CATEGORY = 2;
export const DRAWS_PER_TEN = 10;
const MAX_RECORDS = 60;

/**
 * @typedef {object} Prize SSR
 * @property {string} id
 * @property {string} name
 * @property {'weapon'|'summon'} kind
 * @property {string} character 抽到这把武器会加入的角色
 * @property {number} rate      0～1
 * @property {boolean} isPickup
 *
 * @typedef {object} Rates
 * @property {string} id  哪个卡池
 * @property {number} at
 * @property {number} r
 * @property {number} sr
 * @property {Prize[]} ssr
 *
 * @typedef {object} DrawRecord 一个卡池里抽到的
 * @property {string} key
 * @property {string} start
 * @property {string} end
 * @property {number} draws
 * @property {number|null} used 井的进度，用来看出是不是重新打开了结果页
 * @property {{id: string, name: string, kind: string, isNew: boolean}[]} ssr
 */

const kindOf = (category) => (Number(category) === SUMMON_CATEGORY ? 'summon' : 'weapon');

function readRates(appear, id, now) {
  const prizes = listOf(appear).flatMap(({ rarity, category, item }) => listOf(item).map((entry) => ({ rarity: Number(rarity), kind: kindOf(category), entry, rate: (toNumber(entry.drop_rate) ?? 0) / 100 })));
  const sum = (test) => prizes.filter(({ rarity }) => test(rarity)).reduce((total, { rate }) => total + rate, 0);
  return {
    id,
    at: now,
    r: sum((rarity) => rarity < SR),
    sr: sum((rarity) => rarity === SR),
    ssr: prizes
      .filter(({ rarity }) => rarity === SSR)
      .map(({ kind, entry, rate }) => ({ id: String(entry.reward_id), name: nameOf(entry.name), kind, character: nameOf(entry.character_name), rate, isPickup: Boolean(entry.incidence) }))
      .sort((a, b) => Number(b.isPickup) - Number(a.isPickup) || b.rate - a.rate),
  };
}

export const gacha = {
  initial: {
    /** 现在的卡池。 @type {{at: number, id: string, key: string, start: string, end: string}|null} */
    pool: null,
    /** 1 是平时的概率，2 是十连的最后一抽（保底 SR）。 @type {Record<string, Rates>} */
    rates: {},
    /** 最近的卡池在前。 @type {DrawRecord[]} */
    records: [],
  },
  on: {
    gachaList(state, { response }, { now }) {
      const lineup = listOf(dig(response, 'legend', 'lineup')).find(({ class_name: name }) => name === 'prt-title-legend10');
      if (!lineup) return state;
      return { ...state, pool: { at: now, id: String(lineup.id), key: String(response.legend.random_key ?? ''), start: nameOf(lineup.service_start), end: nameOf(lineup.service_end) } };
    },
    gachaRates(state, { path, response }, { now, miss }) {
      const [, id, part] = /\/legend\/(\d+)\/(\d+)/.exec(path) ?? [];
      if (!part) return state;
      const rates = readRates(response?.appear, id, now);
      if (rates.ssr.length === 0) {
        miss('抽卡的概率');
        return state;
      }
      // 换了卡池，旧的概率就没用了。
      const kept = Object.entries(state.rates).filter(([, other]) => other.id === id);
      return { ...state, rates: { ...Object.fromEntries(kept), [part]: rates } };
    },
    gachaResult(state, { response }, { miss }) {
      const drawn = listOf(response?.result);
      if (drawn.length === 0) {
        miss('抽卡的结果');
        return state;
      }
      const key = String(response.random_key ?? '');
      const used = toNumber(dig(response, 'ceiling', 'use_count'));
      const known = state.records.find((record) => record.key === key) ?? { key, start: nameOf(dig(response, 'ceiling', 'start')), end: nameOf(dig(response, 'ceiling', 'end')), draws: 0, used: null, ssr: [] };
      // 重新打开结果页时，井的进度不变。
      if (used !== null && used === known.used) return state;
      const ssr = drawn
        .filter(({ reward_rare_val: rarity }) => Number(rarity) === SSR)
        .map(({ reward_id: id, reward_name: name, reward_type: type, is_new: isNew }) => ({ id: String(id), name: nameOf(name), kind: String(type), isNew: isOn(isNew) }));
      const record = { ...known, draws: known.draws + drawn.length, used, ssr: [...known.ssr, ...ssr] };
      return { ...state, records: [record, ...state.records.filter((other) => other.key !== key)].slice(0, MAX_RECORDS) };
    },
  },
  actions: {
    removeRecord: (state, key) => ({ ...state, records: state.records.filter((record) => record.key !== key) }),
  },
};

/** @param {{id: string, kind: string}} prize */
export const prizePicture = (prize) => (prize.kind === 'summon' ? summonPicture : weaponPicture)(prize);

/** 一共抽了几次、出了几个 SSR。 @param {{draws: number, ssr: object[]}[]} records */
export function sumRecords(records) {
  const draws = records.reduce((sum, record) => sum + record.draws, 0);
  const ssr = records.reduce((sum, record) => sum + record.ssr.length, 0);
  return { draws, ssr, rate: draws > 0 ? ssr / draws : null };
}

/* ---------- 概率 ---------- */

/** 抽 `draws` 次，至少出一个的机会。十连的最后一抽概率不一样。 @param {Record<string, Rates>} rates @param {string} id */
export function chanceOf(rates, id, draws) {
  const rateIn = (part) => rates[part]?.ssr.find((prize) => prize.id === id)?.rate ?? 0;
  const guaranteed = rates[2] ? Math.floor(draws / DRAWS_PER_TEN) : 0;
  return 1 - (1 - rateIn(1)) ** (draws - guaranteed) * (1 - rateIn(2)) ** guaranteed;
}

/** 两种概率都读到了、而且是同一个卡池，才能模拟。 */
export const canSimulate = ({ rates }) => Boolean(rates[1] && rates[2] && rates[1].id === rates[2].id);

/** 按概率抽一次。概率加起来因为四舍五入不一定正好是 1，多出来的算最常见的。 @returns {Prize|'r'|'sr'} */
function drawOne({ r, sr, ssr }, random) {
  let left = random() * (r + sr + ssr.reduce((sum, { rate }) => sum + rate, 0));
  for (const prize of ssr) {
    left -= prize.rate;
    if (left < 0) return prize;
  }
  return left < sr || r === 0 ? 'sr' : 'r';
}

/**
 * @typedef {object} Simulation
 * @property {number} draws
 * @property {Prize[]} ssr      一共抽到的
 * @property {{r: number, sr: number, ssr: Prize[]}} last 最后一次十连
 */

/** 接着上次抽 `times` 次十连。 @param {Record<string, Rates>} rates @param {Simulation|null} before @param {() => number} [random] */
export function simulate(rates, times, before = null, random = Math.random) {
  let { draws, ssr } = before ?? { draws: 0, ssr: [] };
  let last = { r: 0, sr: 0, ssr: [] };
  for (let i = 0; i < times; i += 1) {
    const drawn = Array.from({ length: DRAWS_PER_TEN }, (_, at) => drawOne(rates[at === DRAWS_PER_TEN - 1 ? 2 : 1], random));
    last = { r: drawn.filter((item) => item === 'r').length, sr: drawn.filter((item) => item === 'sr').length, ssr: drawn.filter((item) => typeof item === 'object') };
    draws += DRAWS_PER_TEN;
    ssr = [...ssr, ...last.ssr];
  }
  return { draws, ssr, last };
}

/** 同一个合在一起，数量多的在前。 @template {{id: string}} T @param {T[]} prizes @returns {(T & {count: number})[]} */
export function countPrizes(prizes) {
  const counted = new Map();
  for (const prize of prizes) counted.set(prize.id, { ...prize, count: (counted.get(prize.id)?.count ?? 0) + 1 });
  return [...counted.values()].sort((a, b) => b.count - a.count);
}
