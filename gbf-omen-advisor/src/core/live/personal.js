/**
 * 敌人身上的有些状态只对某一个参战者算数：只对自己有效的弱体、每个人各自的计数。数据里写着是谁的。
 */
import { toList } from '../scenario.js';
import { statusesOf } from '../status-names.js';

/** 账号都是一串数字。没写的是 false 或者空的。 */
const isAccount = (id) => /^[1-9]\d+$/.test(id);

/** @param {string} me 自己的账号 @returns {string} 是谁的；大家都算数的、自己的是空的 */
export function ownerOf({ personal_buff_user_id: buff, personal_debuff_user_id: debuff }, me) {
  const owner = [buff, debuff].map((id) => String(id ?? '')).find(isAccount);
  return owner && owner !== me ? owner : '';
}

/** 去掉只对别人算数的。不知道自己是谁时全留着。 */
export const withoutOthers = (list, me) => toList(list).filter((item) => !me || !item || !ownerOf(item, me));

/**
 * 别人专属的状态：参战者 → 状态。`family` 是编号去掉回合数，过一回合编号会变，它不变。
 * @typedef {{id: string, family: string}} Personal
 * @param {object|null} condition
 * @returns {Record<string, Personal[]>}
 */
export function othersIn(condition, me) {
  const marks = {};
  for (const item of [...toList(condition?.buff), ...toList(condition?.debuff)]) {
    const owner = item?.status && me ? ownerOf(item, me) : '';
    if (!owner) continue;
    const id = String(item.status);
    const isCounted = item.personal_status && Number(item.icon_add_turn_flag) > 0;
    (marks[owner] ??= []).push({ id, family: isCounted ? String(item.personal_status) : id });
  }
  return marks;
}

/** 写上名字，不认识的名字是空的。 @param {Personal[]} list @param {import('../status-names.js').StatusNames} names @returns {{id: string, name: string}[]} */
export function namePersonal(list, names) {
  const marks = Object.fromEntries(list.map(({ id, family }) => [id, family === id ? {} : { family }]));
  return statusesOf({ statuses: Object.keys(marks), marks }, names).map(({ id, name }) => ({ id, name }));
}
