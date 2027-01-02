/**
 * 我方的行动：技能、召唤、奥义、普攻、奥义连锁、FC、药水。
 */
import { addContribution, createContribution, skillUseOf } from '../../contribution.js';
import { comboOdds, countSwings } from '../../damage/calculator.js';
import { chainDamage } from '../../damage/formula.js';
import { castsOf, CHAIN_CHARGE, chargeFrom } from '../../charge.js';
import { chargeStrike } from '../../damage/strikes.js';
import { matchupOf } from '../../elements.js';
import { SKILL_TYPES } from '../pack.js';
import { aimAt, aimCa, hurtFoe, land, landNormal, supplementOn } from './deal.js';
import { notify, notifyFoe } from './events.js';
import { ally, bodyOf, foe, frontline, FULL_GAUGE, isLucky, livingFoes, openFrame, pop, specOf, targetFoe } from './fight.js';
import { gainChainGauge, gainCharge } from './gauges.js';
import { heal, poweredUp, runEffects } from './run-effects.js';
import { attach, lower, spendBoosts, useBoosts, useUp } from './statuses.js';
import { whiffs } from './suffer.js';
import { changeOf, findFlag, hasFlag, holds, hpMaxOf, levelIn, sharesOf, strengthOf, teamChange } from './values.js';

/** 一回合里放了几次奥义，FC 槽涨多少：每次 +10，连锁另外再加一些。再多的每次 +10。 */
const GAUGE_BY_CAS = [0, 10, 23, 36, 50];
/**
 * FC 的固定伤害，再乘属性相性。打没有属性的敌人也是 1.5 倍：实战里量到 450 万，那一队有「FC 性能 +100%」的队员。
 */
const FATAL_DAMAGE = 1_500_000;
const FATAL_MATCHUPS = { strong: 1.5, plain: 1.5, even: 1, weak: 0.75 };
/** FC 之后敌人多受伤害，挨了这么多下就结束。 */
const FATAL_HITS = 30;
/** 回复最大 HP 的百分之几：绿药水给一个人，蓝药水给全队。 */
const POTIONS = { green: 50, blue: 35 };

/** 普攻和奥义吸收 HP。伤害都很高，总是吸满。 */
function drainHp(fight, who) {
  const drain = findFlag(fight, who, 'drains');
  if (drain) heal(fight, who, strengthOf(drain));
}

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

/**
 * 现在按下去会发动什么：会变的技能看现在是哪一种，要从几种里选的看选了哪个。
 * @param {number|null} [choice] null 是还没选，只看不管选哪个都有的部分
 * @returns {{name: string, text?: string, effects: object[], needs?: object[], reuse?: object[]}}
 */
export function contentOf(fight, unit, index, choice = 0) {
  const who = ally(unit);
  const skill = specOf(fight, who).skills[index];
  const { states, choices } = skill;
  if (states?.some(({ when }) => when)) return states.findLast(({ when }) => !when || holds(fight, who, when)) ?? states[0];
  if (states) return states[bodyOf(fight, who).stances[index] % states.length];
  const chosen = choices?.[choice];
  const both = (key) => [...(skill[key] ?? []), ...(chosen[key] ?? [])];
  return chosen ? { name: `${skill.name}：${chosen.name}`, effects: both('effects'), needs: both('needs'), reuse: both('reuse') } : skill;
}

/** 用过之后，这回合里还能马上再用几次：身上有「技能再使用」，或者技能自己写着。 */
function extraUses(fight, who, { reuse = [] }) {
  const written = reuse.filter(({ when }) => holds(fight, who, when)).map(({ times }) => times);
  return Math.max(hasFlag(fight, who, 'recasts') ? 1 : 0, ...written);
}

/** 进入间隔。写 0 的也要到下回合才能再用；共用间隔的几个技能一起等。 */
export function startRecast(fight, unit, index) {
  const { skills } = specOf(fight, ally(unit));
  const { recasts } = bodyOf(fight, ally(unit));
  const { recast, linked } = skills[index];
  skills.forEach((other, i) => {
    if (i === index || (linked && other.linked)) recasts[i] = Math.max(1, recast);
  });
}

/** 发动技能的效果；被动触发的不进入冷却，也不算「使用技能」。 @param {{to?: number, choice?: number}} [picked] */
export function castSkill(fight, unit, index, { to, choice } = {}) {
  const who = ally(unit);
  if (!specOf(fight, who).skills[index]) return;
  const { name, effects } = contentOf(fight, unit, index, choice);
  openFrame(fight, 'skill', name, who, index);
  runEffects(fight, who, effects, { to, source: 'skill', from: { kind: 'skill', name }, skill: index, cast: bodyOf(fight, who).used[index] });
  spendBoosts(fight);
}

export function useSkill(fight, unit, index, picked) {
  const who = ally(unit);
  const { type } = specOf(fight, who).skills[index];
  const body = bodyOf(fight, who);
  // 还能再用的，这次用完不用等；这回合没有再用的话，回合结束时才进入间隔。
  const isFree = body.reused.filter((other) => other === index).length < extraUses(fight, who, contentOf(fight, unit, index, picked?.choice));
  if (isFree) body.reused.push(index);
  else startRecast(fight, unit, index);
  body.used[index] += 1;
  castSkill(fight, unit, index, picked);
  body.stances[index] += 1;
  creditAll(fight, { skillUse: skillUseOf(SKILL_TYPES[type]) });
  notify(fight, 'skill', [unit]);
  for (const enemy of livingFoes(fight)) notifyFoe(fight, enemy, 'skill');
  provoke(fight, type);
}

/** 召唤由主角发动，主角倒下了就由站在最前面的人代替。 */
export function callSummon(fight, index, to) {
  const { call } = fight.setup.summons[index];
  Object.assign(fight.state.summons[index], { recast: call.recast ?? 0, isSpent: call.recast === null });
  fight.state.hasSummoned = true;
  const caller = ally(frontline(fight)[0]);
  openFrame(fight, 'summon', call.name, caller, index);
  runEffects(fight, caller, call.effects, { to, source: 'summon', from: { kind: 'summon', name: call.name } });
  creditAll(fight, { summon: 1 });
}

export function drinkPotion(fight, kind, to) {
  fight.state.potions[kind] -= 1;
  openFrame(fight, 'potion', kind === 'green' ? '绿药水' : '蓝药水');
  const units = kind === 'green' ? [to] : frontline(fight);
  for (const unit of units) heal(fight, ally(unit), (hpMaxOf(fight, ally(unit)) * POTIONS[kind]) / 100);
}

/* ---------- 奥义和普攻 ---------- */

/**
 * 放一次奥义。「再发动」的那一次不消耗奥义槽，也算进连锁。
 * @param {{pay?: () => void, nth?: number, isRepeat?: boolean}} [how] pay 是扣掉放这一次要用的，nth 是这次出手的第几次，从 0 数
 */
function chargeAttack(fight, unit, { pay, nth = 0, isRepeat = false } = {}) {
  const who = ally(unit);
  const [{ ca }, body, index] = [specOf(fight, who), bodyOf(fight, who), targetFoe(fight)];
  const moment = { source: 'ca', from: { kind: 'ca', name: ca.name }, charge: body.charge, paid: new Set() };
  openFrame(fight, 'ca', isRepeat ? `${ca.name}（再发动）` : ca.name, who);
  const power = poweredUp(fight, who, ca, moment);
  useBoosts(fight, who, 'ca');
  const aim = aimCa(aimAt(fight, unit, index, power));
  let dealt = 0;
  const strike = { ...chargeStrike(aim.raw, power, aim.bonuses), echoes: sharesOf(fight, who, 'caEcho', aim.element).filter((echo) => echo > 0) };
  for (let i = 0; i < (power.multiplier > 0 ? power.hits : 0); i += 1) dealt += land(fight, aim, strike, { source: 'ca', plain: power.plain });
  addContribution(fight.books[index], createContribution({ caCount: 1, attackAction: nth === 0 && !isRepeat ? 1 : 0 }));
  pay?.();
  // 这回合自己也放过的不涨。
  fight.charges.push({ unit, damage: dealt });
  const waiting = frontline(fight).filter((other) => !fight.charges.some((charge) => charge.unit === other));
  for (const other of waiting) gainCharge(fight, other, CHAIN_CHARGE);
  runEffects(fight, who, ca.effects, { ...moment, dealt });
  spendBoosts(fight);
  drainHp(fight, who);
  notify(fight, 'ca', [unit]);
  notify(fight, 'allyCa', frontline(fight).filter((other) => other !== unit));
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
  if (hasFlag(fight, who, 'noNormal')) {
    openFrame(fight, 'attack', '不能普攻', who);
    return;
  }
  const index = targetFoe(fight);
  const others = hasFlag(fight, who, 'attackAll') ? livingFoes(fight).filter((other) => other !== index) : [];
  useBoosts(fight, who, 'attack');
  const aims = [index, ...others].map((each) => aimAt(fight, unit, each));
  const swings = swingsOf(fight, who, aims[0].bonuses);
  const flurry = findFlag(fight, who, 'flurry');
  /** 三连击的第三下，有的武器另外给追击。 */
  const thirdEcho = changeOf(fight, who, 'thirdEcho');
  const withEcho = (aim) => ({ ...aim, echoes: aim.echoes.map((echo, n) => (n === 0 ? echo + thirdEcho : echo)) });
  openFrame(fight, 'attack', ['普攻', '二连击', '三连击'][swings - 1], who, swings);
  for (let i = 0; i < swings; i += 1) {
    if (whiffs(fight, who)) pop(fight, foe(index), { kind: 'text', text: 'MISS' });
    else for (const aim of aims) landNormal(fight, i === 2 ? withEcho(aim) : aim, flurry ? strengthOf(flurry) : 1);
  }
  spendBoosts(fight);
  drainHp(fight, who);
  addContribution(fight.books[index], createContribution({ attackAction: 1, ta: swings === 3 ? 1 : 0 }));
  if (!hasFlag(fight, who, 'noAttackCharge')) gainCharge(fight, unit, chargeFrom(swings));
  notify(fight, 'attack', [unit]);
  if (swings === 3) notify(fight, 'ta', [unit]);
}

/** 为什么这回合动不了；能动就是 null。 */
function idleReason(fight, who) {
  const labelOf = ({ id }) => fight.setup.statuses[id]?.label ?? '被动技能';
  const stun = findFlag(fight, who, 'stunned') ?? findFlag(fight, who, 'noAttack');
  if (stun) return labelOf(stun);
  const doubt = findFlag(fight, who, 'hesitates');
  return doubt && isLucky(fight, strengthOf(doubt)) ? labelOf(doubt) : null;
}

/** 放奥义靠什么：一般是奥义槽，有的人改成消耗自己的状态。 @returns {{cost: number, left: () => number, pay: () => void}} */
function fuelOf(fight, who) {
  const { caCost, caBy } = specOf(fight, who);
  const body = bodyOf(fight, who);
  if (caBy) return { cost: caBy.count, left: () => levelIn(fight, who, caBy), pay: () => lower(fight, who, caBy) };
  return { cost: caCost, left: () => body.charge, pay: () => void (body.charge -= caCost) };
}

/** 出手一次：奥义槽够就放奥义，攒到两倍的连放两次，不够就普攻。 */
export function act(fight, unit) {
  const who = ally(unit);
  const { caForced, caNeeds = [] } = specOf(fight, who);
  const fuel = fuelOf(fight, who);
  bodyOf(fight, who).hasActed = true;
  const ready = findFlag(fight, who, 'caReady');
  const isMeant = (fight.state.caOn || caForced) && !hasFlag(fight, who, 'noCa') && caNeeds.every((need) => holds(fight, who, need));
  const casts = isMeant ? Math.max(ready ? 1 : 0, castsOf(fuel.left(), fuel.cost)) : 0;
  if (casts === 0) {
    attackRound(fight, unit);
    return;
  }
  // 「立即奥义」代替奥义槽，用了它就不扣。
  if (ready) useUp(fight, who, ready);
  for (let nth = 0; nth < casts && (ready || fuel.left() >= fuel.cost); nth += 1) {
    chargeAttack(fight, unit, { nth, pay: ready ? undefined : fuel.pay });
    const again = findFlag(fight, who, 'caAgain');
    if (!again) continue;
    useUp(fight, who, again);
    chargeAttack(fight, unit, { nth, isRepeat: true });
  }
}

const ROUNDS = [['fourfold', 4], ['thrice', 3], ['again', 2]];

/** 攻击阶段轮到这个人。「再行动」的每一次都重新看能不能放奥义。 */
export function takeTurn(fight, unit) {
  const who = ally(unit);
  if (bodyOf(fight, who).guarding) return;
  const reason = idleReason(fight, who);
  if (reason) {
    openFrame(fight, 'attack', `${reason}，不能行动`, who);
    return;
  }
  // 几次攻击的状态不叠加，只看次数最多的；「多攻击一轮」另外加上。
  const rounds = ROUNDS.find(([flag]) => hasFlag(fight, who, flag))?.[1] ?? 1;
  const times = rounds + (hasFlag(fight, who, 'moreRounds') ? 1 : 0);
  act(fight, unit);
  for (let i = 1; i < times; i += 1) fight.queue.push({ do: 'act', unit });
}

/** 放了两次以上奥义时的连锁，以及 FC 槽上升。 */
export function chainBurst(fight) {
  const count = fight.charges.length;
  gainChainGauge(fight, GAUGE_BY_CAS[count] ?? GAUGE_BY_CAS.at(-1) + (count - GAUGE_BY_CAS.length + 1) * 10);
  const [lead] = frontline(fight);
  if (count < 2 || lead === undefined || livingFoes(fight).length === 0) return;
  const index = targetFoe(fight);
  const { matchup, element, bonuses } = aimAt(fight, lead, index);
  openFrame(fight, 'chain', `${count} 次奥义连锁`);
  const supplement = (bonuses.supplement ?? 0) + supplementOn(fight, index, 'chain');
  const { chainCap: capUp, chainDamage: damageUp, chainAmplify: amplify = 0 } = bonuses;
  const taken = changeOf(fight, foe(index), 'taken');
  const dealt = fight.charges.map(({ damage }) => damage);
  const damage = chainDamage(dealt, matchup, { capUp, damageUp, amplify, taken, supplement });
  hurtFoe(fight, index, damage, { source: 'chain', element, by: null, flat: supplement * (1 + amplify / 100), isSettled: true });
  addContribution(fight.books[index], createContribution({ chainBurst: 1 }));
  notify(fight, 'chain');
}

/** FC：打敌方全体，伤害只看属性相性；之后敌人受到的伤害增加。 */
export function fatalChain(fight) {
  const lead = ally(frontline(fight)[0]);
  const { element } = specOf(fight, lead);
  const power = FATAL_DAMAGE * (1 + teamChange(fight, 'fatalDamage') / 100);
  const weakness = { status: 'fatal', fixed: true, turns: 1 + teamChange(fight, 'fatalTurns'), ...(!hasFlag(fight, lead, 'fatalEndless') && { uses: FATAL_HITS }) };
  gainChainGauge(fight, -FULL_GAUGE);
  openFrame(fight, 'fatalChain', 'FC');
  for (const index of livingFoes(fight)) {
    const damage = power * FATAL_MATCHUPS[matchupOf(element, specOf(fight, foe(index)).element)];
    hurtFoe(fight, index, damage, { source: 'chain', element, by: null, isSettled: true });
    addContribution(fight.books[index], createContribution({ fatalChain: 1 }));
    // 不是弱体，不看命中，也不算进「附加弱体」。
    attach(fight, foe(index), weakness, foe(index));
    notifyFoe(fight, index, 'fatalChain');
  }
  notify(fight, 'fatalChain');
}
