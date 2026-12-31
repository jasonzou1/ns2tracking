/**
 * 编队：把角色、武器盘、召唤石合成每个队员的攻击、HP 和各项加成，再加上敌人，就是战斗引擎要的 Setup。
 *
 * 每个队员的攻击 = 自己的 + 全部武器的 + 主召唤和副召唤的；HP 也一样，再乘上武器技能的 HP 加成。
 * 好友召唤石只提供加护和召唤，数值不计入。武器技能只对同属性的队员有用。
 */
import { SKILL_LEVELS, WEAPON_SKILLS, amountsOf } from '../../data/weapon-skills.js';
import { adjust } from '../damage/bonuses.js';
import { STATUS_BOOK } from './status-book.js';

/** 前排 4 个，后备 2 个。 */
export const MEMBER_SLOTS = 6;
/** 主手 1 把、其他 9 把、追加 3 把。 */
export const WEAPON_SLOTS = 13;
/** 主召唤、副召唤 4 个、好友召唤。 */
export const SUMMON_SLOTS = 6;
const SUPPORT = SUMMON_SLOTS - 1;

/**
 * @typedef {object} Team 玩家排的编队，存下来的就是这个
 * @property {(string|null)[]} members 前 4 个是前排，第一个是主角
 * @property {(string|null)[]} weapons 第一个是主手
 * @property {(string|null)[]} summons 主召唤、副召唤 4 个、好友召唤
 * @property {'weapons'|'totals'} grid 按武器盘算，还是直接用合计
 * @property {Totals} totals
 * @property {Record<number, {attack?: number, hp?: number}>} typed 按游戏里显示的数值填的攻击和 HP
 *
 * @typedef {object} Totals 不排武器，直接填合计
 * @property {string} element 主角的属性
 * @property {number} attack  每个队员的攻击
 * @property {number} hp
 * @property {import('../damage/bonuses.js').Totals} bonuses
 *
 * @typedef {object} Catalog 能选的东西，都按编号查
 * @property {Record<string, object>} characters
 * @property {Record<string, object>} weapons
 * @property {Record<string, object>} summons
 *
 * @typedef {object} Options
 * @property {number} foeHpPercent 从敌人剩多少 HP 开始练
 * @property {number} startCharge  开场的奥义槽
 * @property {number} othersDamage 其他玩家每回合打掉敌人最大 HP 的百分之几
 * @property {{green: number, blue: number}} potions
 * @property {number} turnSeconds 说明按秒写的弱体，多少秒当作一回合
 *
 * @typedef {object} Setup
 * @property {object[]} units
 * @property {object[]} summons
 * @property {import('./foes.js').Foe[]} foes
 * @property {Record<string, import('./status-book.js').StatusKind>} statuses
 * @property {Options} options
 */

/** @type {Options} */
export const DEFAULT_OPTIONS = { foeHpPercent: 100, startCharge: 0, othersDamage: 0, potions: { green: 3, blue: 1 }, turnSeconds: 20 };

/* ---------- 武器盘 ---------- */

const total = (items, key) => items.reduce((sum, item) => sum + (item?.[key] ?? 0), 0);
const matches = (kind, element) => kind === 'any' || kind === element;

/** 对这个属性的队员有用的加护：神石、方阵各增强多少，以及直接加多少。 */
export function aurasFor(element, summons) {
  const auras = summons.flatMap((summon, slot) => (slot === 0 || slot === SUPPORT ? summon?.aura : summon?.subAura) ?? []).filter((aura) => matches(aura.element, element));
  const mods = {};
  for (const [key, value] of auras.flatMap((aura) => Object.entries(aura.mods))) mods[key] = (mods[key] ?? 0) + value;
  return { normal: total(auras, 'normal'), magna: total(auras, 'magna'), mods };
}

const skillOf = (id) => WEAPON_SKILLS.find((skill) => skill.id === id);

/** 一个武器技能加多少；效果量表里没有这个技能等级时，用低一级的数。 */
function amountsFrom({ use, level, aura: kind, mods = {} }, aura, hpPercent) {
  const boost = kind ? 1 + aura[kind] / 100 : 1;
  const own = Object.fromEntries(Object.entries(mods).map(([key, value]) => [key, value * boost]));
  if (!use) return own;
  const known = SKILL_LEVELS.filter((other) => other <= level)
    .reverse()
    .map((other) => amountsOf(skillOf(use), { level: other, hpPercent, aura }))
    .find(Boolean);
  return { ...known, ...own };
}

/** 武器技能和加护合计。叠到上限的不再增加。 */
function gridBonuses(weapons, aura, hpPercent) {
  let bonuses = {};
  let hp = 0;
  for (const amounts of [aura.mods, ...weapons.flatMap(({ skills }) => skills).map((skill) => amountsFrom(skill, aura, hpPercent))]) {
    const { hp: more = 0, ...rest } = amounts;
    hp += more;
    bonuses = adjust(bonuses, rest);
  }
  return { bonuses, hp };
}

/** 浑身、背水随 HP 变，每个 HP 百分比只算一次。 */
function remember(compute) {
  const known = new Map();
  return (hpPercent) => {
    const key = Math.min(100, Math.max(0, Math.round(hpPercent)));
    if (!known.has(key)) known.set(key, compute(key));
    return known.get(key);
  };
}

/* ---------- 队员 ---------- */

/** 主角的属性跟着主手武器；写着 any 的角色也一样。 */
export const teamElement = ({ grid, totals }, weapons) => (grid === 'totals' ? totals.element : (weapons[0]?.element ?? 'fire'));

/**
 * @param {Team} team
 * @param {Catalog} catalog
 */
export function composeTeam(team, catalog) {
  const pickAll = (kind, ids) => ids.map((id) => (id && catalog[kind][id]) ?? null);
  const weapons = pickAll('weapons', team.weapons);
  const summons = pickAll('summons', team.summons);
  const isTotals = team.grid === 'totals';
  const mainElement = teamElement(team, weapons);
  const own = summons.slice(0, SUPPORT);

  const units = pickAll('characters', team.members).flatMap((character, slot) => {
    if (!character) return [];
    const isLeader = slot === 0;
    const element = character.element === 'any' ? mainElement : character.element;
    const typed = team.typed[slot] ?? {};
    const aura = aurasFor(element, summons);
    const useful = weapons.filter((weapon) => weapon?.element === element);
    const grid = isTotals ? null : gridBonuses(useful, aura, 100);
    const [attack, hp] = isTotals
      ? [team.totals.attack, team.totals.hp]
      : [character.attack + total(weapons, 'attack') + total(own, 'attack'), (character.hp + total(weapons, 'hp') + total(own, 'hp')) * (1 + grid.hp / 100)];
    return {
      ...character,
      slot,
      leader: isLeader,
      element,
      // 主角擅长什么看职业，这里不知道职业，当作擅长手上拿的主手武器。
      kinds: isLeader && weapons[0]?.kind ? [...character.kinds, weapons[0].kind] : character.kinds,
      attack: Math.round(typed.attack ?? attack),
      hp: Math.round(typed.hp ?? hp),
      // 主角的奥义由主手武器决定。
      ca: (isLeader && !isTotals && weapons[0]?.ca) || character.ca,
      bonusesAt: isTotals ? () => team.totals.bonuses : remember((percent) => gridBonuses(useful, aura, percent).bonuses),
    };
  });
  return { units, summons: summons.filter(Boolean), weapons, element: mainElement };
}

/**
 * @param {object} parts
 * @param {Team} parts.team
 * @param {Catalog} parts.catalog
 * @param {import('./foes.js').Foe[]} parts.foes
 * @param {Record<string, object>} [parts.statuses] 资料包里自己定义的状态
 * @param {Partial<Options>} [parts.options]
 * @returns {Setup}
 */
export function createSetup({ team, catalog, foes, statuses = {}, options = {} }) {
  const { units, summons } = composeTeam(team, catalog);
  return { units, summons, foes, statuses: { ...STATUS_BOOK, ...statuses }, options: { ...DEFAULT_OPTIONS, ...options } };
}
