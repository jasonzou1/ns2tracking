/**
 * 从玩家自己打出的结果里学习：每个技能、召唤石、每个角色的普攻和奥义实际能推进多少。
 * 只保留最近几次，换了队伍或敌人后会很快适应。
 */
import { measure } from './contribution.js';

/** 普攻和奥义多留几次，好从里面挑出和现在局面相近的；有「再攻击」时一回合就有好几次普攻。 */
const LIMITS = {
  skills: { samples: 5, entries: 200 },
  summons: { samples: 5, entries: 200 },
  attacks: { samples: 12, entries: 60 },
  cas: { samples: 8, entries: 60 },
};
const MAX_CHAIN_SAMPLES = 8;
/** 同一种伤害只差随机浮动，相差不到这个比例的几下合成一条来存。 */
const SAME_VALUE = 0.95;

/** 有一个增减益和当时不一样，记录的参考价值就打一次折；层数不同算半个；换了敌人再打一次折。 */
const STATUS_DISCOUNT = 0.8;
const LEVEL_DIFFERENCE = 0.5;
const ENEMY_DISCOUNT = 0.5;
const EPSILON = 1e-9;

/**
 * @typedef {import('./contribution.js').Contribution} Contribution
 *
 * @typedef {object} Situation 出手时的局面
 * @property {string} enemyId
 * @property {string[]} boss 敌人身上的增减益
 * @property {string[]} self 自己身上的增减益
 *
 * @typedef {Contribution & Situation & {swings: number}} AttackSample 一次出手；swings 是连击次数，奥义是 0
 *
 * @typedef {object} Learned
 * @property {Record<string, {samples: Contribution[], at: number}>} skills    以技能 id 为键
 * @property {Record<string, {samples: Contribution[], at: number}>} summons   以召唤石 id 为键
 * @property {Record<string, {samples: AttackSample[], at: number}>} attacks   以角色 id 为键，普攻
 * @property {Record<string, {samples: AttackSample[], at: number}>} cas       以角色 id 为键，奥义
 * @property {{samples: (Contribution & {count: number})[]}} chain 奥义连锁，count 是几个人一起放
 */

/** @returns {Learned} */
export function createLearned() {
  return { skills: {}, summons: {}, attacks: {}, cas: {}, chain: { samples: [] } };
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
const push = (samples, sample, limit) => [...samples, { ...sample, hits: compact(sample.hits) }].slice(-limit);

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
export function situationOf({ bosses }, member, target = bosses.findIndex(({ alive }) => alive)) {
  return { enemyId: bosses[target]?.enemyId ?? '', boss: bosses[target]?.statuses ?? [], self: member.statuses };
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

/** 把一次行动的结果记进 learned（原地修改）。 */
export function learn(learned, outcome, at) {
  const { action, used, tally, before } = outcome;
  if (used) record(learned, used.type === 'skill' ? 'skills' : 'summons', used.id, tally.total.toward(tally.total.mainTarget()), at);
  if (action !== 'attack') return;

  for (const [pos, { actions }] of tally.actors) {
    const index = before.formation[pos];
    if (!before.members[index]) continue;
    actions.forEach(({ isCharge, swings, dealt }, nth) => {
      const target = dealt.mainTarget();
      const sample = { ...dealt.toward(target), ...situationAt(outcome, index, target, nth), swings };
      record(learned, isCharge ? 'cas' : 'attacks', before.members[index].pid, sample, at);
    });
  }
  if (tally.chainBurst.shared.chainBurst > 0) {
    const sample = { ...tally.chainBurst.toward(tally.chainBurst.mainTarget()), count: tally.total.shared.caCount };
    learned.chain.samples = push(learned.chain.samples, sample, MAX_CHAIN_SAMPLES);
  }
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

/** 以前的版本没有记局面，那些记录就当作什么增减益都没有。 */
function relevance({ enemyId, boss = [], self = [] }, now) {
  return STATUS_DISCOUNT ** (differences(boss, now.boss) + differences(self, now.self)) * (enemyId === now.enemyId ? 1 : ENEMY_DISCOUNT);
}

/** 0.4.0 把一回合里的几次出手合在一起记，那样的记录会让预测翻倍，不能用。 */
export const samplesOf = (book, id) => (book[id]?.samples ?? []).filter(({ attackAction = 1 }) => attackAction <= 1);

/**
 * 取出一个角色的普攻或奥义记录，`weight` 是参考价值，局面和现在一模一样时是 1。
 * @param {Learned['attacks']} book
 * @param {string} id
 * @param {Situation} now
 */
export function recall(book, id, now) {
  return samplesOf(book, id).map((sample) => ({ ...sample, weight: relevance(sample, now) }));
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
