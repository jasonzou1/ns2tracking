/**
 * 武器盘和加护：对一个队员，各项加成一共多少。
 *
 * 召唤石的加护、武器里「加强某一系武器技能」的先加起来，再看每个武器技能各给多少。
 * 一个技能给多少、几个技能怎么叠，见 ../damage/weapon-skills.js。
 */
import { sumSkills } from '../damage/weapon-skills.js';
import { belongs } from './effects.js';

/** 技能等级跟着武器走：资料库里每把武器都写着练满时是几级。 */
export const AUTO_LEVEL = 'auto';
/** 武器上没写的当作几级。 */
export const USUAL_LEVEL = 15;
/** 武器盘给的东西，在被动那里叫这个名字。 */
export const GRID_NAME = '武器盘和加护';

/**
 * @typedef {import('../library/read-weapons.js').Part} Part
 *
 * @typedef {object} AuraLine 加护的一条
 * @property {string} element any 是全部属性
 * @property {number} [normal] 神石系的武器技能加强多少
 * @property {number} [magna]  方阵系
 * @property {number} [odious] 禁祸系
 * @property {Record<string, number>} [mods] 直接加多少
 *
 * @typedef {object} Loadout
 * @property {(object|null)[]} weapons 第一把是主手
 * @property {AuraLine[]} auras        用得上的加护，不分属性
 * @property {number|'auto'} [skillLevel]
 */

/** 对这个属性的队员有用的加护：三系武器技能各加强多少，以及直接加多少。 */
export function aurasFor(element, /** @type {AuraLine[]} */ lines) {
  const aura = { normal: 0, magna: 0, odious: 0 };
  const mods = {};
  for (const line of lines) {
    if (line.element !== 'any' && line.element !== element) continue;
    for (const kind of Object.keys(aura)) aura[kind] += line[kind] ?? 0;
    for (const [key, value] of Object.entries(line.mods ?? {})) mods[key] = (mods[key] ?? 0) + value;
  }
  return { aura, mods };
}

/** 一把武器的技能当作几级。 @param {{skillLevel?: number}} weapon @param {number|'auto'} [skillLevel] 玩家选的 */
export const levelOf = ({ skillLevel: own = USUAL_LEVEL }, skillLevel = AUTO_LEVEL) => (skillLevel === AUTO_LEVEL ? own : skillLevel);

/** 对这个队员有用的武器技能。没写对谁有用的，只对和技能同属性的队员有用。 @returns {(Part & {level: number})[]} */
const partsFor = (unit, weapons, skillLevel) =>
  weapons.flatMap((weapon, slot) =>
    (weapon?.skills ?? [])
      .flatMap(({ parts }) => parts)
      .map((part) => ({ element: weapon.element, level: levelOf(weapon, skillLevel), ...part }))
      .filter(({ among, element, isMainOnly }) => (!isMainOnly || slot === 0) && (among ? among.every((who) => belongs(unit, who)) : element === unit.element)),
  );

/** 盘里有哪些武器：有的技能要数同类的有几把。同一把武器选了不同的技能，也算同一把。 */
const weaponsIn = (weapons) =>
  weapons.filter(Boolean).map(({ id, entry = id, kind, element, series = [], skills }) => ({
    id: entry,
    kind,
    element,
    series: [...new Set([...series, ...skills.flatMap(({ parts }) => parts.flatMap(({ aura }) => aura ?? []))])],
  }));

/** 加强的是加护，要比别的先算。 */
const liftsAura = ({ gains }) => gains.some(({ key }) => key.endsWith('Aura'));

/**
 * @param {object} unit 要有 element、kinds 这些，见 effects.js 的 belongs
 * @param {Loadout} loadout
 * @returns {{aura: Record<'normal'|'magna'|'odious', number>, sumAt: (moment: {hpPercent: number, turn?: number, hpMax?: number}) => ReturnType<typeof sumSkills>}}
 *   aura 是加护合计，sumAt 是某个时候各项加成合计
 */
export function gridFor(unit, { weapons, auras, skillLevel }) {
  const parts = partsFor(unit, weapons, skillLevel);
  const { aura: base, mods } = aurasFor(unit.element, auras);
  const common = { aura: base, grid: weaponsIn(weapons), types: new Set(parts.map(({ type }) => type)).size };
  const lifts = sumSkills(parts.filter(liftsAura), { ...common, hpPercent: 100 }).others;
  const aura = Object.fromEntries(Object.entries(base).map(([kind, value]) => [kind, value + (lifts[`${kind}Aura`] ?? 0)]));
  const skills = parts.filter((part) => !liftsAura(part));
  return { aura, sumAt: (moment) => sumSkills(skills, { ...common, aura, ...moment }, mods) };
}

/* ---------- 到某个时刻才发生的 ---------- */

const loseHp = (maxHp) => [{ type: 'damage', target: 'self', hits: 1, maxHp }];
/** 开场的护盾，开场和每回合扣的 HP。开场扣的连后备一起扣。 */
const MOMENTS = {
  startShield: (value) => ({ on: 'battleStart', effects: [{ type: 'status', status: 'shield', target: 'self', value }] }),
  startLoss: (percent) => ({ on: 'battleStart', where: 'both', effects: loseHp(percent) }),
  turnLoss: (percent) => ({ on: 'turnEnd', effects: loseHp(percent) }),
};

/** 合计里不是数值变化的那几项，换成被动。 @param {Record<string, number>} others */
export const passivesFrom = (others) => Object.entries(MOMENTS).flatMap(([key, make]) => (others[key] > 0 ? { name: GRID_NAME, limit: {}, ...make(others[key]) } : []));

/** 合计里数值变化的那几项。最大 HP 已经算进队员的 HP 了。 */
export const changesIn = (others) => Object.fromEntries(Object.entries(others).filter(([key]) => key !== 'hp' && !MOMENTS[key]));

/** 武器带来的被动：主手技能里像角色被动那样发动的，还有写明开场发动的。都当作主角的。 */
export function heldBy(weapons) {
  const held = weapons.flatMap((weapon, slot) => (weapon?.skills ?? []).flatMap(({ held: own }) => (own && (!own.isMainOnly || slot === 0) ? own : [])));
  return { passives: held.flatMap(({ passives }) => passives), traits: held.flatMap(({ traits }) => traits) };
}
