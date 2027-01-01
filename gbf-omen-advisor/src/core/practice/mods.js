/**
 * 状态、被动、计数能改变的数值：叫什么、是不是百分比、怎么写成文字。
 */
import { BONUSES } from '../damage/bonuses.js';

/** 会改变数值的项目。除了这些，还可以用 bonuses.js 里的各项加成。 */
export const EXTRA_MODS = {
  attack: '攻击',
  defense: '防御',
  taken: '受到的伤害',
  cut: '减伤',
  elementTaken: '受到的属性伤害',
  hp: '最大 HP',
  healing: '回复量',
  chargeGain: '奥义槽上升量',
  resist: '弱体耐性',
  success: '弱体成功率',
  hostility: '敌对心',
  miss: '普攻打空的机会',
  specialMiss: '特殊技打空的机会',
  evade: '回避率',
  healingCap: '回复上限',
  special: '特殊技伤害',
  critSupplement: '暴击时的与伤加算',
  critAmplify: '暴击时的与伤',
  strongAmplify: '打有利属性时的与伤',
  thirdEcho: '三连击第三下的追击',
  caEcho: '奥义追击',
  attackCut: '普攻减伤',
  skillCut: '技能减伤',
  caCut: '奥义减伤',
  takenSupplement: '每下受到的伤害',
  skillTakenSupplement: '每下受到的技能伤害',
  gaugeMax: 'FC 槽上限',
  fatalDamage: 'FC 伤害',
  fatalTurns: 'FC 让敌人多受伤害',
};
/** 不是百分比的，后面写什么。 */
const UNITS = { hostility: '', critSupplement: '', takenSupplement: '', skillTakenSupplement: '', fatalTurns: ' 回合' };

/** 一项数值叫什么、后面写什么单位。 @param {string} key 见 EXTRA_MODS 和 ../damage/bonuses.js */
export const modKind = (key) => (EXTRA_MODS[key] ? { label: EXTRA_MODS[key], unit: UNITS[key] ?? '%' } : { label: BONUSES[key].label, unit: BONUSES[key].isFlat ? '' : '%' });

/** 数值的增减，例如「攻击 +30%」。 @param {Record<string, number>} mods */
export const describeMods = (mods) =>
  Object.entries(mods).flatMap(([key, value]) => {
    const { label, unit } = modKind(key);
    return value === 0 ? [] : `${label} ${value < 0 ? '-' : '+'}${Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 1 })}${unit}`;
  });
