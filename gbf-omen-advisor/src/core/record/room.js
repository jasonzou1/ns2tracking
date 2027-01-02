/**
 * 正在打的这个房间：还剩多少时间、救援码、都有谁。
 */
import { ACTIONS } from '../battle-state.js';
import { elementLabel } from '../elements.js';
import { findAll, find, textOf } from '../pages/html.js';
import { isOn, listOf, pageOf, toNumber } from '../pages/read.js';
import { questName, raidIdOf } from '../pages/quests.js';
import { normalizeText } from '../text.js';

/**
 * @typedef {object} Player
 * @property {string} id
 * @property {string} name
 * @property {number|null} rank
 * @property {string} element 主角的属性
 * @property {string} job     职业图标的编号
 * @property {boolean} isDead
 * @property {boolean} isHost
 * @property {number|null} group 分组的副本里是第几组
 *
 * @typedef {object} Room
 * @property {string} raidId
 * @property {string} name
 * @property {string|null} code 救援码
 * @property {number} count    现在有几个人
 * @property {number} limit    最多几个人
 * @property {number|null} endsAt  什么时候时间到
 * @property {number|null} readyAt 什么时候才能行动，刷新页面后要等几秒
 * @property {{value: number|null, endsAt: number|null}|null} gauge 有的副本有自己的计量和时限
 * @property {Player[]} players
 * @property {Record<string, Record<string, string>>} choices 要先选一种的技能：技能编号 → 选项 → 名字
 * @property {Player[]|null} lobby 还没开打时，准备室里的人
 */

const after = (now, seconds) => (toNumber(seconds) === null ? null : now + toNumber(seconds) * 1000);

/** 进战斗时的名单、之后推过来的「谁进来了」，写法一样。 @returns {Player} */
export const readPlayer = (raw) => ({
  id: String(raw.user_id ?? ''),
  name: normalizeText(raw.nickname),
  rank: toNumber(raw.level),
  element: elementLabel(raw.pc_attribute),
  job: String(raw.job_id ?? ''),
  isDead: isOn(raw.is_dead),
  isHost: isOn(raw.is_host),
  group: toNumber(raw.group_num),
});

function readGauge({ unique_gauge: gauge, unique_gauge_time_limit: limit }, now, known = null) {
  if (!gauge && !limit) return known;
  return { value: toNumber(gauge?.value) ?? known?.value ?? null, endsAt: limit ? after(now, limit.rest_time) : (known?.endsAt ?? null) };
}

/** 每次行动之后：人数、时间、计量。 */
function update(state, { response }, { now }) {
  const status = response?.status;
  if (!state || !status) return state;
  const moved = listOf(response.scenario).findLast(({ cmd }) => cmd === 'unique_gauge');
  const gauge = readGauge({ unique_gauge: moved, unique_gauge_time_limit: status.unique_gauge_time_limit }, now, state.gauge);
  return { ...state, count: toNumber(status.fellow) ?? state.count, endsAt: after(now, status.timer) ?? state.endsAt, readyAt: null, gauge };
}

export const room = {
  /** @type {Room|null} */
  initial: null,
  on: {
    start(state, event, { now }) {
      const { response } = event;
      if (!response?.boss) return state;
      const raidId = raidIdOf(event) ?? '';
      const players = listOf(response.multi_raid_member_info).map(readPlayer);
      const waiting = toNumber(response.turn_waiting);
      return {
        raidId,
        name: questName(response),
        code: normalizeText(response.twitter?.battle_id) || null,
        count: players.length || (toNumber(response.fellow) ?? 1),
        limit: toNumber(response.limit_number) ?? 1,
        endsAt: after(now, response.timer),
        readyAt: waiting > now ? waiting : null,
        gauge: readGauge(response, now),
        players,
        choices: state?.raidId === raidId ? state.choices : {},
        lobby: null,
      };
    },
    ...Object.fromEntries(Object.keys(ACTIONS).map((endpoint) => [endpoint, update])),
    get_select_if(state, { request, response }) {
      const options = listOf(response?.select_ability_info).map(({ index, name, ability_name: other }) => [index, normalizeText(name ?? other) || `第 ${Number(index) || index} 种`]);
      if (!state || options.length === 0 || !request?.ability_id) return state;
      return { ...state, choices: { ...state.choices, [request.ability_id]: Object.fromEntries(options) } };
    },
    lobby(state, { response }, { miss }) {
      const page = pageOf(response);
      const members = page ? findAll(page, '.prt-room-member').flatMap(({ children }) => children).filter(({ attributes }) => attributes?.['data-user-id']) : [];
      if (members.length === 0) {
        miss('房间里的人');
        return state;
      }
      const lobby = members.map((element) => {
        const { 'data-user-id': id, 'data-nick-name': name, 'data-user-rank': rank } = element.attributes;
        const icon = find(element, '.ico-attribute')?.attributes.class ?? '';
        const job = find(element, '.img-job-icon')?.attributes.src ?? '';
        return { id, name: normalizeText(name) || textOf(element), rank: toNumber(rank), element: elementLabel(/ico-attribute-(\d)/.exec(icon)?.[1]), job: /(\w+)\.png/.exec(job)?.[1] ?? '', isDead: false, isHost: false, group: null };
      });
      return { raidId: '', name: '', code: null, count: lobby.length, limit: lobby.length, endsAt: null, readyAt: null, gauge: null, players: [], choices: {}, ...state, lobby };
    },
  },
};
