/**
 * 面板上用到的名称和数字写法。
 */
import { KINDS } from './omen-parser.js';
import { ALL_BUFFS, DEFENSES } from './skill-parser.js';
import { statusLabel } from './statuses.js';

const SOURCE_LABELS = { skill: '技能', ca: '奥义', attack: '普攻', plain: '无属性' };
const SKILL_TYPE_LABELS = { damage: '伤害', heal: '回复', buff: '强化', debuff: '弱体' };

/** 四舍五入到至多一位小数。 */
const short = (value) => String(Math.round(value * 10) / 10);

function formatAmount(value) {
  // 按显示精度取整后再选单位，免得 99999999 写成「10000 万」。不到 10 亿的多写一位，1.04 亿和 1 亿差了 400 万。
  if (Math.round(value / 1e3) >= 1e5) return `${value < 1e9 ? Math.round(value / 1e6) / 100 : short(value / 1e8)} 亿`;
  if (value >= 1e4) return `${short(value / 1e4)} 万`;
  return String(Math.round(value));
}

/** 伤害数字只留几位有效数字，再细就是假精度了。 */
export const formatDamage = (value, digits = 3) => formatAmount(Number(value.toPrecision(digits)));

/** 条件的数值：伤害量带单位，次数直接写数字。 */
export function formatValue(condition, value) {
  return KINDS[condition.kind].amount ? formatAmount(value) : short(value);
}

const describeThreshold = ({ threshold }) => (threshold ? `（单次 ≥ ${formatAmount(threshold)}）` : '');

/** @param {import('./omen-parser.js').Condition} condition */
export function describeCondition(condition) {
  const source = SOURCE_LABELS[condition.source] ?? '';
  switch (condition.kind) {
    case 'hits':
      return `${source}命中${describeThreshold(condition)}`;
    case 'damage':
      return `${source}伤害`;
    case 'status':
      return `附加${condition.statuses.map(statusLabel).join(' / ')}`;
    case 'skillUse':
      return `使用${SKILL_TYPE_LABELS[condition.skillType] ?? ''}技能`;
    default:
      return KINDS[condition.kind].label;
  }
}

/** 一句话说清要求，例如「命中 30 次」「奥义伤害 2000 万」。 */
export function describeNeed(condition) {
  const { kind, need } = condition;
  const label = describeCondition(condition);
  switch (kind) {
    case 'hits':
      return `${SOURCE_LABELS[condition.source] ?? ''}命中 ${need} 次${describeThreshold(condition)}`;
    case 'fatalChain':
      return need > 1 ? `FC ${need} 次` : 'FC';
    case 'status':
      return label;
    case 'elements':
      return `${need} 种属性的伤害`;
    case 'wait':
      return `等 ${need} 回合`;
    default:
      return `${label} ${formatValue(condition, need)}${KINDS[kind].amount ? '' : ' 次'}`;
  }
}

const HURT_TARGETS = {
  all: () => '全体',
  random: ({ count }) => `随机 ${count} 次`,
  single: ({ count }) => (count > 1 ? `${count} 人，每人` : '1 人'),
};

/** 不解除会受到的伤害，例如「全体 20 倍」「随机 12 次，共 36 倍」。倍数以敌人的一次普攻为 1。 */
export function describeHurt(part) {
  const { target, times, amount, maxHp, currentHp, ko, exceptLeader, pierce } = part;
  if (ko) return exceptLeader ? '除主角外全部倒下' : '全灭';
  if (times === 0) return '不造成伤害';
  const who = HURT_TARGETS[target](part);
  const isRandom = target === 'random';
  if (times !== undefined) return `${who}${isRandom ? '，共' : ''} ${short(times)} 倍${pierce ? '（无视防御）' : ''}`;
  if (amount !== undefined) return `${who}${isRandom ? '，每次' : ''}固定 ${formatCount(amount)}`;
  return maxHp !== undefined ? `${who}最大 HP 的 ${maxHp}%` : `${who}当前 HP 的 ${currentHp}%`;
}

/** 完整写出的数字，例如 12,345。 */
export const formatCount = (value) => Math.round(value).toLocaleString('en-US');

/** 数量大的时候改用万、亿，例如「3.21 亿」；一百万以下照样写完整。 */
export const formatLarge = (value) => (value < 1e6 ? formatCount(value) : formatDamage(value));

export function describeRange({ from, to }) {
  if (from === 100 && to === 0) return '';
  return to === 0 ? `HP ${from}% 以下 ` : `HP ${from}～${to}% `;
}

/** 预兆的出现时机，例如「HP 75～52% CT 满」。 */
export function describeTrigger(trigger) {
  switch (trigger.type) {
    case 'hp':
      return `HP ${trigger.percents.join(' / ')}%`;
    case 'ct':
      return `${describeRange(trigger)}CT 满`;
    case 'every':
      return `${describeRange(trigger)}每 ${trigger.turns} 回合`;
    case 'turn':
      return `第 ${trigger.turn} 回合`;
    case 'after':
      return `「${trigger.prior.zh}」的下一回合`;
    default:
      return trigger.text;
  }
}

/** 手动指定含义时的选项文字，写明数的是次数还是总量。 */
export function describeChoice(condition) {
  return `${describeCondition(condition)}（${KINDS[condition.kind].amount ? '总量' : '次数'}）`;
}

/**
 * 一个人这回合怎么出手，例如「奥义 ×2＋普攻」「三连击」。
 * @param {import('./damage/simulate.js').Move} move
 */
export function describeMove({ cas, attacks, isTriple }) {
  const times = (label, count) => (count > 0 ? [`${label}${count > 1 ? ` ×${count}` : ''}`] : []);
  return [...times('奥义', cas), ...times(isTriple ? '三连击' : '普攻', attacks)].join('＋') || '不出手';
}

/** 会影响攻击阶段的效果。 */
export function describeBoost({ charge, chainGauge, instantCa, caRepeat, ta, extraAttack, multiAttack }) {
  const labels = [];
  if (charge.party > 0) labels.push(`全队奥义槽 +${charge.party}%`);
  if (charge.self > 0) labels.push(`自身奥义槽 +${charge.self}%`);
  if (chainGauge > 0) labels.push(`FC 槽 +${chainGauge}%`);
  if (instantCa) labels.push('立即可放奥义');
  if (caRepeat) labels.push('奥义再发动一次');
  if (ta) labels.push('必定三连击');
  if (extraAttack) labels.push('追加普攻');
  if (multiAttack) labels.push(`再攻击（一回合出手 ${multiAttack.count} 次）`);
  return labels;
}

/** 从说明文字里认出的全部效果，让玩家能核对解析得对不对。 */
export function describeEffect(effect) {
  const labels = [];
  if (effect.hits > 0) labels.push(`${effect.hits} 次${effect.plain ? '无属性' : ''}伤害`);
  if (effect.debuffs > 0) labels.push(`弱体 ${effect.debuffs}`);
  if (effect.dispels > 0) labels.push(effect.dispels >= ALL_BUFFS ? '驱散全部' : `驱散 ${effect.dispels}`);
  labels.push(...describeBoost(effect));
  if (effect.readiesSkills) labels.push('其他技能立即可用');
  if (effect.heal) labels.push('回复');
  labels.push(...effect.defenses.map((defense) => DEFENSES[defense]));
  if (effect.cancelsOmen) labels.push('直接解除预兆');
  if (effect.perTurn > 1) labels.push(`一回合能用 ${effect.perTurn} 次`);
  if (effect.again > 0) labels.push(`还能接着再用 ${effect.again} 次`);
  return labels;
}
