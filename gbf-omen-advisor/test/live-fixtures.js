/**
 * 多人战的假数据：名单、服务器推来的消息。名字和数字都是编的，字段名照真实的写。
 */
import { reduceBattle } from '../src/core/battle-state.js';
import { hearIn } from '../src/core/live/fights.js';
import { act, openLive } from '../src/core/live/live.js';
import { readPush } from '../src/core/live/push.js';
import { abilityResponse, startResponse } from './fixtures.js';
import { NOON } from './page-fixtures.js';

export const ME = '12345678';
/** 名字 → 账号。 */
export const IDS = { 我: ME, 甲: '20000001', 乙: '20000002', 丙: '20000003', 丁: '20000004' };
const nameOf = (id) => Object.keys(IDS).find((name) => IDS[name] === id) ?? id;
export const namesIn = (ids) => ids.map(nameOf);

export const person = (name, extra = {}) => ({ user_id: IDS[name], nickname: name, level: '300', job_id: 1, pc_attribute: '6', is_dead: false, is_host: false, group_num: null, ...extra });
/** @param {Record<string, number>} points 名字 → 贡献 */
export const ranking = (points) => Object.entries(points).map(([name, point], i) => ({ user_id: IDS[name], point: String(point), rank: i + 1 }));
export const status = (id, extra = {}) => ({ status: String(id), personal_buff_user_id: false, personal_debuff_user_id: false, ...extra });
export const condition = ({ buff = [], debuff = [] } = {}) => ({ buff, debuff, num: buff.length + debuff.length });
export const bossNews = (hp, on) => ({ bossUpdate: { param: { boss1_hp: hp, ...(on && { boss1_condition: condition(on) }) } } });
export const mvp = (points) => ({ mvpUpdate: { mvpList: ranking(points) } });

/** 敌人的 HP 是一千万，1% 就是十万。 */
export const HP_MAX = 10_000_000;
export const percent = (value) => (HP_MAX / 100) * value;

export const raidStart = ({ hp = 80, people = ['我', '甲', '乙'], turn = 1, on, ...extra } = {}) => {
  const response = startResponse({ turn, multi_raid_member_info: people.map((name) => person(name)), ...extra });
  Object.assign(response.boss.param[0], { hp: percent(hp), hpmax: HP_MAX, ...(on && { condition: condition(on) }) });
  return response;
};

/**
 * 一场多人战，时间自己说了算，单位是秒。
 * @param {object} [options] 见 raidStart
 */
export function createRaid(options = {}) {
  const at = (seconds) => NOON + seconds * 1000;
  const response = raidStart(options);
  const { state } = reduceBattle(null, { endpoint: 'start', request: null, response });
  let fight = { state, room: null, live: openLive(null, response, state, 0, at(0)), view: null, seat: null, ear: null };
  let honor = 0;
  return {
    at,
    /** 推来一条消息。 */
    push(seconds, body) {
      fight = hearIn(fight, readPush(body), {}, 1, at(seconds));
      return fight.live;
    },
    /** 自己行动一次，打到剩百分之几，得多少贡献。 */
    act(seconds, { hp, points = 0, on, over = false }) {
      honor += points;
      const scenario = [
        { cmd: 'loop_damage', to: 'boss', list: [[{ pos: 0, value: 1000, hp: percent(hp) }]] },
        ...(on ? [{ cmd: 'condition', to: 'boss', pos: 0, condition: condition(on) }] : []),
        ...(over ? [{ cmd: 'win', is_last_raid: 1 }] : []),
      ];
      const result = abilityResponse(scenario);
      const before = fight.state;
      const after = reduceBattle(before, { endpoint: 'ability_result', request: { ability_id: '101' }, response: result }).state;
      fight = { ...fight, state: after, live: act(fight.live, { before, after, honor, response: result }, {}, at(seconds)) };
      return fight.live;
    },
    /** 刷新页面。 */
    reload(seconds, again) {
      const next = raidStart(again);
      const after = reduceBattle(fight.state, { endpoint: 'start', request: null, response: next }).state;
      fight = { ...fight, state: after, live: openLive(fight.live, next, after, honor, at(seconds)) };
      return fight.live;
    },
    get live() {
      return fight.live;
    },
    get fight() {
      return fight;
    },
  };
}
