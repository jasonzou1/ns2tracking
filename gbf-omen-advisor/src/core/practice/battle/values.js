/**
 * 现在的数值和条件：身上的状态、常驻的被动、敌人的计数合起来让各项变了多少，某个条件满不满足。
 * 这里只查询；附加、消耗状态在 statuses.js。
 */
import { BONUSES } from '../../damage/bonuses.js';
import { belongs, heldBy } from '../effects.js';
import { ally, bodyOf, foe, frontline, FULL_GAUGE, isLucky, specOf, targetFoe } from './fight.js';
import { isInLevel } from './levels.js';

/** @typedef {import('./fight.js').Who} Who */

const kindOf = ({ setup }, { id }) => setup.statuses[id];

/** 一个状态的数值，叠了几级就是几倍；每级不成比例的照表。 @param {import('./fight.js').Status} status */
export const strengthOf = ({ value = 0, level, steps }) => (steps ? steps[Math.min(level, steps.length) - 1] : value * level);

/** 随 HP 变化的状态，按现在的 HP 算：HP 越高（低）越接近 value，另一头是 least，中间按比例。按弱体个数算的，数现在有几个。 */
function strengthNow(fight, who, status) {
  const { byHp, byDebuffs } = kindOf(fight, status);
  if (byDebuffs) return Math.min(byDebuffs, status.value * statusesOn(fight, who, 'bad').length);
  if (!byHp) return strengthOf(status);
  const share = hpPercentOf(fight, who) / 100;
  return (status.least + (status.value - status.least) * (byHp === 'high' ? share : 1 - share)) * status.level;
}

/* ---------- 常驻的被动 ---------- */

const REACHES = { self: (owner, index) => owner === index, others: (owner, index) => owner !== index, party: () => true };

/** 被动平常要站在前排才有用，有的写明了在后备时也有用，或者只在后备时有用。 @param {{where?: string}} passive */
export const isInPlace = ({ state }, { where = 'front' }, owner) => where === 'both' || (where === 'front') === state.front.includes(owner);

/** 常驻的被动里，现在对这个人有用的：自己的，和队友给的。 */
function traitsOn(fight, who, isWanted) {
  if (who.side === 'foe') return [];
  const { setup, state } = fight;
  return setup.units.flatMap(({ traits }, owner) =>
    traits.filter(
      (trait) =>
        isWanted(trait) &&
        state.units[owner].hp > 0 &&
        isInPlace(fight, trait, owner) &&
        REACHES[trait.target](owner, who.index) &&
        isAmong(fight, who, trait.among) &&
        holds(fight, ally(owner), trait.when),
    ),
  );
}

/** 常驻被动的作用没有次数限制，当作一个不会消失的状态。 @returns {import('./fight.js').Status} */
const innate = ({ value, hits, element }) => ({ id: 'innate', value, hits, element, level: 1, turns: null, uses: null });

/* ---------- 查询 ---------- */

/** 有的状态附加在敌人身上时，作用不一样。 */
const actsAs = ({ side }, { flags = [], foeFlags = flags }, flag) => (side === 'foe' ? foeFlags : flags).includes(flag);

export const findFlag = (fight, who, flag) =>
  bodyOf(fight, who).statuses.find((status) => actsAs(who, kindOf(fight, status), flag)) ?? traitsOn(fight, who, ({ flags }) => flags?.includes(flag)).map(innate)[0];
export const hasFlag = (fight, who, flag) => findFlag(fight, who, flag) !== undefined;
export const statusesOn = (fight, who, side) => bodyOf(fight, who).statuses.filter((status) => kindOf(fight, status).side === side);

/** 某个状态有几级，没有就是 0。 @param {{status: string, element?: string}} wanted */
export const levelIn = (fight, who, { status, element }) =>
  Math.max(0, ...bodyOf(fight, who).statuses.filter(({ id, element: own }) => id === status && (!element || own === element)).map(({ level }) => level));

/** 只对一部分人有效时，这个人现在算不算：看属性、武器、种族，或者身上有没有某种状态。 @param {string} [among] */
export function isAmong(fight, who, among) {
  const held = heldBy(among);
  return held ? levelIn(fight, who, held) > 0 : belongs(specOf(fight, who), among);
}

/** 敌人的计数带来的变化：有的作用在它自己身上，有的作用在我方全队。 */
function levelChange({ setup, state }, { side, index }, key) {
  let sum = 0;
  setup.foes.forEach(({ marks }, i) => {
    if (side === 'foe' ? i !== index : state.foes[i].hp <= 0) return;
    for (const { name, on, perLevel, mods } of marks) {
      if (on !== (side === 'foe' ? 'foe' : 'party')) continue;
      const level = state.foes[i].levels[name];
      sum += (perLevel[key] ?? 0) * level + (mods[level]?.[key] ?? 0);
    }
  });
  return sum;
}

/** 武器盘和加护现在给这个队员多少，随 HP 和回合变。 */
export const gridOn = (fight, who) => specOf(fight, who).gridAt(hpPercentOf(fight, who), fight.state.turn);

/**
 * 武器盘里伤害公式以外的那些，例如防御、弱体耐性；伤害公式里的在 deal.js 另外加。
 * 最大 HP 已经算进队员的 HP 了，而且算它的时候不能去看现在是百分之几。
 */
const isGridChange = ({ side }, key) => side === 'ally' && key !== 'hp' && !BONUSES[key];

/** 写明了属性的状态，只对这种属性有用。 */
const isAbout = (status, element) => !status.element || status.element === element;

/** 「70% 的几率多打 30%」：每个各掷各的，不和武器盘的暴击率加在一起。 */
const isProc = (fight, status) => kindOf(fight, status).mods?.crit !== undefined && status.amount !== undefined;
/** 身上这样的状态。 @returns {{chance: number, more: number}[]} */
export const critsOn = (fight, who, element) =>
  bodyOf(fight, who).statuses.filter((status) => isProc(fight, status) && isAbout(status, element)).map((status) => ({ chance: strengthOf(status), more: status.amount }));

/** 每个状态、每条常驻被动各给这一项加多少。 */
export function sharesOf(fight, who, key, element) {
  const shares = [];
  if (isGridChange(who, key)) shares.push(gridOn(fight, who).others[key] ?? 0);
  for (const status of bodyOf(fight, who).statuses) {
    if (!isAbout(status, element) || (key === 'crit' && isProc(fight, status))) continue;
    const { mods, flat } = kindOf(fight, status);
    if (mods?.[key]) shares.push(mods[key] * strengthNow(fight, who, status));
    if (flat?.[key]) shares.push(flat[key] * status.level);
  }
  // 最大 HP 要先知道，才说得出现在是百分之几，所以看 HP 的条件不能影响最大 HP。
  const isWanted = ({ mods, when }) => mods?.[key] && !(key === 'hp' && (when?.hpBelow ?? when?.hpAbove) !== undefined);
  for (const { mods } of traitsOn(fight, who, isWanted)) shares.push(mods[key]);
  return shares;
}

/**
 * 某一项合计变化了多少，键见 mods.js 的 EXTRA_MODS 和 bonuses.js。
 * @param {string} [element] 写明了属性的状态，只对这种属性有用
 */
export const changeOf = (fight, who, key, element) => sharesOf(fight, who, key, element).reduce((sum, share) => sum + share, levelChange(fight, who, key));

/** 全队共用的项目，例如 FC 的。这类被动都是给全队的，看前排的哪一个人都一样。 */
export function teamChange(fight, key) {
  const [lead] = frontline(fight);
  return lead === undefined ? 0 : changeOf(fight, ally(lead), key);
}
/** FC 槽最多攒到多少。 */
export const chainGaugeMax = (fight) => FULL_GAUGE + teamChange(fight, 'gaugeMax');

/** 减伤一共多少。 @param {boolean} [onlyElemental] 敌人无视全属性减伤时，只有对应属性的减伤有用 */
export function cutOf(fight, who, element, onlyElemental = false) {
  if (!onlyElemental) return changeOf(fight, who, 'cut', element);
  return bodyOf(fight, who).statuses
    .filter((status) => status.element === element)
    .reduce((sum, status) => sum + (kindOf(fight, status).mods?.cut ?? 0) * strengthOf(status), 0);
}

/** 战斗里的状态对伤害公式各项的影响。普通的「攻击 UP」算进通常攻刃那一项，独立乘区之间是相乘的。 */
export function buffsOf(fight, who, element) {
  const totals = {};
  for (const key of Object.keys(BONUSES)) {
    const change =
      key === 'others'
        ? (sharesOf(fight, who, key, element).reduce((product, share) => product * (1 + share / 100), 1 + levelChange(fight, who, key) / 100) - 1) * 100
        : changeOf(fight, who, key, element) + (key === 'normal' ? changeOf(fight, who, 'attack', element) : 0);
    if (change !== 0) totals[key] = change;
  }
  return totals;
}

export function hpMaxOf(fight, who) {
  const fixed = findFlag(fight, who, 'maxHpFixed');
  if (fixed) return strengthOf(fixed);
  return Math.max(1, Math.round(specOf(fight, who).hp * (1 + changeOf(fight, who, 'hp') / 100)));
}
export const hpPercentOf = (fight, who) => (bodyOf(fight, who).hp / hpMaxOf(fight, who)) * 100;

/* ---------- 条件 ---------- */

/** 不模拟敌人的 OD 槽，只看有没有这种状态。 */
const MODES = { break: 'broken', od: 'overdrive' };
const isWithin = (value, { min = 1, max = Infinity } = {}) => value >= min && value <= max;

/**
 * 条件满不满足，写法见 effects.js 的 When。
 * @param {Who} by 谁的效果
 * @param {{cast?: number, charge?: number}} [moment] cast 是第几次用这个技能，charge 是放奥义之前的奥义槽
 */
export function holds(fight, by, when = {}, { cast = 1, charge = bodyOf(fight, by).charge, outcome } = {}) {
  const { hpBelow = 100, hpAbove = 0, status, foeStatus, foeLevel, foeMode, foeDebuffs = 0, buffs = 0, chargeAbove = 0, chains = 0, level, spend, every = 1, from = 1, chance = 100 } = when;
  const enemy = by.side === 'foe' ? by.index : targetFoe(fight);
  const { turn } = fight.state;
  return (
    when.text === undefined &&
    // 没写 HP 条件时不能去看 HP：加最大 HP 的被动也要问条件满不满足，会绕成一圈。
    (when.hpBelow === undefined && when.hpAbove === undefined ? true : isWithin(Math.ceil(hpPercentOf(fight, by)), { min: hpAbove, max: hpBelow })) &&
    (!status || isWithin(levelIn(fight, by, when), level?.name ? undefined : level)) &&
    (!level?.name || isInLevel(fight, enemy, level)) &&
    (!foeStatus || isWithin(levelIn(fight, foe(enemy), { status: foeStatus }), foeLevel)) &&
    (!foeMode || hasFlag(fight, foe(enemy), MODES[foeMode])) &&
    statusesOn(fight, foe(enemy), 'bad').length >= foeDebuffs &&
    statusesOn(fight, by, 'good').length >= buffs &&
    (chargeAbove === 0 || charge >= chargeAbove) &&
    fight.charges.length >= chains &&
    !(when.unhurt && bodyOf(fight, by).isHurt) &&
    !(when.idle && bodyOf(fight, by).hasActed) &&
    (!when.success || Boolean(outcome?.[when.success])) &&
    cast >= (when.cast ?? 1) &&
    (!spend || levelIn(fight, by, spend) >= spend.count) &&
    turn >= from &&
    turn % every === 0 &&
    (chance >= 100 || isLucky(fight, chance))
  );
}
