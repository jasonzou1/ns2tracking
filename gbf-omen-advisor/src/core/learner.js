/**
 * 从玩家自己打出的结果里学习：每个技能、召唤石、每个角色的普攻和奥义实际能推进多少。
 * 只保留最近几次，换了队伍或敌人后会很快适应。
 */
import { measure } from './contribution.js';

const MAX_SAMPLES = 5;
/** 下面两个上限让学习数据再怎么积累也装得进浏览器给的本地存储（10 MB）。 */
const MAX_HITS_PER_SAMPLE = 60;
const MAX_ENTRIES = 200;

/**
 * @typedef {import('./contribution.js').Contribution} Contribution
 * @typedef {object} Learned
 * @property {Record<string, {samples: Contribution[], at: number}>} skills   以技能 id 为键
 * @property {Record<string, {samples: Contribution[], at: number}>} summons  以召唤石 id 为键
 * @property {Record<string, {samples: Contribution[], at: number}>} attacks  以角色 id 为键，普攻
 * @property {Record<string, {samples: Contribution[], at: number}>} cas      以角色 id 为键，奥义
 * @property {{samples: Contribution[]}} chain 奥义连锁
 */

/** @returns {Learned} */
export function createLearned() {
  return { skills: {}, summons: {}, attacks: {}, cas: {}, chain: { samples: [] } };
}

function pushSample(entry, sample) {
  entry.samples = [...entry.samples, { ...sample, hits: sample.hits.slice(0, MAX_HITS_PER_SAMPLE) }].slice(-MAX_SAMPLES);
}

function record(book, id, sample, at) {
  if (!id) return;
  if (!Object.hasOwn(book, id)) book[id] = { samples: [], at };
  book[id].at = at;
  pushSample(book[id], sample);

  const ids = Object.keys(book);
  if (ids.length > MAX_ENTRIES) {
    const oldest = ids.reduce((a, b) => (book[a].at <= book[b].at ? a : b));
    delete book[oldest];
  }
}

/** 把一次行动的结果记进 learned（原地修改）。 */
export function learn(learned, outcome, at) {
  const { action, used, tally, actorPids } = outcome;
  if (used) {
    const book = used.type === 'skill' ? learned.skills : learned.summons;
    record(book, used.id, tally.total.toward(tally.total.mainTarget()), at);
  }
  if (action !== 'attack') return;

  for (const [pos, actor] of tally.actors) {
    const dealt = actor.dealt.toward(actor.dealt.mainTarget());
    if (actor.caCount > 0) record(learned.cas, actorPids.get(pos), dealt, at);
    else if (actor.swings > 0) record(learned.attacks, actorPids.get(pos), { ...dealt, swings: actor.swings }, at);
  }
  if (tally.chainBurst.shared.chainBurst > 0) {
    pushSample(learned.chain, tally.chainBurst.toward(tally.chainBurst.mainTarget()));
  }
}

/**
 * 根据样本估计某个条件能被推进多少。
 * `safe` 取偏低的值（样本少时就是最小值），`average` 取平均。
 */
export function estimate(samples, condition, mode) {
  const values = samples.map((sample) => measure(condition, sample)).sort((a, b) => a - b);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return mode === 'safe' ? Math.min(average, values[Math.floor((values.length - 1) / 4)]) : average;
}
