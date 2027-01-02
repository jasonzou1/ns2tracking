/**
 * 从玩家自己打出的结果里学习：每个技能、召唤石、每个角色的普攻和奥义实际能推进多少。
 * 只保留最近几次，换了队伍或敌人后会很快适应。
 */
import { measure } from './contribution.js';
import { chainCap, MAX_CHAIN } from './damage/formula.js';

/** 普攻和奥义多留几次，好从里面挑出和现在局面相近的；有「再攻击」时一回合就有好几次普攻。 */
const LIMITS = {
  skills: { samples: 5, entries: 200 },
  summons: { samples: 5, entries: 200 },
  attacks: { samples: 12, entries: 60 },
  cas: { samples: 8, entries: 60 },
  idle: { samples: 4, entries: 60 },
};
const MAX_CHAIN_SAMPLES = 8;
const MAX_AFTERMATHS = 6;
/** 记的东西变了就加 1，旧版本的见 upgrade.js。 */
export const LEARNED_VERSION = 2;
/** 同一种伤害只差随机浮动，相差不到这个比例的几下合成一条来存。 */
const SAME_VALUE = 0.95;

/** 有一个增减益和当时不一样，记录的参考价值就打一次折；层数不同算半个；换了敌人再打一次折。 */
const STATUS_DISCOUNT = 0.8;
const LEVEL_DIFFERENCE = 0.5;
const ENEMY_DISCOUNT = 0.5;
/** 换了一套武器盘，伤害可能差好几倍，只有没别的记录时才拿来参考。 */
const GRID_DISCOUNT = 0.1;
const EPSILON = 1e-9;

/**
 * @typedef {import('./contribution.js').Contribution} Contribution
 *
 * @typedef {object} Situation 出手时的局面
 * @property {string} enemyId
 * @property {string[]} boss 敌人身上的增减益
 * @property {string[]} self 自己身上的增减益
 * @property {string} [grid]  带的是哪套武器盘，见 battle-state.js 的 readGrid
 *
 * @typedef {object} Strike
 * @property {number} swings     连击次数，奥义是 0
 * @property {boolean} [repeated] 这次奥义之后，没有奥义槽又白送了一次
 * @property {boolean} [isRepeat] 这次就是白送的
 * @typedef {Contribution & Situation & Strike} AttackSample 一次出手
 *
 * @typedef {object} Learned
 * @property {number} version
 * @property {Record<string, {samples: Contribution[], at: number}>} skills    以技能 id 为键
 * @property {Record<string, {samples: Contribution[], at: number}>} summons   以召唤石 id 为键
 * @property {Record<string, {samples: AttackSample[], at: number}>} attacks   以角色 id 为键，普攻
 * @property {Record<string, {samples: AttackSample[], at: number}>} cas       以角色 id 为键，奥义
 * @property {{samples: (Contribution & {count: number})[]}} chain 奥义连锁，count 是一共几次奥义
 * @property {Record<string, {samples: {self: string[]}[], at: number}>} idle 以角色 id 为键：轮到攻击却没出手的时候，身上有什么状态
 * @property {{samples: {enemyId: string, damage: number}[]}} after 敌人行动之后才打出的伤害，每回合一份
 */

/** @returns {Learned} */
export function createLearned() {
  return { version: LEARNED_VERSION, skills: {}, summons: {}, attacks: {}, cas: {}, chain: { samples: [] }, idle: {}, after: { samples: [] } };
}

/** 一次普攻能有七八十下，数值相近的合成一条，`n` 是几下。是第几击、是不是顺带的，只在反推倍率时有用，不存。 */
function compact(hits) {
  const groups = [];
  for (const { value, source, element, plain, n = 1 } of [...hits].sort((a, b) => b.value - a.value)) {
    const group = groups.find((other) => other.source === source && other.element === element && value >= other.top * SAME_VALUE);
    if (group) {
      group.sum += value * n;
      group.n += n;
    } else {
      groups.push({ top: value, sum: value * n, n, source, element, plain });
    }
  }
  return groups.map(({ sum, n, source, element, plain }) => ({
    value: Math.round(sum / n),
    source,
    ...(element !== undefined && { element }),
    ...(plain && { plain }),
    ...(n > 1 && { n }),
  }));
}
const push = (samples, sample, limit) => [...samples, { ...sample, ...(sample.hits && { hits: compact(sample.hits) }) }].slice(-limit);

function record(learned, kind, id, sample, at) {
  if (!id) return;
  const book = learned[kind];
  const limits = LIMITS[kind];
  const known = Object.hasOwn(book, id) ? book[id].samples : [];
  book[id] = { samples: push(known, sample, limits.samples), at };

  const ids = Object.keys(book);
  if (ids.length > limits.entries) {
    const oldest = ids.reduce((a, b) => (book[a].at <= book[b].at ? a : b));
    delete book[oldest];
  }
}

/** 某个角色出手时的局面；不知道打的是谁时，当作第一个还活着的敌人。 */
export function situationOf({ bosses, grid }, member, target = bosses.findIndex(({ alive }) => alive)) {
  return { enemyId: bosses[target]?.enemyId ?? '', boss: bosses[target]?.statuses ?? [], self: member.statuses, ...(grid && { grid }) };
}

const baseOf = (status) => status.split('_', 1)[0];

/**
 * 一回合里第 `nth` 次出手（从 0 数）时的局面。
 * 第二次以后，「1 回」的增益已经被第一次用掉了，但接口要到回合结束才更新，所以只算回合结束时还在的。
 * @param {{before: object, after: object}} outcome
 * @param {number} index 队伍下标
 */
export function situationAt({ before, after }, index, target, nth) {
  const situation = situationOf(before, before.members[index], target);
  if (nth === 0) return situation;
  const left = new Set(after.members[index].statuses.map(baseOf));
  return { ...situation, self: situation.self.filter((status) => left.has(baseOf(status))) };
}

/** 奥义槽不够却又放了一次，就是前一次奥义附送的。 */
const isRepeat = (actions, nth, { caCost }) => nth > 0 && actions[nth].isCharge && actions[nth - 1].isCharge && (actions[nth].charge ?? caCost) < caCost;

function learnAttack(learned, outcome, at) {
  const { tally, before, after } = outcome;
  for (const [pos, { actions }] of tally.actors) {
    const index = before.formation[pos];
    const member = before.members[index];
    if (!member) continue;
    actions.forEach(({ isCharge, swings, dealt }, nth) => {
      const target = dealt.mainTarget();
      const isFollowed = nth + 1 < actions.length && isRepeat(actions, nth + 1, member);
      const sample = {
        ...dealt.toward(target),
        ...situationAt(outcome, index, target, nth),
        swings,
        ...(isFollowed && { repeated: true }),
        ...(isRepeat(actions, nth, member) && { isRepeat: true }),
      };
      record(learned, isCharge ? 'cas' : 'attacks', member.pid, sample, at);
    });
  }
  if (tally.chainBurst.shared.chainBurst > 0) {
    const sample = { ...tally.chainBurst.toward(tally.chainBurst.mainTarget()), count: tally.total.shared.caCount };
    learned.chain.samples = push(learned.chain.samples, sample, MAX_CHAIN_SAMPLES);
  }

  // 敌人行动了，说明这一轮攻击完整打完了，没有中途打倒敌人。
  if (!tally.hasEnemyTurn || after.ended) return;
  const acted = [...tally.actors].filter(([, { actions }]) => actions.length > 0).map(([pos]) => pos);
  before.formation.forEach((index, pos) => {
    const member = before.members[index];
    const isIdle = member?.alive && !member.guarding && acted.length > 0 && !acted.includes(pos);
    if (isIdle) record(learned, 'idle', member.pid, { self: member.statuses }, at);
  });
  const target = tally.aftermath.mainTarget();
  const damage = Math.round(measure({ kind: 'damage', source: 'any' }, tally.aftermath.toward(target)));
  learned.after.samples = push(learned.after.samples, { enemyId: before.bosses[target]?.enemyId ?? '', damage }, MAX_AFTERMATHS);
}

/** 把一次行动的结果记进 learned（原地修改）。 */
export function learn(learned, outcome, at) {
  const { action, used, tally } = outcome;
  if (used) record(learned, used.type === 'skill' ? 'skills' : 'summons', used.id, tally.total.toward(tally.total.mainTarget()), at);
  if (action === 'attack') learnAttack(learned, outcome, at);
}

/* ---------- 取用 ---------- */

/** 两组增减益有几个对不上。 */
export function differences(then, now) {
  const levels = (statuses) => new Map(statuses.map((status) => status.split('_', 2)));
  const [a, b] = [levels(then), levels(now)];
  return [...new Set([...a.keys(), ...b.keys()])].reduce((sum, id) => {
    if (a.has(id) !== b.has(id)) return sum + 1;
    return a.get(id) === b.get(id) ? sum : sum + LEVEL_DIFFERENCE;
  }, 0);
}

/** 有一边不知道带的是什么时，当作没换过。 */
export const isOtherGrid = ({ grid }, now) => Boolean(grid && now.grid && grid !== now.grid);

const relevance = (sample, now) =>
  STATUS_DISCOUNT ** (differences(sample.boss, now.boss) + differences(sample.self, now.self)) * (sample.enemyId === now.enemyId ? 1 : ENEMY_DISCOUNT) * (isOtherGrid(sample, now) ? GRID_DISCOUNT : 1);

export const samplesOf = (book, id) => book[id]?.samples ?? [];

/**
 * 取出一个角色的普攻或奥义记录，`weight` 是参考价值，局面和现在一模一样时是 1。
 * @param {Learned['attacks']} book
 * @param {string} id
 * @param {Situation} now
 */
export function recall(book, id, now) {
  return samplesOf(book, id).map((sample) => ({ ...sample, weight: relevance(sample, now) }));
}

/**
 * 一共放这么多次奥义时，连锁打过多少。4 次以上都一样；没见过这么多次的，拿最接近的按上限的比例换算。
 * @param {Learned['chain']} chain
 */
export function recallChain({ samples }, count) {
  const sizeOf = (sample) => Math.min(sample.count, MAX_CHAIN);
  const wanted = Math.min(count, MAX_CHAIN);
  const distance = (sample) => Math.abs(sizeOf(sample) - wanted);
  const nearest = Math.min(...samples.map(distance));
  return samples.filter((sample) => distance(sample) === nearest).map((sample) => {
    const ratio = chainCap(wanted) / chainCap(sizeOf(sample));
    return ratio === 1 ? sample : { ...sample, hits: sample.hits.map((hit) => ({ ...hit, value: hit.value * ratio })) };
  });
}

/** 敌人行动之后平均还会打出多少：被动、持续伤害、反击。没和这个敌人打过就是 0。 */
export function recallAfter({ samples }, enemyId) {
  const known = samples.filter((sample) => sample.enemyId === enemyId);
  return known.length > 0 ? average(known, ({ damage }) => damage) : 0;
}

/** 加权平均；没有 weight 的都算 1。 */
export function average(samples, valueOf) {
  let [sum, total] = [0, 0];
  for (const sample of samples) {
    const { weight = 1 } = sample;
    sum += valueOf(sample) * weight;
    total += weight;
  }
  return sum / total;
}

/**
 * 根据样本估计某个条件能被推进多少。
 * `safe` 取偏低的值（样本少时就是最小值），`average` 取平均。
 */
export function estimate(samples, condition, mode) {
  const valueOf = (sample) => measure(condition, sample);
  const mean = average(samples, valueOf);
  if (mode === 'average') return mean;

  const sorted = samples.map((sample) => ({ value: valueOf(sample), weight: sample.weight ?? 1 })).sort((a, b) => a.value - b.value);
  const quarter = sorted.reduce((sum, { weight }) => sum + weight, 0) / 4;
  let covered = 0;
  const low = sorted.find(({ weight }) => (covered += weight) >= quarter - EPSILON);
  return Math.min(mean, low.value);
}
