/**
 * 预兆：什么时候出现、解到哪了、解除之后怎样。
 *
 * 每走一步，把这一步的战果（books）记到预兆的进度和敌人其他要累计的东西上，然后清空重来。
 * 出现哪个预兆只在回合结束时决定；同时有几个满足条件，按 PRIORITY 挑。
 */
import { createContribution, measure } from '../../contribution.js';
import { inRange } from '../../guide.js';
import { phaseAt } from '../foes.js';
import { notify, notifyFoe } from './events.js';
import { bodyOf, foe, isLucky, livingFoes, openFrame, pick, pop, specOf } from './fight.js';
import { changeLevel, isInLevel, levelOf } from './levels.js';
import { attach, drop } from './statuses.js';
import { hasFlag, hpPercentOf, strengthOf } from './values.js';

/* ---------- 累计 ---------- */

/** 「几种不同的属性」要记住有哪几种，其他条件记一个数就够了。 @typedef {number|number[]} Tally */

/** @returns {Tally} */
const advance = (condition, tally, book) =>
  condition.kind === 'elements' ? [...new Set([...(tally || []), ...book.hits.map(({ element }) => element)])] : tally + measure(condition, book);
/** @param {Tally} tally */
export const amountOf = (tally) => (Array.isArray(tally) ? tally.length : tally);

/** 预兆现在要满足的条件。同一个预兆出现得多了，有的会要求加倍。 */
export const conditionsOf = (spec, { move, variant, times }) => (spec.moves[move].variants[variant] ?? []).map((condition) => ({ ...condition, need: condition.need * times }));

/** 敌人的 HP 第一次降到这些百分比以下。 */
function notifyHp(fight, index) {
  const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
  const now = Math.ceil(hpPercentOf(fight, foe(index)));
  if (now >= body.lowest) return;
  spec.rules.forEach(({ on, percents = [] }, i) => {
    if (on !== 'hp') return;
    for (const percent of percents) if (now <= percent && percent < body.lowest) fight.queue.push({ do: 'rule', foe: index, index: i });
  });
  body.lowest = now;
}

/** 把这一步的战果记到每个敌人头上。 */
export function credit(fight) {
  fight.books.forEach((book, index) => {
    const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
    fight.books[index] = createContribution();
    if (body.hp <= 0) return;
    spec.watches.forEach(({ condition }, i) => (body.tallies[i] = advance(condition, body.tallies[i], book)));
    spec.rules.forEach(({ on, each, watch }, i) => {
      if (on !== 'each') return;
      for (; amountOf(body.tallies[watch]) >= each.need; body.tallies[watch] = each.kind === 'elements' ? 0 : body.tallies[watch] - each.need) {
        fight.queue.push({ do: 'rule', foe: index, index: i });
      }
    });
    notifyHp(fight, index);

    const { omen } = body;
    if (!omen || omen.cancelled) return;
    const conditions = conditionsOf(spec, omen);
    omen.progress = conditions.map((condition, i) => advance(condition, omen.progress[i], book));
    if (conditions.length > 0 && conditions.every(({ need }, i) => amountOf(omen.progress[i]) >= need)) cancelOmen(fight, index);
  });
}

/* ---------- 结束 ---------- */

/** 预兆解掉了，或者已经发动：CT 清零，持续中的状态消失。 */
export function resolveOmen(fight, index, isCancelled) {
  const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
  const { move, isCt, progress } = body.omen;
  body.last = { move, isCancelled };
  body.history.push({ turn: fight.state.turn, move, isCancelled, progress: progress.map(amountOf) });
  if (!body.resolved.includes(move)) body.resolved.push(move);
  if (isCancelled && spec.moves[move].once) body.cleared.push(move);
  if (isCt || !spec.keepsCt) body.ct = 0;
  drop(fight, foe(index), ({ tied }) => tied);
}

/** @returns {boolean} 有没有预兆可以解 */
export function cancelOmen(fight, index) {
  const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
  const { omen } = body;
  if (!omen || omen.cancelled || conditionsOf(spec, omen).length === 0) return false;
  omen.cancelled = true;
  body.wasEarly ||= omen.isCt && fight.stage === 'command';
  resolveOmen(fight, index, true);
  pop(fight, foe(index), { kind: 'text', text: '预兆解除', tone: 'good' });
  notifyFoe(fight, index, 'cancelled', omen.move);
  notify(fight, 'omenCancelled');
  return true;
}

/* ---------- 出现 ---------- */

/** 数字大的优先：接着上一个来的 > HP 到了 > 其他特殊条件 > 固定回合 > CT 满。 */
const PRIORITY = { after: 5, hp: 4, dealt: 3, hurt: 3, level: 3, missed: 3, early: 3, past: 3, every: 2, turn: 2, ct: 1 };

/** CT 满要几格。 */
export function ctMaxOf(fight, index) {
  const who = foe(index);
  const { ct } = phaseAt(specOf(fight, who), hpPercentOf(fight, who));
  const extra = bodyOf(fight, who).statuses.filter(({ id }) => fight.setup.statuses[id].flags?.includes('longCt'));
  return ct === null ? null : ct + extra.reduce((sum, status) => sum + strengthOf(status), 0);
}

function meetsNeeds(fight, index, { level, status, without }) {
  const has = (id) => bodyOf(fight, foe(index)).statuses.some((other) => other.id === id);
  return (!level || isInLevel(fight, index, level)) && (!status || has(status)) && (!without || !has(without));
}

/** 这个时机到了没有。`turn` 是预兆要出现的那一回合。 */
function isDue(fight, index, trigger, move) {
  const { turn } = fight.state;
  const body = bodyOf(fight, foe(index));
  const { last, missed, hurt, wasEarly, tallies, fired } = body;
  const hp = hpPercentOf(fight, foe(index));
  switch (trigger.type) {
    case 'after':
      return last !== null && trigger.priors.includes(last.move) && !(trigger.missed && last.isCancelled);
    case 'hp':
      return trigger.percents.some((percent) => Math.ceil(hp) <= percent && percent < body.passed);
    case 'ct': {
      const max = ctMaxOf(fight, index);
      return max !== null && body.ct >= max && inRange(trigger, hp);
    }
    case 'every':
      return turn % trigger.turns === trigger.offset % trigger.turns && turn >= trigger.offset && inRange(trigger, hp);
    case 'turn':
      return turn === trigger.turn;
    case 'dealt':
      return !(trigger.once && fired[move]) && trigger.anyOf.some(({ need }, i) => amountOf(tallies[trigger.watches[i]]) >= need);
    case 'hurt':
      return hurt >= trigger.amount;
    case 'level': {
      const level = levelOf(fight, index, trigger.name);
      const isReached = trigger.at < 0 ? level <= trigger.at : level >= trigger.at;
      if (!isReached) body.reached = body.reached.filter((other) => other !== move);
      return isReached && !body.reached.includes(move);
    }
    case 'missed':
      return missed >= trigger.count;
    case 'early':
      return wasEarly && isLucky(fight, trigger.chance);
    case 'past':
      return turn > trigger.turn && inRange(trigger, hp);
    default:
      return false;
  }
}

/** HP 预兆只看现在所在的这一段：一口气跳过去的那些不会补上。 */
const thresholdOf = (fight, index, { percents }) => Math.min(...percents.filter((percent) => Math.ceil(hpPercentOf(fight, foe(index))) <= percent));

/** 现在有哪些预兆可以出现，只留最优先的。 */
function candidatesOf(fight, index) {
  const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
  const due = spec.moves.flatMap(({ when }, move) =>
    body.cleared.includes(move)
      ? []
      : when.flatMap((trigger) => {
          const needs = trigger.needs ?? {};
          if (!meetsNeeds(fight, index, needs) || !isDue(fight, index, trigger, move)) return [];
          return { move, trigger, priority: PRIORITY[trigger.type], skip: needs.skip ?? 0, threshold: trigger.type === 'hp' ? thresholdOf(fight, index, trigger) : 0 };
        }),
  );
  const top = Math.max(...due.map(({ priority }) => priority));
  const best = due.filter(({ priority }) => priority === top);
  const lowest = Math.min(...best.map(({ threshold }) => threshold));
  return best
    .filter(({ threshold }) => threshold === lowest)
    .filter(({ move, skip }) => {
      const skipped = body.skipped[move] ?? 0;
      if (skipped < skip) body.skipped[move] = skipped + 1;
      return skipped >= skip;
    });
}

/** 时机用掉了，免得下回合又满足。 */
function consume(fight, index, { move, trigger, threshold }) {
  const body = bodyOf(fight, foe(index));
  if (trigger.type === 'hp') body.passed = threshold;
  if (trigger.type === 'dealt') for (const watch of trigger.watches) body.tallies[watch] = 0;
  if (trigger.type === 'missed') body.missed = 0;
  if (trigger.type === 'level') {
    body.reached.push(move);
    if (trigger.resets) changeLevel(fight, index, trigger.name, { set: 0 });
  }
}

/** 让一个预兆出现。 */
export function showOmen(fight, index, move, isCt = false) {
  const [spec, body] = [specOf(fight, foe(index)), bodyOf(fight, foe(index))];
  const { name, variants, lasting, harderEvery = Infinity } = spec.moves[move];
  const seen = body.fired[move] ?? 0;
  const variant = Math.floor(fight.random() * Math.max(1, variants.length));
  body.fired[move] = seen + 1;
  body.omen = {
    move,
    variant,
    times: 1 + Math.floor(seen / harderEvery),
    progress: (variants[variant] ?? []).map(() => 0),
    cancelled: false,
    isCt,
    until: lasting ? fight.state.turn + lasting.turns - 1 : null,
  };
  // 旧战斗系统没有预兆，什么时候放特殊技是看不出来的，这里仍然告诉玩家。
  openFrame(fight, 'omen', `${spec.legacy ? '下一招' : '预兆'}：${name}`, foe(index));
  for (const status of lasting?.statuses ?? []) attach(fight, foe(index), { ...status, tied: true }, foe(index));
}

/** 决定下一回合出现什么预兆。 */
export function chooseOmens(fight) {
  for (const index of livingFoes(fight)) {
    const body = bodyOf(fight, foe(index));
    if (body.omen) continue;
    if (body.forced !== null) {
      showOmen(fight, index, body.forced);
      body.forced = null;
      continue;
    }
    // 恐惧的时候什么预兆都不会来，HP 到了的也要等它结束。
    if (hasFlag(fight, foe(index), 'noOmen')) continue;
    const candidates = candidatesOf(fight, index);
    if (candidates.length === 0) continue;
    const times = ({ move }) => body.fired[move] ?? 0;
    const fewest = Math.min(...candidates.map(times));
    const chosen = pick(fight, candidates.filter((candidate) => times(candidate) === fewest));
    consume(fight, index, chosen);
    showOmen(fight, index, chosen.move, chosen.trigger.type === 'ct');
  }
}

/** 持续好几回合的预兆，还没到最后一回合。 */
export const isHolding = ({ state }, omen) => omen.until !== null && state.turn < omen.until;

/** 回合结束时 CT 增加。预兆还在的时候不涨。 */
export function raiseCt(fight, index) {
  const who = foe(index);
  const body = bodyOf(fight, who);
  const max = ctMaxOf(fight, index);
  if (max === null || body.omen || hasFlag(fight, who, 'noCt')) return;
  body.ct = Math.min(max, body.ct + (hasFlag(fight, who, 'haste') ? 2 : 1));
}

/** 这回合里没做到某件事。 */
export const hasFailed = (fight, index, { when }, watch) => amountOf(bodyOf(fight, foe(index)).tallies[watch]) < when.unless.need;
