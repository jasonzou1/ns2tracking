/**
 * 属性和相克：火 → 风 → 土 → 水 → 火，光和暗互相克制。
 */

/** `id` 是游戏数据里的编号。 */
export const ELEMENTS = {
  fire: { id: 1, label: '火', beats: 'wind' },
  water: { id: 2, label: '水', beats: 'fire' },
  earth: { id: 3, label: '土', beats: 'water' },
  wind: { id: 4, label: '风', beats: 'earth' },
  light: { id: 5, label: '光', beats: 'dark' },
  dark: { id: 6, label: '暗', beats: 'light' },
  none: { id: 0, label: '无', beats: null },
};

/** 游戏数据里的编号是什么属性，认不出来时是空的。 */
export const elementLabel = (id) => Object.values(ELEMENTS).find((element) => element.id === Number(id) && element.id > 0)?.label ?? '';

/** 「火」→ fire，认不出来时是空的。 */
export const elementOf = (label) => Object.keys(ELEMENTS).find((element) => ELEMENTS[element].label === label) ?? '';

/** 角色和武器能有的属性。 */
export const REAL_ELEMENTS = Object.keys(ELEMENTS).filter((element) => element !== 'none');

/**
 * 打过去是有利、普通还是不利，见 formula.js 的 MATCHUPS。
 * @returns {'strong'|'even'|'weak'|'plain'} plain 是至少有一边没有属性
 */
export function matchupOf(attacker, defender) {
  if (attacker === 'none' || defender === 'none') return 'plain';
  if (ELEMENTS[attacker].beats === defender) return 'strong';
  return ELEMENTS[defender].beats === attacker ? 'weak' : 'even';
}

/** 不知道敌人是什么属性时，当作我方打有利属性。 */
export const weakTo = (element) => ELEMENTS[element]?.beats ?? 'none';

/** 打这种属性的敌人，用什么属性有利；敌人没有属性时是 null。 */
export const strongAgainst = (element) => Object.keys(ELEMENTS).find((own) => ELEMENTS[own].beats === element) ?? null;
