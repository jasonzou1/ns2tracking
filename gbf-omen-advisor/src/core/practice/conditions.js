/**
 * 效果和被动的条件：有哪些、怎么写、怎么用一句话说明。满不满足在 battle/values.js 里判断。
 */
import { ELEMENTS } from '../elements.js';
import { describeNeed } from '../labels.js';
import { KINDS } from '../omen-parser.js';
import { flag, list, number, object, oneOf, optional, text } from './schema.js';
import { STATUS_BOOK } from './status-book.js';

/**
 * 写了几条就要同时满足几条。
 * @typedef {object} When
 * @property {number} [hpBelow]        使用者的 HP 百分比
 * @property {number} [hpAbove]
 * @property {number} [targetHpBelow]  只对 HP 够低的对象生效
 * @property {string} [status]         使用者身上有这个状态；element 写明是哪种属性的
 * @property {string} [element]
 * @property {{name?: string, min?: number, max?: number}} [level] 有 name 时是敌人的计数在这个范围里，没有时是 status 要有几级
 * @property {string} [foeStatus]      敌人身上有这个状态，foeLevel 是要有几级
 * @property {{min?: number, max?: number}} [foeLevel]
 * @property {number} [foeDebuffs]     敌人身上至少有几个弱体
 * @property {'break'|'od'} [foeMode]
 * @property {number} [buffs]          使用者身上至少有几个强化
 * @property {number} [chargeAbove]    奥义槽至少有多少
 * @property {number} [chains]         这回合放过至少几次奥义
 * @property {number} [cast]           第几次用这个技能起
 * @property {{status: string, element?: string, count: number}} [spend] 身上够这么多级才发生，并且消耗掉
 * @property {import('../omen-parser.js').Condition} [unless]     这回合我方没做到这件事，只有敌人的机制能用
 * @property {number} [every]          每几回合一次
 * @property {number} [from]           从第几回合起
 * @property {number} [chance]
 * @property {'last'|'dispel'} [success] 前面的效果成功了：last 是上一个会失败的效果，dispel 是真的消除了强化
 * @property {boolean} [unhurt]        使用者这回合没受过伤，敌人的机制不能用
 * @property {boolean} [idle]          使用者这回合没攻击过，敌人的机制不能用
 * @property {string} [text]           没法判断的条件，永远不满足，照原文显示
 */
export const percentRule = number({ min: 0, max: 100 });
const whole = number({ min: 1, integer: true });
const elementRule = oneOf(Object.keys(ELEMENTS));

/** 解除条件、累计多少这一类，和 omen-parser.js 认出来的结构一样。 */
export const conditionRule = object({
  kind: oneOf(Object.keys(KINDS).filter((kind) => !['wait', 'unknown'].includes(kind))),
  need: optional(number({ min: 1 }), 1),
  source: optional(oneOf(['any', 'attack', 'skill', 'ca', 'plain'])),
  /** 单次伤害至少要达到多少才算。 */
  threshold: optional(number({ min: 0 })),
  statuses: optional(list(text)),
  skillType: optional(oneOf(['damage', 'heal', 'buff', 'debuff'])),
});
/** 敌人的计数在什么范围。 */
export const levelRule = object({ name: text, min: optional(number()), max: optional(number()) });
const rangeRule = object({ name: optional(text), min: optional(number()), max: optional(number()) });

const WHEN_FIELDS = {
  hpBelow: optional(percentRule),
  hpAbove: optional(percentRule),
  targetHpBelow: optional(percentRule),
  status: optional(text),
  element: optional(elementRule),
  level: optional(rangeRule),
  foeStatus: optional(text),
  foeLevel: optional(rangeRule),
  foeDebuffs: optional(whole),
  foeMode: optional(oneOf(['break', 'od'])),
  buffs: optional(whole),
  chargeAbove: optional(number({ min: 0 })),
  chains: optional(whole),
  cast: optional(whole),
  spend: optional(object({ status: text, element: optional(elementRule), count: whole })),
  every: optional(whole),
  from: optional(whole),
  chance: optional(percentRule),
  success: optional(oneOf(['last', 'dispel'])),
  text: optional(text),
};
export const whenRule = object({ ...WHEN_FIELDS, unhurt: optional(flag), idle: optional(flag) });
export const foeWhenRule = object({ ...WHEN_FIELDS, unless: optional(conditionRule) });

/* ---------- 说明 ---------- */

const rangeText = ({ min, max }) => (min !== undefined && max !== undefined ? (min === max ? `${min}` : `${min}～${max}`) : min !== undefined ? `${min} 以上` : `${max} 以下`);

export const describeLevel = ({ name, ...range }) => `「${name}」${range.min === range.max ? '是 ' : ''}${rangeText(range)}`;

/** 写明了属性的状态，名字里也写出来，例如「暗属性减伤」。 */
export const statusName = ({ label }, element) => (element ? label.replace('属性', `${ELEMENTS[element].label}属性`) : label);

/** 状态的名字，不认识的写编号。 @param {Record<string, import('./status-book.js').StatusKind>} statuses */
export const nameIn = (statuses, id, element) => `「${statuses[id] ? statusName(statuses[id], element) : id}」`;

/** 有没有某个状态，或者有几级。 */
function describeOwned(name, level, who = '') {
  if (!level || level.name) return `${who}有${name}时`;
  if (level.max === 0) return `${who}没有${name}时`;
  return `${who}${who && '的'}${name}${level.min === level.max ? '是 ' : ''}${rangeText(level)} 级时`.replace(/ (以上|以下) 级时$/, ' 级$1时');
}

/** @param {When} when @returns {string[]} */
export function describeWhen(when = {}, statuses = STATUS_BOOK) {
  const { hpBelow, hpAbove, targetHpBelow, status, element, foeStatus, foeLevel, foeDebuffs, foeMode, buffs, chargeAbove, chains, cast, spend, level, unless, every, from, chance, success, unhurt, idle, text: words } = when;
  return [
    hpBelow !== undefined && `HP ${hpBelow}% 以下`,
    hpAbove !== undefined && `HP ${hpAbove}% 以上`,
    targetHpBelow !== undefined && `对方 HP ${targetHpBelow}% 以下时`,
    status && describeOwned(nameIn(statuses, status, element), level),
    foeStatus && describeOwned(nameIn(statuses, foeStatus), foeLevel, '敌人'),
    foeDebuffs && `敌人有 ${foeDebuffs} 个以上弱体时`,
    foeMode && `敌人${{ break: ' BREAK ', od: ' OD ' }[foeMode]}时`,
    buffs && `自己有 ${buffs} 个以上强化时`,
    chargeAbove !== undefined && `奥义槽 ${chargeAbove}% 以上时`,
    chains && `连放 ${chains} 次以上奥义时`,
    cast && `第 ${cast} 次使用起`,
    spend && `消耗 ${spend.count} 级${nameIn(statuses, spend.status, spend.element)}`,
    level?.name && describeLevel(level),
    unless && `这回合没做到「${describeNeed(unless)}」时`,
    unhurt && '这回合没受伤时',
    idle && '这回合没攻击时',
    from && `第 ${from} 回合起`,
    every && `每 ${every} 回合`,
    chance !== undefined && `${chance}% 几率`,
    success && { last: '成功时', dispel: '成功消除强化时' }[success],
    words && `没法判断的条件（${words}）`,
  ].filter(Boolean);
}

/** 满足这些条件才能用：「要有「X」、「Y」3 级以上才能用」。 @param {When[]} needs */
export const describeNeeds = (needs, statuses = STATUS_BOOK) =>
  `要${needs
    .flatMap((when) => describeWhen(when, statuses))
    .map((words) => words.replace(/时$/, ''))
    .join('、')
    .replace(/^(?=\w)/, ' ')}才能用`;
