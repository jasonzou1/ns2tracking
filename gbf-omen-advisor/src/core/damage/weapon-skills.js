/**
 * 武器技能给多少加成：随技能等级、剩余 HP、回合、盘里有几把什么武器变化，再乘上加护。
 *
 * 一个技能由几项加成（Gain）组成。有哪些技能、各是多少，见 skill-kinds.js。
 */
import { BONUSES } from './bonuses.js';

/** 每行数值依次是这几个技能等级的。 */
export const TABLE_LEVELS = [1, 10, 15, 20, 25];
/** 能选的技能等级：满级没突破的是 10、15，五星武器是 20，最终突破过的是 25。 */
export const SKILL_LEVELS = [10, 15, 20, 25];

/**
 * @typedef {'normal'|'magna'|'odious'} Aura 受哪种加护增强：神石、方阵、禁祸
 *
 * @typedef {object} Gain 一项加成。数值的写法是 value、values、byHp、perHp 里的一种
 * @property {string} key        bonuses.js 里的项目，或者 ../practice/mods.js 的 EXTRA_MODS
 * @property {number} [value]    固定的数值
 * @property {(number|null)[]} [values] 技能等级 1、10、15、20、25 时的数值，null 是没有数据
 * @property {'stamina'|'enmity'|'garrison'} [curve] 随 HP 变：values（浑身是 value）是公式里的系数
 * @property {boolean} [isSteep] 浑身（小）：10 级以后每级强得更多
 * @property {[number, number]} [byHp] HP 0% 和 100% 时各多少，中间按比例
 * @property {number} [perHp]    最大 HP 的百分之几
 * @property {number} [perTurn]  每过一回合加这么多，最多加几次
 * @property {string} [per]      盘里每有一把这样的武器加这么多，见 countIn
 * @property {number} [count]    最多数几把
 * @property {number} [most]     这一项最多多少，在加护之前
 * @property {number} [until]    只有前几回合有
 * @property {number} [boosted]  加护达到 280% 以上时改成这个数
 * @property {boolean} [isFixed] 不受加护增强
 * @property {string} [pool]     名字一样的加在一起，共用一个上限，见 POOLS
 * @property {string} [single]   名字一样的只算最高的一个（写了 pool 的先加起来再比）
 *
 * @typedef {object} WeaponSkill
 * @property {string} type       哪种技能、多大；盘里有几种技能按它数
 * @property {Aura|null} aura
 * @property {Gain[]} gains
 * @property {{same?: number, copies?: number, types?: number, boost?: number}} [needs] 满足了才有用：
 *   同一种类的武器有几把、同一把武器有几把、生效的技能有几种、加护多高
 *
 * @typedef {object} GridWeapon 武器盘里的一把
 * @property {string} id
 * @property {string} [kind]     武器的种类
 * @property {string} element
 * @property {string[]} [series] 它的技能属于哪几系：normal、magna、odious、militis、epic
 *
 * @typedef {object} Moment 什么情况下算
 * @property {number} level      技能等级
 * @property {number} hpPercent
 * @property {number} [turn]
 * @property {number} [hpMax]    这个队员的最大 HP
 * @property {Record<Aura, number>} aura 加护合计，300 表示 +300%
 * @property {GridWeapon[]} [grid]
 * @property {number} [types]    对这个队员生效的技能有几种
 */

/** 加护这么高时，有几种技能会变强。 */
const HIGH_BOOST = 280;
/** 几种技能共用的上限：负的是最多减多少。 */
const POOLS = { voltage: 80, tyranny: -70, bloodshed: 40 };
/** 伤害公式以外的项目，武器技能最多给多少；伤害公式里的见 bonuses.js。normalAura 这些是另外增强加护多少。 */
const LIMITS = { hp: 400, defense: 400, healingCap: 100, evade: 20, critAmplify: 20, caEcho: 20, normalAura: 90, magnaAura: 100 };

/* ---------- 一项加成 ---------- */

/** 这个技能等级的数值：两列之间的按比例，没有数据时用低一级的。 */
function valueAt(values, level) {
  const column = TABLE_LEVELS.findLastIndex((each, i) => each <= level && (values[i] ?? null) !== null);
  if (column < 0) return 0;
  const [from, to] = TABLE_LEVELS.slice(column, column + 2);
  const next = values[column + 1] ?? null;
  return next === null || level === from ? values[column] : values[column] + ((next - values[column]) * (level - from)) / (to - from);
}
/** 这个技能等级有没有数据。 */
export const isKnownAt = ({ gains }, level) => gains.every(({ values }) => !values || (values[TABLE_LEVELS.indexOf(level)] ?? null) !== null);

/** 浑身在 HP 低于 25% 时没有效果。 */
const MIN_STAMINA_HP = 25;
/** 浑身：HP 越高越强。技能等级越高，除的数越小。 */
function stamina(coefficient, { level, hpPercent }, isSteep) {
  if (hpPercent < MIN_STAMINA_HP) return 0;
  const steep = isSteep ? Math.min(5, Math.max(0, level - 10)) : 0;
  const eased = steep + (level > 20 ? 17 + 0.34 * (level - 20) : level > 15 ? 15 + 0.4 * (level - 15) : level);
  return (hpPercent / (coefficient - eased)) ** 2.9 + 2.1;
}
/** 背水：HP 越低越强，满血时是 0。 */
const enmity = (size, lost) => size * (1 + 2 * lost) * lost;
/** 坚守：和背水一样看少了多少 HP，曲线不同。 */
const garrison = (size, lost) => size * (4 * lost - lost ** 3);

/** 盘里有几把：武器的种类，或者 magna、odious（同属性的才算）、militis、epic。 */
function countIn(grid, per, element) {
  const isSeries = ({ series = [] }) => series.includes(per);
  if (per === 'magna' || per === 'odious') return grid.filter((weapon) => isSeries(weapon) && weapon.element === element).length;
  return grid.filter((weapon) => weapon.kind === per || isSeries(weapon)).length;
}

/** 加护之前是多少。 */
function plainAmount(gain, at, element) {
  const { value = 0, values, curve, isSteep, byHp, perHp, perTurn, per, count = Infinity, most = Infinity, until = Infinity, boosted } = gain;
  const { level, hpPercent, turn = 1, hpMax = 0, aura, grid = [] } = at;
  if (turn > until) return 0;
  const lost = 1 - hpPercent / 100;
  if (curve === 'stamina') return stamina(value, at, isSteep);
  const base = values ? valueAt(values, level) : value;
  if (curve === 'enmity') return enmity(base, lost);
  if (curve === 'garrison') return garrison(base, lost);
  if (byHp) return byHp[0] * lost + byHp[1] * (1 - lost);
  if (perHp) return Math.min(most, (hpMax * perHp) / 100);
  if (boosted !== undefined && Math.max(...Object.values(aura)) >= HIGH_BOOST) return boosted;
  return Math.min(most, base * (perTurn ? Math.min(perTurn, turn - 1) : 1) * (per ? Math.min(count, countIn(grid, per, element)) : 1));
}

const mostOf = (values) => Math.max(0, ...values);
/** 同一把（或者同一种）武器最多有几把。 */
const mostAlike = (grid, key) => mostOf(grid.map((weapon) => grid.filter((other) => other[key] && other[key] === weapon[key]).length));

function isMet({ same = 0, copies = 0, types = 0, boost = 0 } = {}, { grid = [], aura, types: active = 0 }) {
  return mostAlike(grid, 'kind') >= same && mostAlike(grid, 'id') >= copies && active >= types && mostOf(Object.values(aura)) >= boost;
}

/**
 * 一个技能的每一项加成实际是多少。
 * @param {WeaponSkill & {element?: string}} skill element 是武器的属性
 * @param {Moment} at
 * @returns {{key: string, amount: number, pool?: string, single?: string}[]}
 */
function amountsIn({ aura: kind, gains, needs, element }, at) {
  if (!isMet(needs, at)) return [];
  const boost = kind ? 1 + at.aura[kind] / 100 : 1;
  return gains.map((gain) => ({ key: gain.key, pool: gain.pool, single: gain.single, amount: plainAmount(gain, at, element) * (gain.isFixed ? 1 : boost) }));
}

/** 只有一个技能时，它给多少加成。 @returns {Record<string, number>} */
export function amountsOf(skill, at) {
  const amounts = {};
  for (const { key, amount } of amountsIn(skill, at)) amounts[key] = (amounts[key] ?? 0) + amount;
  return amounts;
}

/* ---------- 一整盘 ---------- */

const rounded = (value) => Math.round(value * 100) / 100;
/** 有上限的压到上限；负的不管。 */
const within = (value, limit = Infinity) => Math.min(value, limit);

/**
 * 一整盘加起来：先按共用的上限、只算最高的那些规则合并，再压到每一项的上限。
 * @param {(WeaponSkill & {element?: string, level?: number})[]} skills 对这个队员有用的；写了 level 的按它自己的等级算
 * @param {Moment} at
 * @param {Record<string, number>} [base] 技能以外的加成，例如加护直接给的
 * @returns {{bonuses: import('./bonuses.js').Totals, others: Record<string, number>}}
 *   bonuses 是伤害公式里的，others 是最大 HP、防御、弱体耐性这些
 */
export function sumSkills(skills, at, base = {}) {
  const sums = { ...base };
  const add = (key, amount) => (sums[key] = (sums[key] ?? 0) + amount);
  /** 「共用上限的名字|项目」→ 合计。 */
  const pools = new Map();
  /** 「只算最高的名字|项目」→ 每一份。 */
  const singles = new Map();
  const collect = ({ key, amount, single }) => {
    if (single) singles.set(`${single}|${key}`, { key, amount: Math.max(singles.get(`${single}|${key}`)?.amount ?? 0, amount) });
    else add(key, amount);
  };
  for (const { level = at.level, ...skill } of skills) {
    for (const entry of amountsIn(skill, { ...at, level })) {
      if (!entry.pool) {
        collect(entry);
        continue;
      }
      const id = `${entry.pool}|${entry.key}`;
      pools.set(id, { ...entry, amount: (pools.get(id)?.amount ?? 0) + entry.amount });
    }
  }
  for (const { pool, amount, ...entry } of pools.values()) {
    const limit = POOLS[pool] ?? Infinity;
    collect({ ...entry, amount: limit < 0 ? Math.max(limit, amount) : within(amount, limit) });
  }
  for (const { key, amount } of singles.values()) add(key, amount);
  const bonuses = {};
  const others = {};
  for (const [key, value] of Object.entries(sums)) {
    if (BONUSES[key]) bonuses[key] = rounded(within(value, BONUSES[key].limit));
    else others[key] = rounded(within(value, LIMITS[key]));
  }
  // 暴击时的与伤加算，和平常的共用一个上限；第三下的追击和平常的追击只算高的那个。
  if (others.critSupplement) others.critSupplement = Math.min(others.critSupplement, BONUSES.supplement.limit - (bonuses.supplement ?? 0));
  if (others.thirdEcho) others.thirdEcho = Math.max(0, others.thirdEcho - (bonuses.echo ?? 0));
  return { bonuses, others };
}
