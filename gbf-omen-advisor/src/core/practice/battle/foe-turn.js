/**
 * 敌人的行动：没解掉的预兆发动特殊技，其他时候普攻。
 */
import { comboOdds, countSwings } from '../../damage/calculator.js';
import { phaseAt } from '../foes.js';
import { notify, notifyFoe } from './events.js';
import { ally, backline, bodyOf, foe, frontline, isLucky, openFrame, pop, specOf } from './fight.js';
import { isInLevel, levelOf } from './levels.js';
import { isHolding, resolveOmen } from './omens.js';
import { runEffects } from './run-effects.js';
import { clear } from './statuses.js';
import { attackPower, guardianOf, hurtAlly, knockDown, pickTarget, whiffs } from './suffer.js';
import { changeOf, findFlag, hasFlag, hpMaxOf, hpPercentOf, statusesOn, strengthOf } from './values.js';

/** 随机多段时，一下的倍数是总数除以次数。 */
const timesPerHit = ({ target, times, count = 1 }) => (target === 'random' ? times / count : times);

/** 一份伤害打在这个人身上是多少。 */
function amountOn(fight, index, unit, part, power) {
  const who = ally(unit);
  const { amount, maxHp, currentHp, perLevel, perDebuff } = part;
  if (part.times !== undefined) return { amount: power * timesPerHit(part) };
  const fixed = amount ?? (maxHp === undefined ? (bodyOf(fight, who).hp * currentHp) / 100 : (hpMaxOf(fight, who) * maxHp) / 100);
  const rate = (perLevel ? levelOf(fight, index, perLevel) : 1) * (perDebuff ? statusesOn(fight, who, 'bad').length : 1);
  return { amount: fixed * rate, isFixed: true };
}

/** 这份伤害依次打中谁。 */
function targetsOf(fight, part, { everyone, aim }) {
  const units = [...frontline(fight), ...(everyone ? backline(fight) : [])].filter((unit) => !(part.exceptLeader && fight.setup.units[unit].leader));
  if (part.target === 'all') return units;
  if (part.target === 'random') return Array.from({ length: part.count }, () => null);
  const left = [...units];
  const chosen = Array.from({ length: Math.min(part.count ?? 1, units.length) }, () => {
    const unit = pickTarget(fight, left, aim);
    left.splice(left.indexOf(unit), 1);
    return unit;
  });
  return chosen.flatMap((unit) => Array(part.hits ?? 1).fill(unit));
}

/**
 * 按攻略写的倍数打我方。
 * @param {object[]} hurt 见 notation.js
 * @param {object} strike 见 omen-text.js
 * @returns {Map<number, number>} 被打中的队员 → 挨了几下
 */
function strikeParty(fight, index, hurt, strike) {
  const struck = new Map();
  const { element } = specOf(fight, foe(index));
  const power = attackPower(fight, index) * (strike.isSpecial ? Math.max(0, 1 + changeOf(fight, foe(index), 'special') / 100) : 1);
  for (const part of hurt) {
    if (part.times === 0 || !(part.needs ?? []).every((level) => isInLevel(fight, index, level))) continue;
    for (const chosen of targetsOf(fight, part, strike)) {
      const front = frontline(fight);
      if (front.length === 0) return struck;
      const isSingle = part.target !== 'all';
      // 随机多段每一下都重新挑人，挨到一半倒下的不会再挨。
      const unit = chosen ?? pickTarget(fight, front, strike.aim);
      if (bodyOf(fight, ally(unit)).hp <= 0) continue;
      if (part.ko) {
        knockDown(fight, unit, { noRevive: true });
        continue;
      }
      // 「命中下降」对特殊技也有用，打每个人都各掷一次。
      if (strike.isSpecial && whiffs(fight, foe(index), 'specialMiss')) {
        pop(fight, ally(unit), { kind: 'text', text: 'MISS' });
        continue;
      }
      const victim = guardianOf(fight, unit, isSingle);
      const hit = { ...strike, ...amountOn(fight, index, victim, part, power), from: index, element, isSingle, pierce: part.pierce };
      if (hurtAlly(fight, victim, hit)) struck.set(victim, (struck.get(victim) ?? 0) + 1);
    }
  }
  notify(fight, 'damaged', frontline(fight).filter((unit) => struck.has(unit)));
  return struck;
}

function normalAttack(fight, index) {
  const who = foe(index);
  const { normal } = phaseAt(specOf(fight, who), hpPercentOf(fight, who));
  if (!normal) return;
  if (hasFlag(fight, who, 'noNormal')) {
    openFrame(fight, 'foeAttack', '不能普攻', who);
    return;
  }
  const { target, hits, da, ta } = normal;
  const swings = countSwings(fight.random(), comboOdds(Math.max(0, da + changeOf(fight, who, 'da')), Math.max(0, ta + changeOf(fight, who, 'ta'))));
  openFrame(fight, 'foeAttack', ['普攻', '二连击', '三连击'][swings - 1], who, swings);
  for (let i = 0; i < swings; i += 1) {
    if (whiffs(fight, who)) {
      pop(fight, who, { kind: 'text', text: 'MISS' });
      continue;
    }
    const part = target === 'random' ? { target, count: hits, times: hits } : { target, hits, times: 1 };
    const struck = strikeParty(fight, index, [part], {});
    if (hasFlag(fight, who, 'strips')) for (const unit of struck.keys()) clear(fight, ally(unit), 'good', 1);
  }
}

/** 预兆没解掉就到了发动的时候：CT 清零，预兆消失。 */
function spendOmen(fight, index) {
  resolveOmen(fight, index, false);
  bodyOf(fight, foe(index)).omen = null;
}

function special(fight, index) {
  const who = foe(index);
  const { omen } = bodyOf(fight, who);
  const move = specOf(fight, who).moves[omen.move];
  spendOmen(fight, index);
  if (omen.isCt) bodyOf(fight, who).missed += 1;
  strike(fight, index, move);
  notifyFoe(fight, index, 'special', omen.move);
  // 「没解掉」平时只算 CT 预兆，规则写明了是哪个预兆的，HP 触发的也算。
  notifyFoe(fight, index, 'missed', omen.move, omen.isCt);
  notify(fight, 'foeSpecial');
}

/** 发动一个特殊技。开场就发动的那些也从这里走。 */
export function strike(fight, index, move) {
  openFrame(fight, 'special', move.name, foe(index), specOf(fight, foe(index)).moves.indexOf(move));
  const struck = strikeParty(fight, index, move.hurt, { ...move.strike, isSpecial: true });
  runEffects(fight, foe(index), move.effects, { struck });
  if (move.strike.alsoAttacks) normalAttack(fight, index);
}

/** 敌人这回合的行动。预兆解掉之后改成普攻，这一点是假设，攻略没有写明。 */
export function actFoe(fight, index) {
  const who = foe(index);
  const stun = findFlag(fight, who, 'stunned') ?? findFlag(fight, who, 'noAttack');
  if (stun) {
    openFrame(fight, 'foeAttack', `${fight.setup.statuses[stun.id].label}，不能行动`, who);
    return;
  }
  const { omen } = bodyOf(fight, who);
  const isPending = omen && !omen.cancelled;
  const isReady = isPending && !isHolding(fight, omen) && !hasFlag(fight, who, 'noSpecial');
  const doubt = findFlag(fight, who, 'hesitates');
  if (doubt && isLucky(fight, strengthOf(doubt))) {
    openFrame(fight, 'foeAttack', `${fight.setup.statuses[doubt.id].label}，没有行动`, who);
    // 该放的特殊技没放出来，CT 也清空。
    if (isReady) spendOmen(fight, index);
    return;
  }
  if (isReady) {
    special(fight, index);
    return;
  }
  // 不能放特殊技时，不持续的预兆先留着，这回合改成普攻。
  const { name, lasting } = isPending ? specOf(fight, who).moves[omen.move] : {};
  if (lasting && !lasting.attacks) openFrame(fight, 'foeAttack', `「${name}」持续中`, who);
  else normalAttack(fight, index);
}
