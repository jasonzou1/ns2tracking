/**
 * 编队：把角色、武器盘、召唤石合成每个队员的攻击、HP 和各项加成，再加上敌人，就是战斗引擎要的 Setup。
 *
 * 每个队员的攻击 = 自己的 + 全部武器的 + 主召唤和副召唤的；HP 也一样，再乘上武器技能的 HP 加成。
 * 擅长的武器，攻击算 1.2 倍；主角的 HP 也算 1.2 倍。
 * 好友召唤石只提供加护和召唤，数值不计入。武器技能没写对谁有用的，只对同属性的队员有用。
 */
import { AUTO_LEVEL, gridFor, heldBy, passivesFrom } from './grid.js';
import { STATUS_BOOK } from './status-book.js';

/** 前排 4 个，后备 2 个。 */
export const MEMBER_SLOTS = 6;
/** 主手 1 把、其他 9 把、追加 3 把。 */
export const WEAPON_SLOTS = 13;
/** 主召唤、副召唤 4 个、好友召唤，和只有副加护起作用的 2 个。 */
export const SUMMON_SLOTS = 8;
/** 好友召唤在第几格；前面的都是自己的，后面的不加攻击力和 HP，也不能召唤。 */
export const SUPPORT = 5;

/**
 * @typedef {object} Team 玩家排的编队，存下来的就是这个
 * @property {(string|null)[]} members 前 4 个是前排，第一个是主角
 * @property {(string|null)[]} weapons 第一个是主手
 * @property {(string|null)[]} summons 主召唤、副召唤 4 个、好友召唤、只有副加护的 2 个
 * @property {'weapons'|'totals'} grid 按武器盘算，还是直接用合计
 * @property {Totals} totals
 * @property {(string|null)[]} [mainHand] 直接用合计时的主手武器，只有一格，只用来决定主角的奥义
 * @property {number|'auto'} [skillLevel] 资料库里的武器，技能当作几级；auto 是带进来时的等级，自己挑的是练满时的
 * @property {Record<number, {attack?: number, hp?: number, isSeenHp?: boolean}>} typed 按游戏里显示的数值填的攻击和 HP；
 *   isSeenHp 是带进来时从战斗里看到的，见 bring-in.js
 * @property {import('./own.js').LeaderKit|null} [leader] 从游戏带入时，主角带的技能和奥义；null 是最近一场带的
 *
 * @typedef {object} Totals 不排武器，直接填合计
 * @property {string} element 主角的属性
 * @property {number} attack  每个队员的攻击
 * @property {number} hp
 * @property {import('../damage/bonuses.js').Totals} bonuses
 *
 * @typedef {object} Catalog 能选的东西，都按编号查，见 catalog.js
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
 * @property {string|null} mainHand 主手武器的编号，画面上主角的奥义跟着它走
 * @property {import('./foes.js').Foe[]} foes
 * @property {Record<string, import('./status-book.js').StatusKind>} statuses
 * @property {Options} options
 */

/** @type {Options} */
export const DEFAULT_OPTIONS = { foeHpPercent: 100, startCharge: 0, othersDamage: 0, potions: { green: 3, blue: 1 }, turnSeconds: 20 };

/* ---------- 改编队 ---------- */

/** 两格互换，队员填过的数值跟着人走。直接改传进来的编队。 @param {Team} team @param {'members'|'weapons'|'summons'} list @param {number} from @param {number} to */
export function swapSlots(team, list, from, to) {
  const slots = team[list];
  [slots[from], slots[to]] = [slots[to], slots[from]];
  if (list !== 'members') return;
  const { [from]: first, [to]: second, ...others } = team.typed;
  team.typed = { ...others, ...(first && { [to]: first }), ...(second && { [from]: second }) };
}

/* ---------- 合在一起 ---------- */

const total = (items, key) => items.reduce((sum, item) => sum + (item?.[key] ?? 0), 0);
const SPECIALTY = 1.2;
/** 全部武器给这个队员的攻击或者 HP，一把一把地去掉小数再加。 */
const fromWeapons = (weapons, key, { kinds, leader }) =>
  weapons.reduce((sum, weapon) => sum + Math.floor((weapon?.[key] ?? 0) * (kinds.includes(weapon?.kind) && (key === 'attack' || leader) ? SPECIALTY : 1)), 0);

const isMain = (slot) => slot === 0 || slot === SUPPORT;
const kindOf = (summon) => summon?.entry ?? summon?.id;
/** 用得上的加护：主召唤和好友召唤的主加护，其余的副加护。同一种召唤石的副加护只算一次。 */
const aurasOf = (summons) =>
  summons.flatMap((summon, slot) => {
    if (isMain(slot)) return summon?.aura ?? [];
    const isRepeated = summons.some((other, i) => i < slot && !isMain(i) && kindOf(other) === kindOf(summon));
    return isRepeated ? [] : (summon?.subAura ?? []);
  });

/** 浑身、背水随 HP 变，进境随回合变；同样的情况只算一次。 */
function remember(compute) {
  const known = new Map();
  return (hpPercent, turn = 1) => {
    const hp = Math.min(100, Math.max(0, Math.round(hpPercent)));
    const key = `${hp} ${turn}`;
    if (!known.has(key)) known.set(key, compute({ hpPercent: hp, turn }));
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
  const [inHand] = isTotals ? pickAll('weapons', team.mainHand ?? []) : weapons;
  const mainElement = teamElement(team, weapons);
  const own = summons.slice(0, SUPPORT);
  const loadout = { weapons, auras: aurasOf(summons), skillLevel: team.skillLevel ?? AUTO_LEVEL };

  const units = pickAll('characters', team.members).flatMap((character, slot) => {
    if (!character) return [];
    const isLeader = slot === 0;
    // 主角擅长什么看职业，这里不知道职业，当作擅长手上拿的主手武器。
    const kinds = isLeader && inHand?.kind ? [...character.kinds, inHand.kind] : character.kinds;
    const unit = { ...character, slot, leader: isLeader, element: character.element === 'any' ? mainElement : character.element, kinds };
    const typed = team.typed[slot] ?? {};
    // 主角的奥义由主手武器决定。
    const ca = (isLeader && inHand?.ca) || character.ca;
    if (isTotals) return { ...unit, ca, attack: typed.attack ?? team.totals.attack, hp: typed.hp ?? team.totals.hp, gridAt: () => ({ bonuses: team.totals.bonuses, others: {} }) };

    const { aura, sumAt } = gridFor(unit, loadout);
    const { others } = sumAt({ hpPercent: 100 });
    const sum = (key) => character[key] + fromWeapons(weapons, key, unit) + total(own, key);
    const hp = Math.max(1, Math.round(typed.hp ?? sum('hp') * (1 + (others.hp ?? 0) / 100)));
    const held = slot === 0 ? heldBy(weapons) : { passives: [], traits: [] };
    return {
      ...unit,
      ca,
      attack: Math.round(typed.attack ?? sum('attack')),
      hp,
      aura,
      gridAt: remember((moment) => sumAt({ ...moment, hpMax: hp })),
      passives: [...character.passives, ...held.passives, ...passivesFrom(others)],
      traits: [...character.traits, ...held.traits],
    };
  });
  return { units, summons: summons.slice(0, SUPPORT + 1).filter(Boolean), weapons, element: mainElement, mainHand: inHand?.id ?? null };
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
  const { units, summons, mainHand } = composeTeam(team, catalog);
  return { units, summons, mainHand, foes, statuses: { ...STATUS_BOOK, ...statuses }, options: { ...DEFAULT_OPTIONS, ...options } };
}
