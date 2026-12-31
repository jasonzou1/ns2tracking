/**
 * 诊断记录：留着最近一段原始战斗数据，条件认错时可以导出来核对。
 * 只存在本机。账号、昵称、其他玩家的信息在存之前就去掉。
 */
const PRIVATE_KEYS = /user|nick|viewer|member|platform|guild|friend|mvp|chat|token|cookie|session|twitter|raid_id/i;
/** 这些回放指令里会出现其他玩家的名字。 */
const PRIVATE_COMMANDS = new Set(['battlelog', 'chat_stamp', 'line_message']);
const MAX_CHARS = 3_000_000;
/** 主角的名字就是玩家的昵称。 */
const isLeader = ({ leader }) => Number(leader) === 1;
/** 编队页的数据很大，又可以随时重新打开，只留最近一次。 */
const DECK_LINE = /^\{"at":\d+,"endpoint":"deck"/;

/** 只记战斗和编队页的。道具、抽卡、活动这些页面和条件认得对不对没有关系，一概不记。 */
const LOGGED = new Set([
  'start',
  'normal_attack_result',
  'ability_result',
  'summon_result',
  'fatal_chain_result',
  'group_gauge_action_result',
  'temporary_item_result',
  'event_temporary_item_result',
  'arcarum_temporary_item_result',
  'user_recovery',
  'guard_setting',
  'special_skill_setting',
  'result',
  'deck',
]);
export const isLogged = (endpoint) => LOGGED.has(endpoint);

export function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value === null || typeof value !== 'object') return value;
  if (PRIVATE_COMMANDS.has(value.cmd)) return { cmd: value.cmd };
  const isPrivate = (key) => PRIVATE_KEYS.test(key) || (key === 'name' && isLeader(value));
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (isPrivate(key) ? [] : [[key, sanitize(item)]])));
}

/**
 * 地址里有副本编号，结算页里全是掉落，都不记。
 * @param {string[]} log 每项是一条 JSON，超出总长度就丢掉最早的
 */
export function appendLog(log, { endpoint, request, response }, at) {
  const kept = endpoint === 'deck' ? log.filter((line) => !DECK_LINE.test(line)) : log;
  const event = endpoint === 'result' ? {} : sanitize({ request, response });
  const next = [...kept, JSON.stringify({ at, endpoint, ...event })];
  let size = next.reduce((sum, line) => sum + line.length, 0);
  while (size > MAX_CHARS && next.length > 1) size -= next.shift().length;
  return next;
}
