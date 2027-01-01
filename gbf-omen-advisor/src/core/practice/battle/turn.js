/**
 * 按下「攻击」之后的一整个回合：我方从左到右出手 → 奥义连锁 → 敌人行动 → 回合结束 → 决定下一个预兆。
 */
import { ALL } from '../effects.js';
import { chainBurst, startRecast, takeTurn } from './allies.js';
import { drainFoe } from './deal.js';
import { notify, notifyFoe, resetTurnLimits } from './events.js';
import { actFoe } from './foe-turn.js';
import { ally, backline, bodyOf, foe, frontline, livingFoes, openFrame, pop, specOf } from './fight.js';
import { fillCharge, gainCharge } from './gauges.js';
import { chooseOmens, isHolding, raiseCt } from './omens.js';
import { heal, runEffects } from './run-effects.js';
import { settle } from './settle.js';
import { clear, drop, tick } from './statuses.js';
import { absorb, knockDown, loseHp } from './suffer.js';
import { hasFlag, hpMaxOf, strengthOf } from './values.js';

/** 「活性」在 HP 已满时改为增加的奥义槽。 */
const VIGOR_CHARGE = 10;

/** 前排有空位时由后备补上。 */
export function fillFront(fight) {
  fight.state.front = fight.state.front.map((index) => {
    if (index !== null && bodyOf(fight, ally(index)).hp > 0) return index;
    const waiting = backline(fight);
    const [next] = waiting;
    if (next === undefined) return index;
    // 先占住位置，下一个空位才不会又挑到同一个人。
    fight.state.front[fight.state.front.indexOf(index)] = next;
    pop(fight, ally(next), { kind: 'text', text: '上场', tone: 'good' });
    return next;
  });
}

/** 掉血弱体的伤害。「死之恩惠」把它变成回复，回复量的增减和「不能回复」都不影响。 */
function bleed(fight, who, amount, label) {
  const body = bodyOf(fight, who);
  if (who.side === 'foe') {
    drainFoe(fight, who.index, amount);
    pop(fight, who, { kind: 'damage', value: amount, note: label });
  } else if (hasFlag(fight, who, 'graced')) {
    const value = Math.floor(amount);
    body.hp = Math.min(hpMaxOf(fight, who), body.hp + value);
    pop(fight, who, { kind: 'heal', value });
    return;
  } else {
    const left = absorb(fight, who.index, amount);
    if (left > 0) loseHp(fight, who.index, left, { note: label });
  }
  drop(fight, who, ({ id }) => fight.setup.statuses[id].flags?.includes('asleep'));
}

/** 每回合结束时掉血、回复、奥义槽增减。 */
function perTurn(fight, who) {
  for (const status of [...bodyOf(fight, who).statuses]) {
    const { perTurn: kind, label } = fight.setup.statuses[status.id];
    const value = strengthOf(status);
    if (!kind || bodyOf(fight, who).hp <= 0) continue;
    if (kind === 'damage') bleed(fight, who, who.side === 'foe' ? value : (hpMaxOf(fight, who) * value) / 100, label);
    else if (kind === 'loss') bleed(fight, who, value, label);
    else if (who.side === 'foe') continue;
    // 写明了最大 HP 的百分之几时，数值是上限。
    else if (kind === 'heal') heal(fight, who, status.percent ? Math.min(value, (hpMaxOf(fight, who) * status.percent) / 100) : value);
    else if (kind === 'charge') gainCharge(fight, who.index, value);
    else if (kind === 'fill') fillCharge(fight, who.index, value);
    else if (bodyOf(fight, who).hp < hpMaxOf(fight, who) && !hasFlag(fight, who, 'noHeal')) heal(fight, who, value);
    else gainCharge(fight, who.index, VIGOR_CHARGE);
  }
  // 先掉血，再净化：这个顺序说明里没有写。
  if (hasFlag(fight, who, 'purges')) clear(fight, who, 'bad', ALL);
}

/** 状态少一回合；「绝命」到期就倒下。 */
function expire(fight, who) {
  const ended = tick(fight, who);
  const isDoomed = ended.some(({ id }) => fight.setup.statuses[id].flags?.includes('doomed'));
  if (isDoomed && who.side === 'ally') knockDown(fight, who.index);
}

/** 从「接下来每回合……」这类效果里，执行这一回合的份。 */
function runRepeats(fight) {
  const { state } = fight;
  const due = state.repeats;
  state.repeats = due.flatMap(({ turns, ...rest }) => (turns === null ? { turns, ...rest } : turns > 1 ? { turns: turns - 1, ...rest } : []));
  for (const { by, effects, from } of due) if (bodyOf(fight, by).hp > 0) runEffects(fight, by, effects, { from });
}

/** 其他玩家这回合打掉的 HP。 */
function helpFromOthers(fight) {
  const { othersDamage } = fight.setup.options;
  if (!othersDamage) return;
  for (const index of livingFoes(fight)) {
    const value = Math.round((specOf(fight, foe(index)).hp * othersDamage) / 100);
    drainFoe(fight, index, value);
    pop(fight, foe(index), { kind: 'damage', value, note: '其他玩家' });
  }
}

const isOver = (fight) => livingFoes(fight).length === 0 || (frontline(fight).length === 0 && backline(fight).length === 0);

/** 分出胜负了没有。 */
export function judge(fight) {
  const { state } = fight;
  if (state.phase !== 'command' || !isOver(fight)) return;
  state.phase = livingFoes(fight).length === 0 ? 'won' : 'lost';
  openFrame(fight, 'result', state.phase === 'won' ? '胜利' : '全灭');
}

function endTurn(fight) {
  const { state, setup } = fight;
  fight.stage = 'end';
  openFrame(fight, 'turnEnd', `第 ${state.turn} 回合结束`);
  fillFront(fight);
  // CT 先涨，再算状态到期：这回合才附加的恐惧能挡住这一次。
  for (const index of livingFoes(fight)) {
    const body = bodyOf(fight, foe(index));
    if (body.omen?.cancelled) body.omen = null;
    raiseCt(fight, index);
  }

  const team = [...frontline(fight), ...backline(fight)].map(ally);
  for (const who of [...team, ...livingFoes(fight).map(foe)]) {
    perTurn(fight, who);
    if (bodyOf(fight, who).hp > 0) expire(fight, who);
  }
  runRepeats(fight);
  for (const index of livingFoes(fight)) {
    const { omen } = bodyOf(fight, foe(index));
    if (omen && !omen.cancelled && isHolding(fight, omen)) runEffects(fight, foe(index), specOf(fight, foe(index)).moves[omen.move].lasting.each);
  }
  notify(fight, 'turnEnd');
  for (const index of livingFoes(fight)) notifyFoe(fight, index, 'turnEnd');
  settle(fight);
  helpFromOthers(fight);
  settle(fight);

  state.units.forEach((body, unit) => {
    // 能再用一次却没有再用的技能，这时才进入间隔。
    for (const index of body.reused) if (body.recasts[index] === 0) startRecast(fight, unit, index);
    body.recasts = body.recasts.map((turns) => Math.max(0, turns - 1));
    body.guarding = false;
  });
  for (const summon of state.summons) summon.recast = Math.max(0, summon.recast - 1);
  state.hasSummoned = false;
  fillFront(fight);
  if (isOver(fight)) return;

  state.turn += 1;
  chooseOmens(fight);
  state.units.forEach((body, index) => {
    resetTurnLimits(fight, ally(index));
    Object.assign(body, { isHurt: false, hasActed: false, reused: [] });
  });
  state.foes.forEach((body, index) => {
    resetTurnLimits(fight, foe(index));
    Object.assign(body, { last: null, hurt: 0, wasEarly: false });
    setup.foes[index].watches.forEach(({ perTurn: isPerTurn }, i) => {
      if (isPerTurn) body.tallies[i] = 0;
    });
  });
  fight.stage = 'command';
  notify(fight, 'turnStart');
  settle(fight);
  fillFront(fight);
}

export function attackTurn(fight) {
  fight.stage = 'attack';
  for (const unit of frontline(fight)) {
    if (livingFoes(fight).length === 0) break;
    if (bodyOf(fight, ally(unit)).hp > 0) takeTurn(fight, unit);
    settle(fight);
  }
  chainBurst(fight);
  settle(fight);
  if (isOver(fight)) return;

  fight.stage = 'foe';
  for (const index of livingFoes(fight)) {
    if (frontline(fight).length > 0 && bodyOf(fight, foe(index)).hp > 0) actFoe(fight, index);
    settle(fight);
  }
  endTurn(fight);
}
