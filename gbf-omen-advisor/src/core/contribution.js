/**
 * 「贡献」：一次行动（或一整个回合）对解除预兆的各种条件分别推进了多少。
 * 实际打出来的结果和预估值用同一种结构，这样都能用 measure() 对照条件计算。
 */

/**
 * @typedef {object} Hit
 * @property {number} value  单次伤害
 * @property {'skill'|'attack'|'ca'|'chain'|'summon'|'other'} source
 * @property {boolean} [plain] 无属性伤害
 * @property {number} [element] 伤害的属性编号，0 是无属性
 * @property {number} [n]    次数，预估时可以是小数；省略为 1
 * @property {number} [swing] 普攻才有，编号相同的是同一击
 * @property {boolean} [extra] 用技能时由被动、反应顺带打出的，不是技能本身
 *
 * @typedef {object} Contribution
 * @property {Hit[]} hits
 * @property {number} debuffs
 * @property {Record<string, number>} statuses
 * @property {number} dispels
 * @property {number} caCount
 * @property {number} chainBurst
 * @property {number} fatalChain
 * @property {number} ta
 * @property {number} attackAction 攻击行动：普攻一轮或奥义一次都算
 * @property {number} summon
 * @property {number} heal
 * @property {{total: number, damage: number, heal: number, buff: number, debuff: number}} skillUse
 */

const COUNTERS = ['debuffs', 'dispels', 'caCount', 'chainBurst', 'fatalChain', 'ta', 'attackAction', 'summon', 'heal'];

/** 技能图标颜色编号对应的技能类型。 */
const SKILL_TYPE_BY_ICON = { 1: 'damage', 2: 'heal', 3: 'buff', 4: 'debuff' };

/** @returns {Contribution} */
export function createContribution(values = {}) {
  return {
    hits: [],
    statuses: {},
    skillUse: { total: 0, damage: 0, heal: 0, buff: 0, debuff: 0 },
    ...Object.fromEntries(COUNTERS.map((key) => [key, 0])),
    ...values,
  };
}

/** 把 added 累加进 target，返回 target。 */
export function addContribution(target, added) {
  target.hits.push(...added.hits);
  // 以前存下的数据没有后来新增的计数项。
  for (const key of COUNTERS) target[key] = (target[key] ?? 0) + (added[key] ?? 0);
  for (const [id, count] of Object.entries(added.statuses)) target.statuses[id] = (target.statuses[id] ?? 0) + count;
  for (const [type, count] of Object.entries(added.skillUse)) target.skillUse[type] += count;
  return target;
}

export function skillUseOf(iconType) {
  const use = { total: 1, damage: 0, heal: 0, buff: 0, debuff: 0 };
  const type = SKILL_TYPE_BY_ICON[iconType];
  if (type) use[type] = 1;
  return use;
}

function matchesSource(hit, source = 'any') {
  if (source === 'any') return true;
  if (source === 'plain') return Boolean(hit.plain);
  return hit.source === source;
}

/**
 * 某个条件被推进了多少。
 * @param {import('./omen-parser.js').Condition} condition
 * @param {Contribution} contribution
 */
export function measure(condition, contribution) {
  switch (condition.kind) {
    case 'hits':
      return contribution.hits
        .filter((hit) => matchesSource(hit, condition.source) && hit.value >= (condition.threshold ?? 0))
        .reduce((sum, hit) => sum + (hit.n ?? 1), 0);
    case 'damage':
      return contribution.hits
        .filter((hit) => matchesSource(hit, condition.source))
        .reduce((sum, hit) => sum + hit.value * (hit.n ?? 1), 0);
    case 'status':
      return condition.statuses.reduce((sum, id) => sum + (contribution.statuses[id] ?? 0), 0);
    case 'skillUse':
      return contribution.skillUse[condition.skillType ?? 'total'];
    case 'debuff':
      return contribution.debuffs;
    case 'dispel':
      return contribution.dispels;
    case 'elements':
      return new Set(contribution.hits.map(({ element }) => element).filter((element) => element !== undefined)).size;
    default:
      return contribution[condition.kind] ?? 0;
  }
}
