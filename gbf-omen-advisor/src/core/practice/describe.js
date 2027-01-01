/**
 * 用文字说明 Boss 的机制：预兆什么时候来、怎么解、不解会怎样，以及计数和规则。
 */
import { BONUSES } from '../damage/bonuses.js';
import { describeHurt, describeNeed, describeRange, describeTrigger, formatCount } from '../labels.js';
import { describeLevel, describeWhen } from './conditions.js';
import { ALL, describeEffects } from './effects.js';
import { FOE_EVENTS } from './pack.js';
import { EXTRA_MODS, MOD_UNITS, STATUS_BOOK } from './status-book.js';

const labelOf = (statuses, id) => statuses[id]?.label ?? id;
const amountText = (value) => Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 1 });

/** 一项数值叫什么、后面写什么单位。 @param {string} key 见 EXTRA_MODS 和 bonuses.js */
export const modKind = (key) => (EXTRA_MODS[key] ? { label: EXTRA_MODS[key], unit: MOD_UNITS[key] ?? '%' } : { label: BONUSES[key].label, unit: BONUSES[key].isFlat ? '' : '%' });

/** 数值的增减，例如「攻击 +30%」。 @param {Record<string, number>} mods */
export const describeMods = (mods) =>
  Object.entries(mods).flatMap(([key, value]) => {
    const { label, unit } = modKind(key);
    return value === 0 ? [] : `${label} ${value < 0 ? '-' : '+'}${amountText(value)}${unit}`;
  });

/* ---------- 出现时机 ---------- */

/** 策略库里没有的那些时机；其余的用 labels.js 的写法。 */
const TRIGGER_TEXTS = {
  opening: () => '一开战就发动',
  after: ({ priors, missed }, moves) => `${missed ? '没解掉' : ''}「${[...new Set(priors.map((index) => moves[index].name))].join('」「')}」的下一回合`,
  dealt: ({ anyOf, once }) => `我方累计${anyOf.map(describeNeed).join('，或者')}之后${once ? '（只有一次）' : ''}`,
  hurt: ({ amount }) => `全队一回合受到 ${formatCount(amount)} 伤害之后`,
  level: ({ name, at }) => `「${name}」${at < 0 ? '降' : ''}到 ${at} 时`,
  missed: ({ count }) => `${count} 次 CT 预兆没解掉之后`,
  early: ({ chance }) => `按攻击之前就解掉 CT 预兆时，${chance}% 几率`,
  past: ({ turn, ...range }) => `${describeRange(range)}第 ${turn} 回合之后`,
  special: ({ text }) => `${text}（不会自动出现，要手动触发）`,
};

/** 每一级有名字的计数，直接写名字，例如「形态」是「火风」。 */
function describeLevelIn(level, marks) {
  const name = level.min === level.max && marks.find((mark) => mark.name === level.name)?.labels?.[level.min];
  return name ? `「${level.name}」是「${name}」时` : `${describeLevel(level)} 时`;
}

function describeNeeds({ level, status, without, skip } = {}, marks, statuses) {
  return [
    level && describeLevelIn(level, marks),
    status && `敌人有「${labelOf(statuses, status)}」时`,
    without && `敌人没有「${labelOf(statuses, without)}」时`,
    skip && `前 ${skip} 次不出`,
  ].filter(Boolean);
}

/** 预兆的一个出现时机。 @param {import('./foes.js').Foe} foe */
export function describeMoment(trigger, { moves, marks }, statuses = STATUS_BOOK) {
  const text = TRIGGER_TEXTS[trigger.type]?.(trigger, moves) ?? describeTrigger(trigger);
  const needs = describeNeeds(trigger.needs, marks, statuses);
  return needs.length > 0 ? `${text}（${needs.join('、')}）` : text;
}

/** 解除条件，每次出现用其中一组。解不掉就是空的。 @returns {string[]} */
export const describeCancel = ({ variants }) => variants.map((conditions) => conditions.map(describeNeed).join('、'));

/* ---------- 不解会怎样 ---------- */

const STRIKE_TEXTS = {
  ignoresCut: '减伤无效',
  ignoresDefense: '防御 UP 无效',
  sureHit: '不能回避',
  noRevive: '免死和自动复活无效',
  everyone: '连后备一起打',
  alsoAttacks: '之后还会普攻',
};
const AIMS = { lowestHp: '瞄准 HP 最低的队员', highestHp: '瞄准 HP 最高的队员' };

function describeHurtPart(part) {
  const { perLevel, perDebuff, needs = [] } = part;
  return [
    needs.length > 0 && `${needs.map(describeLevel).join('、')} 时，`,
    describeHurt(part),
    perLevel && ` ×「${perLevel}」的级数`,
    perDebuff && ' × 身上的弱体数',
  ]
    .filter(Boolean)
    .join('');
}

/** 不解掉会怎样，一条一句。 @param {import('./foes.js').Move} move */
export function describeOutcome({ hurt, strike, effects, lasting }, statuses = STATUS_BOOK) {
  const notes = [...Object.keys(STRIKE_TEXTS).flatMap((key) => (strike[key] ? STRIKE_TEXTS[key] : [])), AIMS[strike.aim]].filter(Boolean);
  const parts = hurt.map(describeHurtPart);
  if (notes.length > 0) parts.push(notes.join('、'));
  return [...parts, ...describeAll(effects, statuses), ...describeLasting(lasting, statuses)];
}

const describeAll = (effects, statuses) => describeEffects(effects.filter(({ type }) => type !== 'note'), statuses);

const SKILL_TYPE_LABELS = { damage: '伤害', heal: '回复', buff: '强化', debuff: '弱体' };

function describeLasting(lasting, statuses) {
  if (!lasting) return [];
  const { turns, attacks, statuses: during, each, punish } = lasting;
  return [
    `持续 ${turns} 回合，期间${attacks ? '照常' : '不'}普攻`,
    during.length > 0 && `期间敌人有：${describeAll(during, statuses).map((text) => text.replace(/^[^：]*：/, '')).join('、')}`,
    each.length > 0 && `期间每回合结束时，${describeAll(each, statuses).join('；')}`,
    punish && `期间对它用${punish.skills.map((type) => SKILL_TYPE_LABELS[type]).join('、')}技能会被反击：${describeAll(punish.effects, statuses).join('；')}`,
  ].filter(Boolean);
}

/* ---------- 计数和规则 ---------- */

/** 一个计数是什么意思，例如「每级：攻击 +10%」。 @param {object} mark 见 pack.js */
export function describeMark({ on, start, max, labels, perLevel, mods, reach }, statuses = STATUS_BOOK) {
  const nameOf = (level) => labels?.[level] ?? `${level} 级`;
  const each = describeMods(perLevel);
  return [
    on === 'party' ? '作用在我方全队' : null,
    labels ? Object.values(labels).join(' → ') : null,
    max < ALL && !labels ? `最多 ${max} 级${start ? `，开始时 ${start} 级` : ''}` : null,
    each.length > 0 ? `每级：${each.join('、')}` : null,
    ...Object.entries(mods).flatMap(([level, changes]) => {
      const texts = describeMods(changes);
      return texts.length > 0 ? `${nameOf(level)}：${texts.join('、')}` : [];
    }),
    ...reach.flatMap(({ at, effects }) => (effects.length > 0 ? `到${nameOf(at)}时，${describeAll(effects, statuses).join('；')}` : [])),
  ].filter(Boolean);
}

/** 这条规则什么时候发生。 */
function describeOccasion({ on, percents = [], each, moves: about }, moves) {
  const names = about && [...new Set(about.map((index) => moves[index].name))].map((name) => `「${name}」`).join('、');
  if (on === 'hp') return `HP 降到 ${percents.join(' / ')}% 时`;
  if (on === 'each') return `我方每累计${describeNeed(each)}`;
  if (names && on === 'special') return `放了${names}之后`;
  if (names && on === 'missed') return `没解掉${names}时`;
  if (names && on === 'cancelled') return `解掉${names}时`;
  return `${FOE_EVENTS[on]}时`;
}

/** @param {object} rule 见 pack.js @returns {string} */
export function describeRule(rule, { moves }, statuses = STATUS_BOOK) {
  const { when, limit = {}, effects } = rule;
  const conditions = [describeOccasion(rule, moves), ...describeWhen(when, statuses)];
  const most = limit.total ? `（整场最多 ${limit.total} 次）` : limit.perTurn ? `（每回合最多 ${limit.perTurn} 次）` : '';
  return `${conditions.join('，')}${most}：${describeAll(effects, statuses).join('；')}`;
}
