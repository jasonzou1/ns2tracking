/**
 * 技能、奥义、被动里写的效果换成文字：会发生什么、补充说明、哪些没有模拟。战斗画面和选队员时都用。
 */
import { elementLabel } from '../elements.js';
import { describeNeeds, describeWhen, nameIn } from './conditions.js';
import { describeMods } from './mods.js';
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

/** 什么时候才能用、用过的回合里能不能再用，和一般的技能不一样时写出来。 @returns {string[]} */
export const usageNotes = ({ needs = [], reuse = [] }, statuses) => [
  ...(needs.length > 0 ? [describeNeeds(needs, statuses)] : []),
  ...reuse.map(({ when, times }) => `${describeWhen(when, statuses).map((words) => `${words}，`).join('')}用过的回合可以再用 ${times} 次`),
];

/** 奥义槽的上限、放一次要多少、靠什么放，和一般人不一样时写出来。 */
export function chargeNote({ chargeMax, caCost, caBy, caForced, caNeeds = [] }, statuses) {
  const how = caBy
    ? `不用奥义槽，靠消耗${caBy.count > 1 ? ` ${caBy.count} 级` : ''}${nameIn(statuses, caBy.status, caBy.element)}发动`
    : caCost > 100
      ? `奥义槽攒到 ${caCost}% 才能放`
      : chargeMax >= 2 * caCost && `奥义槽最多 ${chargeMax}%，攒到 ${2 * caCost}% 时一次出手连放两次`;
  return [how, ...usageNotes({ needs: caNeeds }, statuses), caForced && '设成不放奥义时也会放'].filter(Boolean).join('；');
}

/** 常驻的作用有多强，没写的用 FLAGS 里的说法。 */
const STRENGTHS = {
  flurry: ({ value }) => `普攻每一下拆成 ${value} 段`,
  takenCap: ({ value, element }) => `单次受到的${element ? `${elementLabel(element)}属性` : ''}伤害最多 ${value.toLocaleString('en-US')}`,
  counters: ({ value, hits = 1 }) => `挨打或回避时反击 ${hits > 1 ? `${hits} 次 ` : ''}${value}%`,
};

const PLACES = { back: '在后备时', both: '在后备时也有效' };
const limitText = ({ total, perTurn }) => (total ? `（整场最多 ${total} 次）` : perTurn ? `（每回合最多 ${perTurn} 次）` : '');

/** 被动技能：什么时候发动什么、常驻的加成，和没有模拟的部分。同一个被动的写在一起。 */
export function viewPassives({ passives, traits, unread = [] }, statuses) {
  const groups = new Map();
  const groupOf = (name) => {
    if (!groups.has(name)) groups.set(name, { name, lines: [], remarks: [], unknown: [] });
    return groups.get(name);
  };
  for (const { name, where, on, when, limit, effects } of passives) {
    const { lines, remarks, unknown } = viewEffects(effects, statuses);
    const group = groupOf(name);
    if (lines.length > 0) group.lines.push(`${[PLACES[where], UNIT_EVENTS[on], ...describeWhen(when, statuses)].filter(Boolean).join('，')}${limitText(limit)}：${lines.join('；')}`);
    group.remarks.push(...remarks);
    group.unknown.push(...unknown);
  }
  for (const { name, where, when, target, among, mods = {}, flags = [], ...strength } of traits) {
    const changes = [...describeMods(mods), ...flags.map((flag) => (strength.value === undefined ? FLAGS[flag] : (STRENGTHS[flag]?.(strength) ?? FLAGS[flag])))];
    const whom = [target !== 'self' && TARGETS[target], among && amongLabel(among)].filter(Boolean).join('、');
    if (changes.length > 0) groupOf(name).lines.push([PLACES[where], ...describeWhen(when, statuses), `${whom && `${whom}：`}${changes.join('、')}`].filter(Boolean).join('，'));
  }
  for (const { name, lines } of unread) groupOf(name).unknown.push(...lines);
  return [...groups.values()];
}
