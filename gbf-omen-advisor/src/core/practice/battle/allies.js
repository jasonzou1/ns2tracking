/**
 * 我方的行动：技能、召唤、奥义、普攻、奥义连锁、FC、药水。
 */
import { addContribution, createContribution, skillUseOf } from '../../contribution.js';
import { comboOdds, countSwings } from '../../damage/calculator.js';
import { chainDamage } from '../../damage/formula.js';
import { CHAIN_CHARGE, chargeFrom } from '../../damage/simulate.js';
import { chargeStrike } from '../../damage/strikes.js';
import { SKILL_TYPES } from '../pack.js';
import { aimAt, hurtFoe, land, landNormal } from './deal.js';
import { notify, notifyFoe } from './events.js';
import { ally, bodyOf, foe, frontline, isLucky, livingFoes, openFrame, pop, specOf, targetFoe } from './fight.js';
import { gainCharge, heal, runEffects } from './run-effects.js';
import { attach, changeOf, findFlag, hasFlag, hpMaxOf, strengthOf, useUp } from './statuses.js';
import { whiffs } from './suffer.js';

const CA_COST = 100;
/** 一回合里几个人放了奥义，FC 槽涨多少；再多每人 +10。 */
const GAUGE_BY_CAS = [0, 10, 23, 36, 50];
/** FC 的固定伤害。 */
const FATAL_DAMAGE = 1_500_000;
const POTION_PERCENT = 50;

/** 使用技能、召唤这类和打谁无关的事，每个敌人的预兆都算。 */
function creditAll(fight, values) {
  for (const index of livingFoes(fight)) addContribution(fight.books[index], createContribution(values));
}

/* ---------- 技能和召唤 ---------- */

/** 敌人持续中的预兆，有的会反击某几类技能。 */
function provoke(fight, type) {
  for (const index of livingFoes(fight)) {
    const { omen } = bodyOf(fight, foe(index));
    const punish = omen?.cancelled === false ? specOf(fight, foe(index)).moves[omen.move].lasting?.punish : undefined;
    if (punish?.skills.includes(type)) fight.queue.push({ do: 'effects', by: foe(index), title: '反击', effects: punish.effects });
  }
}

/** 发动技能的效果；被动触发的不进入冷却，也不算「使用技能」。 */
export function castSkill(fight, unit, index, to) {
  const skill = specOf(fight, ally(unit)).skills[index];
  if (!skill) return;
  openFrame(fight, 'skill', skill.name, ally(unit));
  runEffects(fight, ally(unit), skill.effects, { to, source: 'skill' });
}

export function useSkill(fight, unit, index, to) {
  const skill = specOf(fight, ally(unit)).skills[index];
  const body = bodyOf(fight, ally(unit));
  // 间隔写 0 的，也要到下回合才能再用。
  body.recasts[index] = Math.max(1, skill.recast);
  body.used[index] += 1;
  castSkill(fight, unit, index, to);
  creditAll(fight, { skillUse: skillUseOf(SKILL_TYPES[skill.type]) });
  notify(fight, 'skill', [unit]);
  for (const enemy of livingFoes(fight)) notifyFoe(fight, enemy, 'skill');
  provoke(fight, skill.type);
}

/** 召唤由主角发动，主角倒下了就由站在最前面的人代替。 */
export function callSummon(fight, index, to) {
  const { call } = fight.setup.summons[index];
  Object.assign(fight.state.summons[index], { recast: call.recast ?? 0, isSpent: call.recast === null });
  fight.state.hasSummoned = true;
  const caller = ally(frontline(fight)[0]);
  openFrame(fight, 'summon', call.name, caller);
  runEffects(fight, caller, call.effects, { to, source: 'summon' });
  creditAll(fight, { summon: 1 });
}

/** 绿药水回复一个人，蓝药水回复全队。 */
export function drinkPotion(fight, kind, to) {
  fight.state.potions[kind] -= 1;
  openFrame(fight, 'potion', kind === 'green' ? '绿药水' : '蓝药水');
  const units = kind === 'green' ? [to] : frontline(fight);
  for (const unit of units) heal(fight, ally(unit), (hpMaxOf(fight, ally(unit)) * POTION_PERCENT) / 100);
}

/* ---------- 奥义和普攻 ---------- */

function chargeAttack(fight, unit) {
  const who = ally(unit);
  const [spec, body, index] = [specOf(fight, who), bodyOf(fight, who), targetFoe(fight)];
  openFrame(fight, 'ca', spec.ca.name, who);
  const aim = aimAt(fight, unit, index);
  const dealt = land(fight, aim, chargeStrike(aim.raw, spec.ca, aim.bonuses), { source: 'ca' });
  addContribution(fight.books[index], createContribution({ caCount: 1, attackAction: 1 }));
  body.charge = Math.max(0, body.charge - CA_COST);
  const ready = findFlag(fight, who, 'caReady');
  if (ready) useUp(fight, who, ready);
  runEffects(fight, who, spec.ca.effects, { source: 'ca' });
  notify(fight, 'ca', [unit]);
  notify(fight, 'allyCa', frontline(fight).filter((other) => other !== unit));
  return dealt;
}

function swingsOf(fight, who, bonuses) {
  if (hasFlag(fight, who, 'sureTa')) return 3;
  const { da, ta } = specOf(fight, who);
  const swings = countSwings(fight.random(), comboOdds(Math.max(0, da + (bonuses.da ?? 0)), Math.max(0, ta + (bonuses.ta ?? 0))));
  return hasFlag(fight, who, 'sureDa') ? Math.max(2, swings) : swings;
}

/** 普攻一轮：单次、二连或三连。 */
export function attackRound(fight, unit) {
  const who = ally(unit);
  const index = targetFoe(fight);
  const aim = aimAt(fight, unit, index);
  const swings = swingsOf(fight, who, aim.bonuses);
  openFrame(fight, 'attack', ['普攻', '二连击', '三连击'][swings - 1], who);
  for (let i = 0; i < swings; i += 1) {
    if (whiffs(fight, who)) pop(fight, foe(index), { kind: 'text', text: 'MISS' });
    else landNormal(fight, aim);
  }
  addContribution(fight.books[index], createContribution({ attackAction: 1, ta: swings === 3 ? 1 : 0 }));
  gainCharge(fight, unit, Math.round(chargeFrom(swings) * Math.max(0, 1 + changeOf(fight, who, 'chargeGain') / 100)));
  notify(fight, 'attack', [unit]);
  if (swings === 3) notify(fight, 'ta', [unit]);
}

/** 为什么这回合动不了；能动就是 null。 */
function idleReason(fight, who) {
  const stun = findFlag(fight, who, 'stunned') ?? findFlag(fight, who, 'noAttack');
  if (stun) return fight.setup.statuses[stun.id].label;
  const doubt = findFlag(fight, who, 'hesitates');
  return doubt && isLucky(fight, strengthOf(doubt)) ? fight.setup.statuses[doubt.id].label : null;
}

export const canCharge = (fight, unit) => bodyOf(fight, ally(unit)).charge >= CA_COST || hasFlag(fight, ally(unit), 'caReady');

/**
 * 攻击阶段轮到这个人。
 * @param {number[]} chargeAttacks 这回合前面几个人的奥义伤害，放了奥义就加进去
 */
export function takeTurn(fight, unit, chargeAttacks) {
  const who = ally(unit);
  if (bodyOf(fight, who).guarding) return;
  const reason = idleReason(fight, who);
  if (reason) {
    openFrame(fight, 'attack', `${reason}，不能行动`, who);
    return;
  }
  gainCharge(fight, unit, chargeAttacks.length * CHAIN_CHARGE);
  if (fight.state.caOn && canCharge(fight, unit) && !hasFlag(fight, who, 'noCa')) chargeAttacks.push(chargeAttack(fight, unit));
  else {
    attackRound(fight, unit);
    if (hasFlag(fight, who, 'again')) fight.queue.push({ do: 'attack', unit });
  }
}

/** 两个人以上放了奥义时的连锁，以及 FC 槽上升。 */
export function chainBurst(fight, chargeAttacks) {
  const { state } = fight;
  const count = chargeAttacks.length;
  state.chainGauge = Math.min(100, state.chainGauge + (GAUGE_BY_CAS[count] ?? GAUGE_BY_CAS.at(-1) + (count - GAUGE_BY_CAS.length + 1) * 10));
  const [lead] = frontline(fight);
  if (count < 2 || lead === undefined || livingFoes(fight).length === 0) return;
  const index = targetFoe(fight);
  const { matchup, element, bonuses } = aimAt(fight, lead, index);
  openFrame(fight, 'chain', `${count} 人奥义连锁`);
  const damage = chainDamage(chargeAttacks, matchup, { capUp: bonuses.chainCap, damageUp: bonuses.chainDamage });
  hurtFoe(fight, index, damage, { source: 'chain', element, by: null });
  addContribution(fight.books[index], createContribution({ chainBurst: 1 }));
  notify(fight, 'chain');
}

/** FC：固定伤害，这回合敌人受到的伤害增加。 */
export function fatalChain(fight) {
  const index = targetFoe(fight);
  const [lead] = frontline(fight);
  fight.state.chainGauge = 0;
  openFrame(fight, 'fatalChain', 'FC');
  hurtFoe(fight, index, FATAL_DAMAGE, { source: 'chain', element: specOf(fight, ally(lead)).element, by: null });
  addContribution(fight.books[index], createContribution({ fatalChain: 1 }));
  // 不是弱体，不看命中，也不算进「附加弱体」。
  attach(fight, foe(index), { status: 'fatal', fixed: true }, foe(index));
  notifyFoe(fight, index, 'fatalChain');
}
