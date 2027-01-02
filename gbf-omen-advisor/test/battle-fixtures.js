/**
 * 把后台整个跑起来：像游戏页面一样一条条交数据过去，每一步都能看到存了什么。
 */
import { createBrain, emptySession } from '../src/background/brain.js';
import { emptyPages } from '../src/core/pages/index.js';
import { abilityResponse, startResponse } from './fixtures.js';
import { NOON } from './page-fixtures.js';

/** 页面脚本交过来的样子，见 src/content/bridge.js。 */
export const gameMessage = ({ endpoint, path = '', request = null, response = null }) => ({ type: 'game', payload: JSON.stringify({ endpoint, path, request: JSON.stringify(request), response: JSON.stringify(response) }) });

/** 一次次行动，每一步都返回全部资料。时间每次往后 10 秒，副本倒计时也跟着走。 */
export function createRecorder({ from = {}, at = NOON, timer = 5400 } = {}) {
  const brain = createBrain({ ...emptyPages(), ...from }, emptySession());
  let steps = 0;
  const step = (endpoint, request, response, path = '') => {
    steps += 1;
    const left = timer - steps * 10;
    if (response?.status) response.status.timer ??= left;
    if (endpoint === 'start') response.timer ??= left;
    brain.handle(gameMessage({ endpoint, path, request, response }), { tab: 1, window: 1 }, at + steps * 10_000);
    return { ...brain.data };
  };
  return {
    step,
    get data() {
      return { ...brain.data };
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
