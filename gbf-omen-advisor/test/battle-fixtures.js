/**
 * 和后台一样的流水线：读资料、更新战斗状态、写战斗记录、找要提醒的事。
 */
import { reduceBattle } from '../src/core/battle-state.js';
import { emptyPages, readPage } from '../src/core/pages/index.js';
import { addNotices, findNotices } from '../src/core/pages/notices.js';
import { recordBattle } from '../src/core/record/battles.js';
import { rememberStatusNames } from '../src/core/status-names.js';
import { abilityResponse, startResponse } from './fixtures.js';
import { NOON } from './page-fixtures.js';

/** 一次次行动，每一步都返回全部资料。时间每次往后 10 秒，副本倒计时也跟着走。 */
export function createRecorder({ from = {}, at = NOON, timer = 5400 } = {}) {
  let data = { ...emptyPages(), ...from, state: null, statusNames: {} };
  let steps = 0;
  const step = (endpoint, request, response, path = '') => {
    steps += 1;
    const now = at + steps * 10_000;
    const left = timer - steps * 10;
    if (response?.status) response.status.timer ??= left;
    if (endpoint === 'start') response.timer ??= left;
    const event = { endpoint, path, request, response };
    const before = { ...data };
    data = { ...data, ...readPage(data, event, now) };
    rememberStatusNames(data.statusNames, response);
    const { state, outcome } = reduceBattle(data.state, event, data.statusNames);
    const battles = recordBattle(data.battles, event, { before: data.state, after: state, outcome }, data.room?.choices ?? {}, now);
    data = { ...data, state, battles };
    data = { ...data, notices: addNotices(data.notices, findNotices(event, before, data), now) };
    return data;
  };
  return {
    step,
    get data() {
      return data;
    },
    start: (overrides) => step('start', { raid_id: overrides?.raid_id ?? 90001 }, startResponse(overrides)),
    skill: (id, scenario = [nothing], status = {}, request = {}) => step('ability_result', { ability_id: String(id), ...request }, abilityResponse(scenario, status)),
    summon: (id, scenario = [nothing], status = {}) => step('summon_result', { summon_id: String(id) }, abilityResponse(scenario, status)),
    attack: (scenario = [nothing], status = {}) => step('normal_attack_result', {}, abilityResponse(scenario, status)),
  };
}

/* ---------- 游戏里会出现的指令 ---------- */

export const hits = (...values) => values.map((value) => ({ pos: 0, value, hp: 500_000_000 }));
export const swing = (num, values, count = 1, extra = {}) => ({ cmd: 'attack', from: 'player', pos: num, num, total_attack_num: count, damage: { 0: hits(...values) }, ...extra });
export const cast = (num, extra = {}) => ({ cmd: 'ability', pos: num, num, to: 'player', name: '', ...extra });
export const strike = (...values) => ({ cmd: 'loop_damage', to: 'boss', list: [hits(...values)] });
export const flash = (pid) => ({ cmd: 'windoweffect', to: 'player', kind: `ab_all_${pid}_02` });
export const pause = { cmd: 'wait', fps: 12 };
export const enemyTurn = { cmd: 'turn', mode: 'boss' };
/** 没有伤害的行动。返回空的列表表示服务器没接受，不算行动。 */
export const nothing = { cmd: 'bgm', value: 'bgm/01.mp3' };
