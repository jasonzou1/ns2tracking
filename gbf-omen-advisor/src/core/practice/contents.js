/**
 * 技能、奥义、被动里写的效果换成文字：会发生什么、补充说明、哪些没有模拟。战斗画面和选队员时都用。
 */
import { describeWhen } from './conditions.js';
import { describeMods } from './describe.js';
import { amongLabel, describeEffects, TARGETS, UNIT_EVENTS } from './effects.js';
import { FLAGS } from './status-book.js';

/**
 * @typedef {object} Content
 * @property {string[]} lines
 * @property {string[]} remarks
 * @property {string[]} unknown 没有模拟的部分
 */

/** 去掉只是说明的，剩下真正会发生的。 */
const working = (effects) =>
  effects.flatMap((effect) => {
    if (effect.type === 'note' || effect.type === 'remark') return [];
    if (!effect.effects) return [effect];
    const inner = working(effect.effects);
    return inner.length > 0 ? [{ ...effect, effects: inner }] : [];
  });

/** 某一类说明的文字，带上它在哪种条件下才有用。 @param {'note'|'remark'} type */
const textsOf = (effects, type, statuses, occasion = []) =>
  effects.flatMap((effect) => {
    const when = [...occasion, ...describeWhen(effect.when, statuses)];
    if (effect.effects) return textsOf(effect.effects, type, statuses, when);
    return effect.type === type ? [when.length > 0 ? `${when.join('，')}：${effect.text}` : effect.text] : [];
  });

/** @returns {Content} */
export const viewEffects = (effects, statuses) => ({ lines: describeEffects(working(effects), statuses), remarks: textsOf(effects, 'remark', statuses), unknown: textsOf(effects, 'note', statuses) });

export function viewCa({ name, text = '', multiplier, cap, effects, ...power }, statuses) {
  const main = multiplier > 0 ? [{ type: 'damage', target: 'foe', multiplier, cap, ...power }] : [];
  return { name, ...viewEffects([...main, ...effects], statuses), original: text };
}

const limitText = ({ total, perTurn }) => (total ? `（整场最多 ${total} 次）` : perTurn ? `（每回合最多 ${perTurn} 次）` : '');

/** 被动技能：什么时候发动什么、常驻的加成，和没有模拟的部分。同一个被动的写在一起。 */
export function viewPassives({ passives, traits, unread = [] }, statuses) {
  const groups = new Map();
  const groupOf = (name) => {
    if (!groups.has(name)) groups.set(name, { name, lines: [], remarks: [], unknown: [] });
    return groups.get(name);
  };
  for (const { name, on, when, limit, effects } of passives) {
    const { lines, remarks, unknown } = viewEffects(effects, statuses);
    const group = groupOf(name);
    if (lines.length > 0) group.lines.push(`${[UNIT_EVENTS[on], ...describeWhen(when, statuses)].join('，')}${limitText(limit)}：${lines.join('；')}`);
    group.remarks.push(...remarks);
    group.unknown.push(...unknown);
  }
  for (const { name, when, target, among, mods = {}, flags = [] } of traits) {
    const changes = [...describeMods(mods), ...flags.map((flag) => FLAGS[flag])];
    const whom = [target !== 'self' && TARGETS[target], among && amongLabel(among)].filter(Boolean).join('、');
    if (changes.length > 0) groupOf(name).lines.push([...describeWhen(when, statuses), `${whom && `${whom}：`}${changes.join('、')}`].join('，'));
  }
  for (const { name, lines } of unread) groupOf(name).unknown.push(...lines);
  return [...groups.values()];
}
