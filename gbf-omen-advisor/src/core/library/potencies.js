/**
 * 资料库里的说明 → 计算器用的倍率和上限。
 */
import { typicalPotency } from '../damage/infer.js';

/** 没写百分比的「Unworldly」奥义常见的倍率和上限；「Massive」就是一般的奥义。 */
const UNWORLDLY = { multiplier: 1250, cap: 2_900_000 };

/** 没写倍率、上限时按常见的算。 @param {string} [size] 说明里写的大小 @param {'cas'|'skills'} book */
export const usualPotency = (size, book, hits) => (size === 'unworldly' ? UNWORLDLY : typicalPotency(book, hits));

/** 写的是一个范围时取中间。 */
export const middle = ({ multiplier, most = multiplier }) => (multiplier === undefined ? undefined : (multiplier + most) / 2);

/** 一次伤害。固定伤害、按敌人 HP 算的伤害都有上限，敌人 HP 高，基本打满。 */
function partOf({ size, cap, hits = 1, amount, currentHp, maxHp, plain, ...damage }, book) {
  const fixed = amount ?? (currentHp || maxHp || (plain && damage.multiplier === undefined) ? cap : undefined);
  if (fixed !== undefined) return { flat: fixed * hits };
  const usual = usualPotency(size, book, hits);
  return { multiplier: middle(damage) ?? usual.multiplier, cap: cap ?? usual.cap, hits };
}

/** 一定会有的效果。没有条件的 group 是「发动某某」；奥义槽满了才放得出奥义，所以奥义里写着「100% 时」的也一定有。 */
export const isSure = ({ when }, book) => when === undefined || (book === 'cas' && when.chargeAbove <= 100);
const alwaysOn = (effects, book) =>
  effects.flatMap((effect) => {
    if (effect.type !== 'group') return effect;
    return isSure(effect, book) ? alwaysOn(effect.effects, book) : [];
  });

/**
 * @param {object[]} effects 读好的效果；只算没有条件的伤害
 * @param {'cas'|'skills'} book
 * @returns {import('../damage/strikes.js').Potency & {hits: number, more?: object[], flat?: number}|null} 不打伤害是 null。
 *   more 是主要那一下以外的伤害，flat 是固定的伤害
 */
export function potencyIn(effects, book) {
  const damages = alwaysOn(effects, book).filter(({ type, target }) => type === 'damage' && target !== 'self');
  if (damages.length === 0) return null;
  const parts = damages.map((damage) => partOf(damage, book));
  const flat = parts.reduce((sum, part) => sum + (part.flat ?? 0), 0);
  // 奥义本身是威力最大的那一下，追加的多段伤害受的是技能的加成；技能取合计最大的。
  const weigh = ({ multiplier, hits }) => (book === 'cas' ? multiplier : multiplier * hits);
  const [main, ...more] = parts.filter((part) => part.multiplier !== undefined).sort((a, b) => weigh(b) - weigh(a));
  return { ...(main ?? { multiplier: 0, cap: typicalPotency(book, 1).cap, hits: 1 }), ...(more.length > 0 && { more }), ...(flat > 0 && { flat }) };
}

/** 技能的倍率；要从几种里选的，取打得最多的那种。 @param {import('./library.js').SkillReading} skill */
export function skillPotency({ effects, choices = [] }) {
  const totalOf = ({ multiplier, hits, flat = 0 }) => multiplier * hits + flat / 1000;
  const [best = null] = [effects, ...choices.map((choice) => choice.effects)]
    .map((each) => potencyIn(each, 'skills'))
    .filter(Boolean)
    .sort((a, b) => totalOf(b) - totalOf(a));
  return best;
}
