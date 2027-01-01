/**
 * 我方受到伤害：回避、援护、减伤、护盾、免死、倒下。
 *
 * 一下打多少 = 敌人的普攻 × 倍数 × 属性相性 × 敌人的攻击增减 ÷ 队员的防御 × 减伤 × 浮动，防御时只剩一成。
 * 固定数值和按 HP 比例的伤害当作游戏里的「无属性」：减伤、防御、护盾、回避都没有用，只有附加效果躲得掉。
 */
import { chargeFromHurt } from '../../charge.js';
import { rollOf } from '../../damage/formula.js';
import { matchupOf } from '../../elements.js';
import { phaseAt } from '../foes.js';
import { notify } from './events.js';
import { ally, bodyOf, foe, frontline, isLucky, pop, specOf } from './fight.js';
import { gainCharge } from './gauges.js';
import { drop, lower, useAfter, useUp, wear } from './statuses.js';
import { changeOf, cutOf, findFlag, hasFlag, hpMaxOf, hpPercentOf, strengthOf } from './values.js';

/** 防御时只受一成伤害。 */
const GUARD_RATE = 0.1;
/** 敌人攻击力的基准是打在有利属性的队员身上；对这个基准来说，打普通属性、不利属性各多疼。 */
const FOE_MATCHUPS = { weak: 1, plain: 1, even: 4 / 3, strong: 2 };
/** 防御下降叠得再多，受到的伤害也不会无限增加；减伤再多，攻击也不会变成负的。 */
const MIN_FACTOR = 0.1;
/** 攻击下降叠得再多，最多也只降这么多（%）。 */
const MAX_ATTACK_DOWN = 50;

const factor = (percent) => Math.max(MIN_FACTOR, 1 + percent / 100);

/** 敌人这时候一次普攻有多强，不含属性相性。 */
export function attackPower(fight, index) {
  const who = foe(index);
  const changes = ['normal', 'others', 'element', 'amplify'].map((key) => changeOf(fight, who, key));
  const attack = Math.max(-MAX_ATTACK_DOWN, changeOf(fight, who, 'attack'));
  return phaseAt(specOf(fight, who), hpPercentOf(fight, who)).attack * [attack, ...changes].reduce((product, change) => product * factor(change), 1);
}

/** 敌人打这个队员，算上属性和防守的各种增减。 */
function reduce(fight, unit, amount, { from, element, ignoresCut, ignoresDefense, pierce }) {
  if (element !== 'none' && hasFlag(fight, foe(from), 'harmless')) return 0;
  const who = ally(unit);
  const convert = findFlag(fight, who, 'converts');
  const kind = convert?.element ?? element;
  const matchup = hasFlag(fight, foe(from), 'exploits') ? 'strong' : matchupOf(kind, specOf(fight, who).element);
  const defense = changeOf(fight, who, 'defense');
  const cut = ignoresCut ? 0 : Math.min(100, cutOf(fight, who, kind, hasFlag(fight, foe(from), 'piercing')));
  return (
    ((amount * FOE_MATCHUPS[matchup] * factor(changeOf(fight, who, 'taken')) * factor(changeOf(fight, who, 'elementTaken', kind))) / factor(ignoresDefense ? Math.min(0, defense) : defense)) *
    (1 - cut / 100) *
    (bodyOf(fight, who).guarding && !pierce ? GUARD_RATE : 1) *
    rollOf(fight.random)
  );
}

/** 队员倒下。有自动复活就立刻站起来。 */
export function knockDown(fight, unit, { noRevive = false } = {}) {
  const who = ally(unit);
  const body = bodyOf(fight, who);
  const revive = noRevive ? undefined : findFlag(fight, who, 'revive');
  const percent = revive && strengthOf(revive);
  Object.assign(body, { hp: 0, statuses: [], charge: 0, guarding: false });
  pop(fight, who, { kind: 'text', text: '倒下', tone: 'bad' });
  if (revive) {
    body.hp = Math.ceil((hpMaxOf(fight, who) * percent) / 100);
    pop(fight, who, { kind: 'text', text: '自动复活', tone: 'good' });
  } else notify(fight, 'down');
}

/** 直接扣 HP，减伤、护盾这些都已经算过了。 */
export function loseHp(fight, unit, amount, { noRevive = false, note } = {}) {
  const who = ally(unit);
  const body = bodyOf(fight, who);
  if (body.hp <= 0) return;
  const value = Math.max(0, Math.ceil(amount));
  pop(fight, who, { kind: 'damage', value, ...(note && { note }) });
  if (value < body.hp) {
    body.hp -= value;
    return;
  }
  const endure = noRevive ? undefined : findFlag(fight, who, 'endure');
  if (endure) {
    body.hp = 1;
    // 「不死」触发之后，这回合剩下的伤害也打不倒；「免死」只挡一下；有几级的，挡一下少一级。
    const { flags = [] } = fight.setup.statuses[endure.id] ?? {};
    if (flags.includes('lingers')) endure.turns = 1;
    else if (flags.includes('paysLevel')) lower(fight, who, { status: endure.id, element: endure.element, count: 1 });
    else useUp(fight, who, endure);
    pop(fight, who, { kind: 'text', text: '免死', tone: 'good' });
  } else knockDown(fight, unit, { noRevive });
}

/** 回避、幻影。必中的攻击躲不开。 @returns {'dodge'|'mirror'|null} 靠什么躲开的 */
function evades(fight, unit, { isSingle, sureHit, from }) {
  const who = ally(unit);
  const [dodge, mirror] = [findFlag(fight, who, 'dodge'), findFlag(fight, who, 'mirror')];
  if (!sureHit && !hasFlag(fight, foe(from), 'sureHit')) {
    if (dodge) {
      useAfter(fight, who, dodge);
      return 'dodge';
    }
    const chance = changeOf(fight, who, 'evade');
    if (chance > 0 && isLucky(fight, chance)) return 'dodge';
  }
  if (!mirror) return null;
  // 幻影只能挡单体攻击，被全体攻击打中也会消失。
  useUp(fight, who, mirror);
  return isSingle ? 'mirror' : null;
}

/** 减伤和防御之外的抵消：单次伤害的上限、有几率减伤、减伤并反射、每下减少固定的数值。 */
function soften(fight, unit, amount, { from, element }) {
  const who = ally(unit);
  const [cap, armored, repel, mitigation] = ['takenCap', 'armored', 'repels', 'mitigates'].map((flag) => findFlag(fight, who, flag));
  let left = cap && (!cap.element || cap.element === element) ? Math.min(amount, strengthOf(cap)) : amount;
  if (armored && isLucky(fight, strengthOf(armored))) left *= 1 - armored.amount / 100;
  if (repel) {
    const thrown = (left * strengthOf(repel)) / 100;
    left -= thrown;
    useUp(fight, who, repel);
    fight.queue.push({ do: 'reflect', unit, foe: from, amount: thrown });
  }
  return mitigation ? Math.max(0, left - strengthOf(mitigation)) : left;
}

/** 挨打或者躲开之后反击。 */
function strikeBack(fight, unit, from) {
  const counter = findFlag(fight, ally(unit), 'counters');
  if (!counter) return;
  useUp(fight, ally(unit), counter);
  fight.queue.push({ do: 'counter', unit, foe: from, multiplier: strengthOf(counter), hits: counter.hits ?? 1, gain: counter.gain ?? 0 });
}

/** 受到的伤害变成 HP。被这一下打倒了就来不及。 */
function drink(fight, unit, amount) {
  const who = ally(unit);
  const [body, absorb] = [bodyOf(fight, who), findFlag(fight, who, 'absorbs')];
  if (!absorb || body.hp <= 0 || amount <= 0) return;
  const value = Math.floor((amount * strengthOf(absorb)) / 100);
  body.hp = Math.min(hpMaxOf(fight, who), body.hp + value);
  pop(fight, who, { kind: 'heal', value });
}

/** 护盾先挡掉一部分，连每回合掉的血也挡。 @returns {number} 剩下多少 */
export function absorb(fight, unit, amount) {
  const who = ally(unit);
  const shield = findFlag(fight, who, 'shield');
  if (!shield || amount <= 0) return amount;
  const left = strengthOf(shield) - amount;
  if (left > 0) Object.assign(shield, { value: Math.floor(left), level: 1 });
  else drop(fight, who, (status) => status === shield || fight.setup.statuses[status.id].flags?.includes('withShield'));
  pop(fight, who, { kind: 'text', text: left > 0 ? '护盾挡下' : '护盾破碎', tone: left > 0 ? 'good' : 'bad' });
  return Math.max(0, -left);
}

/**
 * 敌人打中一个队员一下。
 * @param {object} hit
 * @param {number} hit.amount     按基准算的伤害
 * @param {number} hit.from       哪个敌人
 * @param {string} hit.element
 * @param {boolean} [hit.isFixed] 固定数值、按 HP 比例的伤害
 * @param {boolean} [hit.isSingle] 单体攻击，可以被幻影和援护挡下
 * @returns {boolean} 有没有打中；躲开了就不会中附加效果
 */
export function hurtAlly(fight, unit, hit) {
  const who = ally(unit);
  const evaded = evades(fight, unit, hit);
  if (evaded) {
    pop(fight, who, { kind: 'text', text: '回避', tone: 'good' });
    notify(fight, 'dodged', [unit]);
    // 「完全回避」躲不掉无属性的伤害，但附加效果还是不会中。
    if (evaded === 'mirror' || !hit.isFixed) {
      strikeBack(fight, unit, hit.from);
      return false;
    }
  }
  const immune = findFlag(fight, who, 'nullify');
  if (immune) {
    useAfter(fight, who, immune);
    pop(fight, who, { kind: 'text', text: '伤害无效', tone: 'good' });
    return !evaded;
  }
  const amount = hit.isFixed ? hit.amount : soften(fight, unit, reduce(fight, unit, hit.amount, hit), hit);
  const left = hit.isFixed ? amount : absorb(fight, unit, amount);
  bodyOf(fight, foe(hit.from)).hurt += left;
  if (left > 0 || amount <= 0) loseHp(fight, unit, left, hit);
  if (left > 0) {
    bodyOf(fight, who).isHurt = true;
    // 回合结束时的伤害不涨奥义槽。
    if (bodyOf(fight, who).hp > 0 && fight.stage !== 'end') gainCharge(fight, unit, chargeFromHurt(left, hpMaxOf(fight, who)));
  }
  // 「吸收伤害」只吸属性伤害。
  if (!hit.isFixed) drink(fight, unit, left);
  strikeBack(fight, unit, hit.from);
  if (left > 0) {
    wear(fight, who);
    drop(fight, who, (status) => fight.setup.statuses[status.id].flags?.includes('asleep'));
  }
  return !evaded;
}

/* ---------- 打谁 ---------- */

/** 每个人的敌对心平常都是 10，被打的机会按比例分。 */
const BASE_HOSTILITY = 10;
const hostilityOf = (fight, unit) => Math.max(1, BASE_HOSTILITY + changeOf(fight, ally(unit), 'hostility'));

/** 按敌对心随机挑一个人；有人写明了单体攻击一定打自己时，就是他。 */
export function pickTarget(fight, units, aim) {
  const magnet = units.find((unit) => hasFlag(fight, ally(unit), 'taunts'));
  if (magnet !== undefined) return magnet;
  if (aim) {
    const ratio = (unit) => bodyOf(fight, ally(unit)).hp;
    return units.reduce((best, unit) => ((aim === 'lowestHp' ? ratio(unit) < ratio(best) : ratio(unit) > ratio(best)) ? unit : best));
  }
  let left = fight.random() * units.reduce((sum, unit) => sum + hostilityOf(fight, unit), 0);
  return units.find((unit) => (left -= hostilityOf(fight, unit)) < 0) ?? units.at(-1);
}

/** 有人援护时，打在队友身上的伤害由他来挨。 */
export function guardianOf(fight, unit, isSingle) {
  const guardian = frontline(fight).find((index) => hasFlag(fight, ally(index), isSingle ? 'cover' : 'coverAll') && !hasFlag(fight, ally(index), 'stunned'));
  return guardian ?? unit;
}

/** 身上的「暗闇」「命中下降」让这次攻击打空。 @param {'miss'|'specialMiss'} [kind] 普攻还是特殊技 */
export const whiffs = (fight, who, kind = 'miss') => {
  const chance = changeOf(fight, who, kind);
  return chance > 0 && isLucky(fight, chance);
};
