/**
 * 我方打敌人：公式和上限都用伤害计算器的那一套，这里补上敌人身上的减伤、伤害限制和反射。
 */
import { critChanceOf } from '../../damage/calculator.js';
import { combine } from '../../damage/bonuses.js';
import { critFactor, hitBeforeCap, rollOf, strikeDamage } from '../../damage/formula.js';
import { compound, normalStrike, skillStrike } from '../../damage/strikes.js';
import { ELEMENTS, matchupOf } from '../../elements.js';
import { phaseAt } from '../foes.js';
import { ally, bodyOf, foe, pop, specOf } from './fight.js';
import { drop, useUp } from './statuses.js';
import { loseHp } from './suffer.js';
import { buffsOf, changeOf, findFlag, gridOn, hpPercentOf, strengthOf } from './values.js';

/** 敌人有的减伤只对一种来源有效。 */
const SOURCE_CUTS = { attack: 'attackCut', skill: 'skillCut', ca: 'caCut' };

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
 */

/** @returns {Aim} */
export function aimAt(fight, unit, index, { element = specOf(fight, ally(unit)).element, plain = false } = {}) {
  const [who, enemy] = [ally(unit), foe(index)];
  const kind = plain ? 'none' : element;
  const spec = specOf(fight, who);
  const bonuses = combine(gridOn(fight, who).bonuses, buffsOf(fight, who, kind));
  bonuses.element = (bonuses.element ?? 0) + changeOf(fight, enemy, 'elementTaken', kind);
  const matchup = matchupOf(kind, specOf(fight, enemy).element);
  const { defense } = phaseAt(specOf(fight, enemy), hpPercentOf(fight, enemy));
  const raw = hitBeforeCap({ attack: spec.attack, bonuses, matchup, defense, defenseDown: -changeOf(fight, enemy, 'defense') });
  const change = (key) => changeOf(fight, who, key, kind);
  return {
    unit,
    foe: index,
    element: kind,
    matchup,
    raw,
    bonuses,
    strong: matchup === 'strong' ? change('strongAmplify') : 0,
    keen: { supplement: change('critSupplement'), amplify: change('critAmplify') },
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

/**
 * 打中敌人一下，算上它身上的减伤和伤害限制，并记进这一步的战果。
 * @param {number} amount
 * @param {{source: string, element: string, by: number|null, plain?: boolean, isFixed?: boolean, isCrit?: boolean}} hit 固定的伤害不吃「受到的伤害增加」
 * @returns {number} 实际伤害
 */
export function hurtFoe(fight, index, amount, { source, element, by, plain = false, isFixed = false, isCrit = false }) {
  const who = foe(index);
  if (bodyOf(fight, who).hp <= 0) return 0;
  const cut = changeOf(fight, who, 'cut', element) + (SOURCE_CUTS[source] ? changeOf(fight, who, SOURCE_CUTS[source]) : 0);
  const more = isFixed ? 0 : changeOf(fight, who, 'taken');
  let value = amount * (1 + more / 100) * (1 - Math.min(100, Math.max(0, cut)) / 100);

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
  drop(fight, who, (status) => fight.setup.statuses[status.id].flags?.includes('asleep'));
  // 写了次数的「受到的伤害增加」，每挨一下用掉一次。
  for (const status of [...bodyOf(fight, who).statuses]) if (status.uses !== null && fight.setup.statuses[status.id].mods?.taken > 0) useUp(fight, who, status);

  const reflect = by !== null && findFlag(fight, who, 'reflect');
  if (reflect) loseHp(fight, by, strengthOf(reflect), { note: '反射' });
  return value;
}

/** 按公式打一下，带浮动和暴击。追击是另外一下。 */
export function land(fight, { unit, foe: index, element, matchup, bonuses, strong, keen }, strike, hit) {
  const isCrit = fight.random() < critChanceOf(bonuses, matchup);
  const roll = rollOf(fight.random);
  const amplify = compound(strike.amplify, strong);
  const shot = isCrit ? { ...strike, raw: strike.raw * critFactor(matchup), supplement: strike.supplement + keen.supplement, amplify: compound(amplify, keen.amplify) } : { ...strike, amplify };
  const [main, total] = [strikeDamage({ ...shot, echo: 0 }, roll), strikeDamage(shot, roll)];
  const entry = { ...hit, element, by: unit };
  const dealt = hurtFoe(fight, index, main, { ...entry, isCrit });
  return total > main ? dealt + hurtFoe(fight, index, total - main, entry) : dealt;
}

/**
 * 普攻一下。「乱击」拆成好几段：每段的威力和上限都是几分之一，与伤加算每段都给足。这是假设，说明里没有写明。
 * @param {number} [parts]
 */
export function landNormal(fight, aim, parts = 1) {
  const strike = normalStrike(aim.raw / parts, aim.bonuses);
  const share = { ...strike, curve: strike.curve.map(([from, rate]) => [from / parts, rate]) };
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
