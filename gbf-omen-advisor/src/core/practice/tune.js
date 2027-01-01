/**
 * Boss 的数值从哪来：玩家自己填的优先，其次是打过这个 Boss 时读到的，再其次是攻略里的，都没有才用假设的。
 */
/** 可以改的数值。名字和 foes.js 的 assumed 一致。 */
export const TUNABLE = {
  element: { label: '属性' },
  hp: { label: '最大 HP', min: 1 },
  attack: { label: '普攻伤害', min: 0, hint: '普攻一下打在有利属性的队员身上是多少（还没算我方的防御）' },
  defense: { label: '防御值', min: 1, hint: '大多数高难 Boss 是 10～20' },
  ct: { label: 'CT', min: 1, hint: '几格满，满了出特殊技' },
  resist: { label: '弱体耐性', min: 0, hint: '百分比，0 是弱体一定能成功' },
};

/** @typedef {'typed'|'seen'|'guide'|'assumed'} Source 玩家填的、打的时候读到的、攻略写的、假设的 */
export const SOURCES = { typed: '自己填的', seen: '打的时候读到的', guide: '攻略里的', assumed: '假设的' };

/** 打过的时候能读到的。HP 每次都准，攻略里的是约数；属性和 CT 只用来补上没写的。 */
function seenValues({ assumed }, seen) {
  if (!seen) return {};
  const isMissing = (key) => assumed.includes(TUNABLE[key].label);
  return {
    ...(seen.hp > 0 && { hp: seen.hp }),
    ...(seen.element && isMissing('element') && { element: seen.element }),
    ...(seen.ct > 0 && isMissing('ct') && { ct: seen.ct }),
  };
}

/** 某个 HP 以下攻击、防御、CT 会变的，跟着改过的数值按比例变。 */
function scalePhases(phases, before, after) {
  const scaled = (key, value) => (value === undefined || !before[key] ? value : Math.max(1, Math.round((value * after[key]) / before[key])));
  return phases.map(({ attack, defense, ct, ...phase }) => ({
    ...phase,
    ...(attack !== undefined && { attack: scaled('attack', attack) }),
    ...(defense !== undefined && { defense: scaled('defense', defense) }),
    ...(ct !== undefined && { ct: scaled('ct', ct) }),
  }));
}

/**
 * @param {import('./foes.js').Foe} foe
 * @param {Partial<Record<keyof typeof TUNABLE, string|number>>} [edits] 玩家填的
 * @param {import('../pages/encounters.js').SeenBoss|null} [seen]
 * @returns {{foe: import('./foes.js').Foe, sources: Record<keyof typeof TUNABLE, Source>}}
 */
export function tuneFoe(foe, edits = {}, seen = null) {
  const found = seenValues(foe, seen);
  const values = { ...found, ...edits };
  const sources = Object.fromEntries(
    Object.entries(TUNABLE).map(([key, { label }]) => [key, edits[key] !== undefined ? 'typed' : found[key] !== undefined ? 'seen' : foe.assumed.includes(label) ? 'assumed' : 'guide']),
  );
  const next = { ...foe, ...values };
  return {
    foe: { ...next, phases: scalePhases(foe.phases, foe, next), assumed: foe.assumed.filter((label) => Object.entries(TUNABLE).some(([key, item]) => item.label === label && sources[key] === 'assumed')) },
    sources,
  };
}
