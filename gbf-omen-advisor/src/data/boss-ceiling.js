/**
 * 单次伤害封顶（特殊上限）：游戏给每场战斗定的，有 660 万（low）和 1310 万（high）两种，键是策略库里的 id。
 * 资料只列了几类：方阵 I～III、六龙是 660 万；九柱神、列万斯和更难的是 1310 万。没列到的 Boss 就不写。来源见 docs/sources.md。
 */

const LOW = ['colossus-ira', 'leviathan-mare', 'yggdrasil-arbos', 'tiamat-aura', 'luminiera-credo', 'celeste-ater', 'wilnas', 'wamdus', 'galleon', 'ewiyar', 'lu-woh', 'fediel'];
const HIGH = [
  'atum', 'tefnut', 'bennu', 'ra', 'horus', 'osiris',
  'mugen', 'diaspora', 'siegfried', 'seofon', 'cosmos', 'agastia',
  'hexachromatic', 'super-ultimate-bahamut', 'dark-rapture-zero', 'versusia',
];

/** @type {Record<string, 'low'|'high'>} */
export const BOSS_CEILING = Object.fromEntries([...LOW.map((id) => [id, 'low']), ...HIGH.map((id) => [id, 'high'])]);

/** 查不到的时候先按 1310 万算：现在常打的高难大多是这种。 */
export const DEFAULT_CEILING = 'high';
