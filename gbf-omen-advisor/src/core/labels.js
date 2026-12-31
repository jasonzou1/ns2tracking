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
  // 按显示精度取整后再选单位，免得 99999999 写成「10000 万」。
  if (Math.round(value / 1e3) >= 1e5) return `${short(value / 1e8)} 亿`;
  if (value >= 1e4) return `${short(value / 1e4)} 万`;
  return String(Math.round(value));
}

/** 条件的数值：伤害量带单位，次数直接写数字。 */
export function formatValue(condition, value) {
  return KINDS[condition.kind].amount ? formatAmount(value) : short(value);
}

/** @param {import('./omen-parser.js').Condition} condition */
export function describeCondition(condition) {
  const source = SOURCE_LABELS[condition.source] ?? '';
  switch (condition.kind) {
    case 'hits':
      return `${source}命中${condition.threshold ? `（单次 ≥ ${formatAmount(condition.threshold)}）` : ''}`;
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

/** 手动指定含义时的选项文字，写明数的是次数还是总量。 */
export function describeChoice(condition) {
  return `${describeCondition(condition)}（${KINDS[condition.kind].amount ? '总量' : '次数'}）`;
}

/** 会影响攻击阶段的效果。 */
export function describeBoost({ charge, instantCa, ta, extraAttack }) {
  const labels = [];
  if (charge.party > 0) labels.push(`全队奥义槽 +${charge.party}%`);
  if (charge.self > 0) labels.push(`自身奥义槽 +${charge.self}%`);
  if (instantCa) labels.push('立即可放奥义');
  if (ta) labels.push('必定三连击');
  if (extraAttack) labels.push('追加普攻');
  return labels;
}

/** 从说明文字里认出的全部效果，让玩家能核对解析得对不对。 */
export function describeEffect(effect) {
  const labels = [];
  if (effect.hits > 0) labels.push(`${effect.hits} 次${effect.plain ? '无属性' : ''}伤害`);
  if (effect.debuffs > 0) labels.push(`弱体 ${effect.debuffs}`);
  if (effect.dispels > 0) labels.push(effect.dispels >= ALL_BUFFS ? '驱散全部' : `驱散 ${effect.dispels}`);
  labels.push(...describeBoost(effect));
  if (effect.heal) labels.push('回复');
  labels.push(...effect.defenses.map((defense) => DEFENSES[defense]));
  if (effect.cancelsOmen) labels.push('直接解除预兆');
  return labels;
}
