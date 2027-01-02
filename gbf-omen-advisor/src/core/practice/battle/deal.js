/**
 * 我方打敌人：公式和上限都用伤害计算器的那一套，这里补上敌人身上的减伤、伤害限制和反射。
 */
import { critChanceOf } from '../../damage/calculator.js';
import { combine } from '../../damage/bonuses.js';
import { CEILINGS, CURVES } from '../../damage/curves.js';
import { critFactor, echoDamage, hitBeforeCap, rollOf, strikeDamage } from '../../damage/formula.js';
import { normalStrike, skillStrike } from '../../damage/strikes.js';
import { ELEMENTS, matchupOf } from '../../elements.js';
import { phaseAt } from '../foes.js';
import { ally, bodyOf, foe, isLucky, pop, specOf } from './fight.js';
import { drop, useUp } from './statuses.js';
import { loseHp } from './suffer.js';
import { buffsOf, changeOf, critsOn, findFlag, gridOn, hasFlag, hpPercentOf, sharesOf, strengthOf } from './values.js';

/** 敌人有的减伤只对一种来源有效。 */
const SOURCE_CUTS = { attack: 'attackCut', skill: 'skillCut', ca: 'caCut' };
/** 「攻击大幅 UP」：普攻换一条衰减线，每下的上限从约 44 万提高到 116 万；奥义的上限 +30%，但攻击力的加成只有三分之二。 */
const ASSASSIN = { caCap: 30, caShare: 2 / 3 };
/** 「昏睡」每挨一下有这么大的几率醒（%）。 */
const WAKE_CHANCE = 20;

/* ---------- 瞄准：衰减之前打多少 ---------- */

/**
 * @typedef {object} Aim 一个人打一个敌人的参数
 * @property {number} unit
 * @property {number} foe
 * @property {string} element
 * @property {string} matchup
 * @property {number} raw 普攻一下、衰减之前的伤害
 * @property {import('../../damage/bonuses.js').Totals} bonuses 武器盘和战斗中的状态合计
 * @property {number} strong 打有利属性时，衰减之后再多百分之几
 * @property {{supplement: number, amplify: number}} keen 暴击时另加的伤害，和衰减之后再多百分之几
 * @property {{chance: number, more: number}[]} crits 身上「多少几率多打多少」的状态
 * @property {number} sharp 「攻击大幅 UP」的幅度，没有就是 0
 * @property {number[]} echoes 追击每个来源各打一下，各是百分之几；武器盘的在最前面，没有就是 0
 */

/** @returns {Aim} */
export function aimAt(fight, unit, index, { element = specOf(fight, ally(unit)).element, plain = false } = {}) {
  const [who, enemy] = [ally(unit), foe(index)];
  const kind = plain ? 'none' : element;
  const spec = specOf(fight, who);
  const grid = gridOn(fight, who).bonuses;
  const bonuses = combine(grid, buffsOf(fight, who, kind));
  bonuses.element = (bonuses.element ?? 0) + changeOf(fight, enemy, 'elementTaken', kind);
  const matchup = kind !== 'none' && hasFlag(fight, who, 'exploits') ? 'strong' : matchupOf(kind, specOf(fight, enemy).element);
  const { defense } = phaseAt(specOf(fight, enemy), hpPercentOf(fight, enemy));
  const raw = hitBeforeCap({ attack: spec.attack, bonuses, matchup, defense, defenseDown: -changeOf(fight, enemy, 'defense') });
  const change = (key) => changeOf(fight, who, key, kind);
  const sharp = findFlag(fight, who, 'assassin');
  return {
    unit,
    foe: index,
    element: kind,
    matchup,
    raw,
    bonuses,
    strong: matchup === 'strong' ? change('strongAmplify') : 0,
    keen: { supplement: change('critSupplement'), amplify: change('critAmplify') },
    crits: critsOn(fight, who, kind),
    sharp: sharp ? strengthOf(sharp) : 0,
    echoes: [grid.echo ?? 0, ...sharesOf(fight, who, 'echo', kind)],
  };
}

/** 放奥义的时候，「攻击大幅 UP」的作用和普攻不一样。 @returns {Aim} */
export function aimCa(aim) {
  if (!aim.sharp) return aim;
  const factor = (percent) => 1 + percent / 100;
  return {
    ...aim,
    raw: (aim.raw * factor(aim.sharp * ASSASSIN.caShare)) / factor(aim.sharp),
    bonuses: { ...aim.bonuses, caCap: (aim.bonuses.caCap ?? 0) + ASSASSIN.caCap },
  };
}

/* ---------- 打中 ---------- */

/** 有的预兆结束之前，敌人的 HP 不会低于某个比例。 */
function lowestHp(fight, index) {
  const { hp, locks } = specOf(fight, foe(index));
  const { resolved } = bodyOf(fight, foe(index));
  return Math.max(0, ...locks.filter(({ moves }) => !moves.some((move) => resolved.includes(move))).map(({ at }) => Math.ceil((hp * at) / 100)));
}

/** 敌人扣 HP，不管减伤。 */
export function drainFoe(fight, index, amount) {
  const body = bodyOf(fight, foe(index));
  body.hp = Math.max(Math.min(body.hp, lowestHp(fight, index)), body.hp - amount);
}

/** 挨打之后醒不醒。被普攻、奥义打醒的，要等敌人这回合行动完才醒。 */
function wake(fight, who, source) {
  const flagsOf = ({ id }) => fight.setup.statuses[id].flags ?? [];
  const isLate = ['attack', 'ca', 'chain'].includes(source);
  for (const status of bodyOf(fight, who).statuses) if (isLate && flagsOf(status).includes('asleep')) status.turns = 1;
  drop(fight, who, (status) => (!isLate && flagsOf(status).includes('asleep')) || (flagsOf(status).includes('drowsy') && isLucky(fight, WAKE_CHANCE)));
}

/**
 * 打中敌人一下，算上它身上的减伤和伤害限制，并记进这一步的战果。
 * @param {number} amount
 * @param {object} hit
 * @param {string} hit.source
 * @param {string} hit.element
 * @param {number|null} hit.by
 * @param {boolean} [hit.plain]
 * @param {boolean} [hit.isSettled] 「受到的伤害增加」已经算在里面了，或者本来就不吃它
 * @param {boolean} [hit.isCrit]
 * @param {number} [hit.flat]     里面有多少是与伤加算。敌人的减伤减不掉它，除非减到 0
 * @returns {number} 实际伤害
 */
export function hurtFoe(fight, index, amount, { source, element, by, plain = false, isSettled = false, isCrit = false, flat = 0 }) {
  const who = foe(index);
  if (bodyOf(fight, who).hp <= 0) return 0;
  const cut = changeOf(fight, who, 'cut', element) + (SOURCE_CUTS[source] ? changeOf(fight, who, SOURCE_CUTS[source]) : 0);
  const more = 1 + (isSettled ? 0 : changeOf(fight, who, 'taken')) / 100;
  const left = 1 - Math.min(100, Math.max(0, cut)) / 100;
  let value = left > 0 ? (amount - flat) * more * left + flat : 0;

  const [immune, fixed, cap] = ['nullify', 'takenFixed', 'takenCap'].map((flag) => findFlag(fight, who, flag));
  if (cap) value = Math.min(value, strengthOf(cap));
  if (fixed) value = strengthOf(fixed);
  if (immune) {
    value = 0;
    useUp(fight, who, immune);
  }
  value = Math.ceil(value);

  drainFoe(fight, index, value);
  const tally = by === null ? fight.state.shared : fight.state.units[by].dealt;
  tally[source] = (tally[source] ?? 0) + value;
  fight.books[index].hits.push({ value, source, element: ELEMENTS[element].id, ...(plain && { plain }) });
  pop(fight, who, { kind: 'damage', value, element, source, by, ...(isCrit && { isCrit }) });
  if (value > 0) wake(fight, who, source);
  // 写了次数的「受到的伤害增加」，每挨一下用掉一次。
  for (const status of [...bodyOf(fight, who).statuses]) if (status.uses !== null && fight.setup.statuses[status.id].mods?.taken > 0) useUp(fight, who, status);

  const reflect = by !== null && findFlag(fight, who, 'reflect');
  if (reflect) loseHp(fight, by, strengthOf(reflect), { note: '反射' });
  return value;
}

/** 这一下暴击没有，多打几倍。武器盘的暴击多打五成；身上「多少几率多打多少」的状态各掷各的，中了的加在一起。 */
function rollCrit(fight, { bonuses, matchup, crits }) {
  const full = critFactor(matchup);
  const isCrit = fight.random() < critChanceOf(bonuses, matchup);
  const more = full > 1 ? crits.filter(({ chance }) => isLucky(fight, chance)).reduce((sum, { more: each }) => sum + each, 0) : 0;
  return (isCrit ? full : 1) + more / 100;
}

/** 敌人身上「受到的伤害附加固定值」给这一下加多少。 */
export const supplementOn = (fight, index, source) => changeOf(fight, foe(index), 'takenSupplement') + (source === 'skill' ? changeOf(fight, foe(index), 'skillTakenSupplement') : 0);

/** 按公式打一下，带浮动和暴击，追击每个来源另外各一下。无属性的伤害和反击不吃与伤加算。 */
export function land(fight, aim, { echoes = [], ...strike }, hit) {
  const { unit, foe: index, element, strong, keen } = aim;
  const crit = rollCrit(fight, aim);
  const isCrit = crit > 1;
  const shot = {
    ...strike,
    raw: strike.raw * crit,
    amplify: strike.amplify + strong + (isCrit ? keen.amplify : 0),
    taken: changeOf(fight, foe(index), 'taken'),
    supplement: hit.plain || hit.isCounter ? 0 : strike.supplement + (isCrit ? keen.supplement : 0) + supplementOn(fight, index, hit.source),
    ceiling: CEILINGS[specOf(fight, foe(index)).ceiling],
  };
  const { supplement } = shot;
  const main = strikeDamage(shot, rollOf(fight.random));
  const entry = { ...hit, element, by: unit, isSettled: true };
  const flat = shot.supplementFirst ? supplement * (1 + shot.amplify / 100) : supplement;
  let dealt = hurtFoe(fight, index, main, { ...entry, isCrit, flat });
  for (const echo of echoes) dealt += hurtFoe(fight, index, echoDamage(shot, main, echo), { ...entry, flat: shot.supplementFirst ? (flat * echo) / 100 : flat });
  return dealt;
}

/** 衰减从哪里开始，整条线按比例挪。 */
const stretch = (curve, times) => curve.map(([from, rate]) => [from * times, rate]);

/**
 * 普攻一下。「乱击」拆成好几段：每段的威力和上限都是几分之一，与伤加算每段都给足。这是假设，说明里没有写明。
 * @param {number} [parts]
 */
export function landNormal(fight, aim, parts = 1) {
  const strike = normalStrike(aim.raw / parts, { ...aim.bonuses, echoes: aim.echoes.filter((echo) => echo > 0) });
  const share = { ...strike, curve: stretch(aim.sharp ? CURVES.sharp : strike.curve, 1 / parts) };
  let dealt = 0;
  for (let i = 0; i < parts; i += 1) dealt += land(fight, aim, share, { source: 'attack' });
  return dealt;
}

/** 技能、召唤打几下。 @param {{multiplier: number, cap: number, hits: number}} potency @returns {number} 一共打了多少 */
export function landSkill(fight, aim, potency, { source, plain }) {
  const strike = skillStrike(aim.raw, potency, aim.bonuses);
  let dealt = 0;
  for (let i = 0; i < potency.hits; i += 1) dealt += land(fight, aim, strike, { source, plain });
  return dealt;
}

/** 反击：倍率照写的，上限和普攻一样，但没有追击和与伤加算。 @param {{multiplier: number, hits: number}} counter */
export function landCounter(fight, aim, { multiplier, hits }) {
  const strike = normalStrike((aim.raw * multiplier) / 100, { ...aim.bonuses, echoes: [] });
  for (let i = 0; i < hits; i += 1) land(fight, aim, strike, { source: 'other', isCounter: true });
}
