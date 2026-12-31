/**
 * 预兆进度：把条件文本和已经打出来的结果合在一起，算出每条还差多少。
 */
import { measure } from './contribution.js';
import { parseRequirement } from './omen-parser.js';

/**
 * @typedef {object} Alternative 一条要求的一种达成方式
 * @property {import('./omen-parser.js').Condition} condition
 * @property {number} total
 * @property {number} remaining
 *
 * @typedef {object} Goal 预兆的一条要求
 * @property {string} raw
 * @property {string} key
 * @property {Alternative[]} alternatives 满足其中任意一种即可
 * @property {boolean} met
 * @property {boolean} known 至少有一种达成方式是认得出的
 * @property {number|null} turnLimit 可以分几个回合完成
 */

/**
 * 有的文本会随进度变化（`12/40`、`あと28回`），有的一直写着总数。
 * 文本自己在变就以文本为准，否则用自己统计的结果去减。
 */
function remainingOf(condition, first, dealt) {
  const { need, done } = condition;
  if (condition.cleared) return 0;
  if (done !== undefined) {
    // `12/40` 里的 12 多半是已完成；一出现就是 `40/40`、或者越来越小，说明写的是剩余。
    const isLeft = condition.countdown || first.done >= first.need || done < first.done;
    return isLeft ? done : Math.max(0, need - done);
  }
  if (condition.countdown || need < first.need) return need;
  return Math.max(0, need - measure(condition, dealt));
}

function evaluateGoal(requirement, firstRequirements, omen) {
  const first = firstRequirements.find(({ key }) => key === requirement.key) ?? requirement;
  const alternatives = requirement.anyOf.map((condition, index) => {
    const firstCondition = first.anyOf[index] ?? condition;
    const dealt = condition.perTurn ? omen.thisTurn : omen.sinceShown;
    const remaining = remainingOf(condition, firstCondition, dealt);
    return { condition, remaining, total: Math.max(firstCondition.need, condition.need) };
  });
  return {
    raw: requirement.raw,
    key: requirement.key,
    alternatives,
    known: alternatives.some(({ condition }) => condition.kind !== 'unknown'),
    met: alternatives.some(({ remaining }) => remaining <= 0),
    turnLimit: requirement.turnLimit,
  };
}

/** 同一个预兆的固定标识，用来记住玩家的设置。 */
export function omenKey(omen) {
  return `${omen.type}|${omen.name}`;
}

/** 还没出现、但已经知道条件的预兆，整理成 evaluateOmen 的样子交给求解器估算。 */
export function expectOmen(conditions) {
  const goals = conditions.map((condition) => ({
    known: true,
    met: false,
    turnLimit: null,
    alternatives: [{ condition, total: condition.need, remaining: condition.need }],
  }));
  return { mode: 'all', goals, met: false };
}

/**
 * @param {object} omen battle-state 里的预兆
 * @param {{rules: object, anyModes: Record<string, boolean>}} settings
 * @returns {{omen: object, key: string, mode: 'all'|'any', goals: Goal[], met: boolean}}
 */
export function evaluateOmen(omen, { rules, anyModes }) {
  const firstRequirements = omen.firstTexts.map((text) => parseRequirement(text, rules));
  const goals = omen.texts.map((text) => evaluateGoal(parseRequirement(text, rules), firstRequirements, omen));
  const key = omenKey(omen);
  const mode = goals.length > 1 && anyModes[key] ? 'any' : 'all';
  const met = goals.length > 0 && (mode === 'any' ? goals.some((goal) => goal.met) : goals.every((goal) => goal.met));
  return { omen, key, mode, goals, met };
}
