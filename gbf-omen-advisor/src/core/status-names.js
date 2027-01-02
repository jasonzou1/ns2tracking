/**
 * 状态字典：接口里身上的增减益只有编号，叫什么、有什么用要从别处学：
 * - 获得时跳出来的提示有名字，例如 `10281` 是「無敵」；
 * - 技能详情有说明，例如 `10281` 是「次に受ける被ダメージを無効化」。
 * 只记游戏自己给的文字，没见过的就是不认识。只有挡攻击的几种例外，第一次遇到就得认出来。
 */
import { toEntries, toList } from './scenario.js';
import { normalizeText } from './text.js';

const ELEMENTS = '火水土風光闇';
/** 见过这么多种就够用了，再多丢掉最早的。 */
const MAX_STATUSES = 1500;

/** @typedef {Record<string, {name?: string, detail?: string}>} StatusNames 以状态编号为键，编号里的下划线后面是层数、属性等 */

/** 敌人一上来就带着的时候，没有提示可学。编号是从实战记录里看来的。 @type {StatusNames} */
const BUILT_IN = {
  1028: { name: '無敵' },
  10281: { name: '無敵' },
  '1019_0_1000': { name: '無敵' },
  1019: { name: '完全回避' },
  '1405_21': { name: '完全回避' },
  6117: { name: '回避率UP' },
};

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

/** `7968_3` 是 3 层。数字再大的就不是层数了：`1032` 是暗闇，`1032_43` 是还剩 3 回合的命中率DOWN；`1019` 是完全回避，`1019_1_70` 是火属性减伤。 */
const WITH_LEVEL = /^([^_]+)_1?\d$/;
const isOneLonger = (id, family) => id.length === family.length + 1 && id.startsWith(family) && /\d$/.test(id);
/** 「無敵(2回)」「犬焔Lv3」去掉次数、层数。 */
const plainName = (name) => name.replace(/\([^)]*\)|Lv\.?\d+|\s/gi, '');

/**
 * 没单独见过的编号，看同一族里见过的叫什么，都叫一个名字才敢用。
 * @param {StatusNames} names
 * @param {string} id
 * @param {string} [family] 去掉回合数的编号，只有敌人身上的才知道，见 battle-state.js 的 Mark
 */
function lookUp(names, id, family) {
  if (names[id] || BUILT_IN[id]) return { ...BUILT_IN[id], ...names[id] };
  const [, base] = family ? [] : (WITH_LEVEL.exec(id) ?? []);
  if (!family && !base) return {};
  const isKin = family ? (other) => isOneLonger(other, family) : (other) => other === base || WITH_LEVEL.exec(other)?.[1] === base;
  const kin = Object.keys(names).filter(isKin).sort((a, b) => a.length - b.length).map((other) => names[other]);
  const named = kin.filter(({ name }) => name);
  return new Set(named.map(({ name }) => plainName(name))).size > 1 ? {} : (named[0] ?? kin[0] ?? {});
}

/** 层数写在编号的下划线后面；没有下划线的五位编号是最后一位（`69616` 是 6 层）；再不然就看同样的有几个。 @param {{id: string, count: number}} status */
export function levelOf({ id, count }) {
  const [base, level] = id.split('_');
  if (level !== undefined) return Number(level);
  return base.length >= 5 ? Math.max(count, Number(base.at(-1))) : count;
}
/** 有层数的状态去掉层数。 */
export const familyOf = (id) => (id.includes('_') ? id.split('_')[0] : id.length >= 5 ? id.slice(0, -1) : id);

/** 哪个属性、减多少都写在编号里：`1019_1_70` 是火属性ダメージカット(70%)。 */
const ELEMENT_CUT = /^1019_([1-6])_(\d{1,2}|100)$/;
function cutName(id) {
  const [, element, percent] = ELEMENT_CUT.exec(id) ?? [];
  return element ? `${ELEMENTS[element - 1]}属性ダメージカット(${percent}%)` : '';
}

/**
 * 一个人（或敌人）身上的状态，按编号合并，`count` 是同样的有几个。
 * 同一个编号可能有几种叫法，所以这场战斗里给他上状态时的提示优先。
 * @param {{statuses: string[], labels?: Record<string, string>, marks?: Record<string, {family?: string}>}} unit
 * @param {StatusNames} names
 * @returns {{id: string, name: string, detail: string, count: number}[]} 不认识的 name 是空的
 */
export function statusesOf({ statuses, labels = {}, marks = {} }, names = {}) {
  const counts = new Map();
  for (const id of statuses) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].map(([id, count]) => {
    const family = marks[id]?.family;
    const { name = '', detail = '' } = lookUp(names, id, family);
    // 过了一回合，编号最后一位会变，这场战斗里的提示写的是原来的编号。
    const label = labels[id] ?? (family && Object.entries(labels).find(([other]) => isOneLonger(other, family))?.[1]);
    return { id, name: label || name || cutName(id), detail, count };
  });
}
