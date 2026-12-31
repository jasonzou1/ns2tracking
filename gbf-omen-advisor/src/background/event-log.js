/**
 * 诊断记录：留着最近一段原始战斗数据，条件认错时可以导出来核对。
 * 只存在本机。账号、昵称、其他玩家的信息在存之前就去掉。
 */
const PRIVATE_KEYS = /user|nick|viewer|member|platform|guild|friend|mvp|chat|token|cookie|session|twitter|raid_id/i;
/** 这些回放指令里会出现其他玩家的名字。 */
const PRIVATE_COMMANDS = new Set(['battlelog', 'chat_stamp', 'line_message']);
const MAX_CHARS = 3_000_000;

export function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value === null || typeof value !== 'object') return value;
  if (PRIVATE_COMMANDS.has(value.cmd)) return { cmd: value.cmd };
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => (PRIVATE_KEYS.test(key) ? [] : [[key, sanitize(item)]])),
  );
}

/** @param {string[]} log 每项是一条 JSON，超出总长度就丢掉最早的 */
export function appendLog(log, event, at) {
  const next = [...log, JSON.stringify({ at, ...sanitize(event) })];
  let size = next.reduce((sum, line) => sum + line.length, 0);
  while (size > MAX_CHARS && next.length > 1) size -= next.shift().length;
  return next;
}
