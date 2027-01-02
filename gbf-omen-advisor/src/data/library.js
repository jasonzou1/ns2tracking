/**
 * 策略库：把各系列的数据归成统一的样子。
 * 数值和机制整理自公开攻略，译名和取舍是自己写的，来源见 README。
 */
import { nameKey } from '../core/text.js';
import apex from './bosses/apex.js';
import calamity from './bosses/calamity.js';
import classic from './bosses/classic.js';
import ennead from './bosses/ennead.js';
import magna from './bosses/magna.js';
import revans from './bosses/revans.js';
import sandbox from './bosses/sandbox.js';
import sixDragons from './bosses/six-dragons.js';
import trials from './bosses/trials.js';

/**
 * @typedef {object} GuideOmen
 * @property {string[]} names
 * @property {string[]} keys       统一写法后的名字，用来比对
 * @property {string} zh
 * @property {object[]} when       出现时机，见 notation.js；`after` 的 prior 是它前面的那条预兆
 * @property {import('../core/omen-parser.js').Condition[][]} variants
 *   解除条件：每次出现时用其中一组，组内要全部满足；空数组表示不能解除
 * @property {object[]} hurt       不解除会受到的伤害
 * @property {string} effect
 * @property {{from: 'now'|'fired', name: string, turns: number|null}|null} cover 敌人什么时候打不进去，见 notation.js
 * @property {'must'|'should'|'optional'|'skip'} [level]
 * @property {string} why
 * @property {boolean} once        解除过就不会再来
 * @property {number|null} pace    可以跨回合累计时，建议分几回合解完
 *
 * @typedef {object} GuideBoss
 * @property {string} id
 * @property {string[]} names
 * @property {string[]} keys
 * @property {string} zh
 * @property {number[]} hp         已知难度的总 HP
 * @property {boolean} legacy      旧战斗系统，没有预兆和防御
 * @property {string[]} tips
 * @property {GuideOmen[]} omens
 */

function variantsOf(cancel) {
  if (cancel === null) return [];
  return Array.isArray(cancel) ? [cancel] : cancel.variants;
}

/** @param {GuideOmen[]} earlier 同一个敌人排在前面的条目 */
function toGuideOmen({ cancel, when, why = '', once = false, pace = null, cover = null, ...omen }, earlier) {
  const link = (trigger) => {
    if (trigger.type !== 'after') return trigger;
    const { name, ...rest } = trigger;
    return { ...rest, prior: earlier.findLast(({ names }) => names.includes(name)) };
  };
  return {
    ...omen,
    keys: omen.names.map(nameKey),
    when: [when].flat().map(link),
    variants: variantsOf(cancel),
    cover,
    why,
    once,
    pace,
  };
}

/** 把 bosses 目录里的写法整理成统一的样子。 */
export function toGuideBoss({ names, omens, legacy = false, ...boss }) {
  const linked = [];
  for (const omen of omens) linked.push(toGuideOmen(omen, linked));
  return { ...boss, names, keys: names.map(nameKey), legacy, omens: linked };
}

/** @type {GuideBoss[]} */
export const LIBRARY = [apex, revans, sixDragons, ennead, classic, calamity, trials, sandbox, magna].flat().map(toGuideBoss);
