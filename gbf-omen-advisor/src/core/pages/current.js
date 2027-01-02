/**
 * 现在用的是哪支队伍。三个地方看得出来，以最新的为准：
 * 编队页上正显示着哪支、进副本时选了哪支、战斗里真正上场的是谁。
 */
import { readLineup } from '../battle-party.js';
import { findPartyOf, readParty } from '../party.js';
import { dig } from './read.js';

/**
 * @typedef {object} Current
 * @property {''|'page'|'choice'|'battle'} from 编队页上看的、进副本时选的、战斗里上场的；还不知道是空的
 * @property {string} id      编队页上看的是哪支
 * @property {string} place   第几组第几队，不知道是空的
 * @property {string} raidId  哪一场战斗
 * @property {import('../party.js').Party|null} lineup 从战斗数据里拼出来的，见 battle-party.js
 * @property {number} at
 */

/** 为什么说现在用的是它。 @type {Record<Exclude<Current['from'], ''>, string>} */
export const SOURCES = { page: '编队页上正显示着它', choice: '进副本时选的是它', battle: '战斗里带的是它' };

/** @type {Current} */
const UNKNOWN = { from: '', id: '', place: '', raidId: '', lineup: null, at: 0 };

/** 主角倒下之后再进同一场战斗，游戏就不给主角的技能了，照之前的。 */
function keepSkills(lineup, earlier) {
  const { leader } = lineup.gear;
  if (earlier?.id !== lineup.id || leader.skills.length > 0) return lineup;
  return { ...lineup, gear: { ...lineup.gear, leader: { ...leader, skills: earlier.gear.leader.skills } } };
}

const choose = (state, place, at) => (place ? { ...UNKNOWN, from: 'choice', place: String(place), at } : state);

export const current = {
  initial: UNKNOWN,
  on: {
    deck(state, { response }, { now }) {
      const party = readParty(response, now);
      return party ? { ...UNKNOWN, from: 'page', id: party.id, place: party.place, at: now } : state;
    },
    /** 选召唤石的页面上写着上次用的是哪支，开打时用的多半就是它。 */
    supporter(state, { response }, { now }) {
      const { last_used_group_priority: group, last_used_deck_priority: order } = dig(response, 'option', 'auto_select', 'decks_info') ?? {};
      return group && order ? choose(state, `${group}${order}`, now) : state;
    },
    questStart: (state, { request }, { now }) => choose(state, request?.deck_id, now),
    raidJoin: (state, { request }, { now }) => choose(state, request?.user_deck_priority, now),
    start(state, { response }, { now }) {
      const raidId = String(response?.raid_id ?? '');
      // 回到以前就在打的战斗时，不知道那场选的是第几队：刚选过的、刷新同一场的才算。
      const place = state.from === 'choice' || state.raidId === raidId ? state.place : '';
      const lineup = readLineup(response, now, place);
      return lineup ? { from: 'battle', id: '', place, raidId, lineup: keepSkills(lineup, state.lineup), at: now } : state;
    },
  },
};

const idsOf = (party) => party.members.map(({ id }) => id);
const mainOf = ({ gear }, slot) => gear[slot][0]?.id ?? '';
const restOf = ({ bench, gear }) => [bench.map(({ id }) => id).sort(), gear.summons.map((summon) => summon?.id ?? '').sort()].join(';');

/**
 * 看过的编队里，战斗里上场的是哪一支：前排的人、主召唤一样，主手武器也一样。
 * 武器换了外观时编号可能不同，这时要正好是进副本时选的那一队才算。
 */
function findLineup(parties, lineup) {
  const isSame = (party) =>
    findPartyOf([party], idsOf(lineup)) && mainOf(party, 'summons') === mainOf(lineup, 'summons') && (mainOf(party, 'weapons') === mainOf(lineup, 'weapons') || (lineup.place !== '' && party.place === lineup.place));
  const found = parties.filter((party) => party.gear && isSame(party));
  return found.find(({ place }) => place === lineup.place) ?? found[0] ?? null;
}

/**
 * @typedef {object} CurrentParty
 * @property {import('../party.js').Party} party 武器盘没读到过的标着 isPartial
 * @property {Current['from']} from
 * @property {number} at      什么时候知道用的是它
 * @property {boolean} isStale 看过编队页之后又换过人或者召唤石，武器盘可能也变了
 * @property {import('../party.js').Party['support']} [support] 这一场用的好友召唤石，只有战斗里看得到
 */

/**
 * 现在用的队伍，不知道时是 null。
 * @param {{parties: import('../party.js').Party[], current?: Current}} data
 * @returns {CurrentParty|null}
 */
export function currentParty({ parties, current: { from, id, place, lineup, at } = UNKNOWN }) {
  if (from === 'battle') {
    const known = findLineup(parties, lineup);
    return { party: known ?? lineup, from, at, isStale: known !== null && restOf(known) !== restOf(lineup), support: lineup.support };
  }
  const party = from && parties.find((other) => other.gear && (id ? other.id === id : other.place === place));
  return party ? { party, from, at, isStale: false } : null;
}

/** 全部队伍，现在用的排在最前面，其他的最近看过的在前。 @param {Parameters<typeof currentParty>[0]} data @returns {import('../party.js').Party[]} */
export function listParties(data) {
  const now = currentParty(data);
  return now ? [now.party, ...data.parties.filter(({ id }) => id !== now.party.id)] : data.parties;
}
