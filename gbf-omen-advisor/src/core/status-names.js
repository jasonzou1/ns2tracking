/**
 * 状态字典：接口里身上的增减益只有编号，叫什么、有什么用要从别处学：
 * - 获得时跳出来的提示有名字，例如 `10281` 是「無敵」；
 * - 技能详情有说明，例如 `10281` 是「次に受ける被ダメージを無効化」。
 * 只记游戏自己给的文字，没见过的就是不认识。
 */
import { toEntries, toList } from './scenario.js';
import { normalizeText } from './text.js';

/** 见过这么多种就够用了，再多丢掉最早的。 */
const MAX_STATUSES = 1500;

/** @typedef {Record<string, {name?: string, detail?: string}>} StatusNames 以状态编号为键，编号里的下划线后面是层数、属性等 */

/** 「奥義ゲージ+14%」是某个状态这回合起的作用，不是它的名字。 */
const IS_GAIN = /(?:ゲージ|槽|奥义值|\bbar|\bgauge)\s*[+-]\d+%$/i;

export const isStatusName = (name) => !IS_GAIN.test(name);

/** 提示里的状态。没命中的没有编号。 */
export const namedStatuses = (messages) =>
  toList(messages).flatMap((message) => {
    const name = normalizeText(message?.text);
    return message?.status && name && isStatusName(name) ? { id: String(message.status), name } : [];
  });

function fromMessages(scenario) {
  const sides = toList(scenario).flatMap((entry) => (entry?.cmd === 'message' ? [entry.data?.player, entry.data?.boss] : []));
  return sides.flatMap(toEntries).flatMap(([, messages]) => namedStatuses(messages));
}

/** 同一个编号有好几条说明时（「攻撃行動を2回」「3回」），连在一起。 */
function fromSkills(abilities) {
  const details = toList(abilities)
    .flatMap((character) => toList(character?.list))
    .flatMap((variants) => toList(toList(variants)[0]?.ability_detail).flatMap(toList));
  const found = new Map();
  for (const { status, detail } of details) {
    const text = normalizeText(detail);
    if (!status || !text) continue;
    const known = found.get(String(status)) ?? [];
    found.set(String(status), known.includes(text) ? known : [...known, text]);
  }
  return [...found].map(([id, texts]) => ({ id, detail: texts.join('\n') }));
}

/** 记下这次返回的数据里提到的状态（原地修改）。 @param {StatusNames} names */
export function rememberStatusNames(names, response) {
  const abilities = [...toList(response?.ability), ...toList(response?.status?.ability)];
  for (const { id, ...found } of [...fromSkills(abilities), ...fromMessages(response?.scenario)]) {
    const entry = { ...names[id], ...found };
    // 重新放到最后，这样最前面的就是最久没见过的。
    delete names[id];
    names[id] = entry;
  }
  const ids = Object.keys(names);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_STATUSES))) delete names[id];
}

/** `6107_2` 这样带层数的，没单独见过就用 `6107` 的。 */
const lookUp = (names, id) => names[id] ?? names[id.split('_', 1)[0]] ?? {};

/**
 * 一个人（或敌人）身上的状态，按编号合并，`count` 是同样的有几个。
 * 同一个编号可能有几种叫法，所以这场战斗里给他上状态时的提示优先。
 * @param {{statuses: string[], labels?: Record<string, string>}} unit
 * @param {StatusNames} names
 * @returns {{id: string, name: string, detail: string, count: number}[]} 不认识的 name 是空的
 */
export function statusesOf({ statuses, labels = {} }, names = {}) {
  const counts = new Map();
  for (const id of statuses) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => {
    const { name = '', detail = '' } = lookUp(names, id);
    return { id, name: labels[id] ?? name, detail, count };
  });
}
