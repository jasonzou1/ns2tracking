/**
 * 武器技能的效果量，用来算「再加一把会怎样」。数值整理自公开的效果量表，来源见 README。
 * 只收录单一效果的技能；刹那、无双这类复合技能，把对应的几项加起来看就行。
 */

/** 技能等级 10、15、20 时的数值；没有实测数据的等级是 null。 */
const at = (sl10, sl15, sl20 = null) => ({ 10: sl10, 15: sl15, 20: sl20 });
const always = (value) => at(value, value, value);

export const SKILL_LEVELS = [10, 15, 20];

/** 浑身在 HP 低于 25% 时没有效果。 */
const MIN_STAMINA_HP = 25;

/** 浑身：HP 越高越强。`base` 是公式里随技能大小变化的常数。 */
function stamina(base, level, hpPercent) {
  if (hpPercent < MIN_STAMINA_HP) return 0;
  const divisor = base - Math.min(level, 15) - Math.max(0, level - 15) * 0.4;
  return (hpPercent / divisor) ** 2.9 + 2.1;
}

/** 背水：HP 越低越强，满血时是 0。`size` 是技能大小对应的系数。 */
function enmity(size, hpPercent) {
  const lost = 1 - hpPercent / 100;
  return size * (1 + 2 * lost) * lost;
}

/**
 * @typedef {object} WeaponSkill
 * @property {string} id
 * @property {string} label
 * @property {'normal'|'magna'|null} aura 受哪种加护增强：神石（通常）、方阵，或者都不受
 * @property {{key: string, values?: object, stamina?: number, enmity?: object}[]} effects key 见 bonuses.js
 */

/** @type {WeaponSkill[]} */
export const WEAPON_SKILLS = [
  { id: 'normal-might-big', label: '通常攻刃（大）', aura: 'normal', effects: [{ key: 'normal', values: at(15, 18, 20) }] },
  { id: 'normal-might-2', label: '通常攻刃 II', aura: 'normal', effects: [{ key: 'normal', values: at(16, 20, 22) }] },
  { id: 'normal-might-3', label: '通常攻刃 III', aura: 'normal', effects: [{ key: 'normal', values: at(17, 22) }] },
  { id: 'magna-might-medium', label: '方阵攻刃（中）', aura: 'magna', effects: [{ key: 'magna', values: at(12, 14.5, 16) }] },
  { id: 'magna-might-big', label: '方阵攻刃 II（大）', aura: 'magna', effects: [{ key: 'magna', values: at(15, 18, 20) }] },
  { id: 'ex-might-big', label: 'EX 攻刃（大）', aura: null, effects: [{ key: 'ex', values: at(15, 18, 20) }] },
  { id: 'ex-might-massive', label: 'EX 攻刃（极大，支配者系）', aura: null, effects: [{ key: 'ex', values: at(25, 33, 37) }] },

  { id: 'normal-stamina-big', label: '通常浑身（大）', aura: 'normal', effects: [{ key: 'normalStamina', stamina: 56.4 }] },
  { id: 'magna-stamina-big', label: '方阵浑身（大）', aura: 'magna', effects: [{ key: 'magnaStamina', stamina: 56.4 }] },
  { id: 'normal-enmity-big', label: '通常背水（大）', aura: 'normal', effects: [{ key: 'normalEnmity', enmity: at(10, 12.5, 13.5) }] },
  { id: 'magna-enmity-big', label: '方阵背水 III（大）', aura: 'magna', effects: [{ key: 'magnaEnmity', enmity: at(10, 12.5, 13.5) }] },

  { id: 'normal-crit-big', label: '通常技巧（大）', aura: 'normal', effects: [{ key: 'crit', values: at(8, 10, 11) }] },
  { id: 'magna-crit-big', label: '方阵技巧 II（大）', aura: 'magna', effects: [{ key: 'crit', values: at(8, 10, 11) }] },
  { id: 'normal-trium-medium', label: '通常三手（中）', aura: 'normal', effects: [{ key: 'da', values: at(3.5, 5, 6) }, { key: 'ta', values: at(3.5, 5, 6) }] },
  { id: 'magna-trium-big', label: '方阵三手（大）', aura: 'magna', effects: [{ key: 'da', values: at(5, 7) }, { key: 'ta', values: at(5, 7) }] },

  { id: 'cap', label: '伤害上限（邪、真髓系）', aura: null, effects: [{ key: 'cap', values: at(5.5, 7) }] },
  { id: 'attack-cap', label: '普攻上限 10%（α 系）', aura: null, effects: [{ key: 'attackCap', values: always(10) }] },
  { id: 'supplement', label: '与伤加算 5 万（约定系）', aura: null, effects: [{ key: 'supplement', values: always(50_000) }] },
  { id: 'normal-echo-big', label: '袭刃（大）', aura: 'normal', effects: [{ key: 'echo', values: at(null, 4.5) }] },
  {
    id: 'normal-verity-big',
    label: '通常必杀（大）',
    aura: 'normal',
    effects: [{ key: 'caDamage', values: at(10, 12.5, 14.5) }, { key: 'caCap', values: at(4.8, 6.8, 7.8) }],
  },
];

/**
 * 一个技能实际提供多少加成。
 * @param {WeaponSkill} skill
 * @param {{level: number, hpPercent: number, aura: {normal: number, magna: number}}} situation
 *   aura 是加护合计，300 表示 +300%
 * @returns {import('../core/damage/bonuses.js').Totals|null} 这个技能等级没有数据时是 null
 */
export function amountsOf({ aura: kind, effects }, { level, hpPercent, aura }) {
  const boost = kind ? 1 + aura[kind] / 100 : 1;
  const amounts = {};
  for (const { key, values, stamina: base, enmity: size } of effects) {
    const value = base ? stamina(base, level, hpPercent) : size ? enmity(size[level], hpPercent) : values[level];
    if (value === null) return null;
    amounts[key] = value * boost;
  }
  return amounts;
}
