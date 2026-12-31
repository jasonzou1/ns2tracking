/**
 * 预估预兆没解掉会受到多少伤害。
 *
 * 攻略里的倍数以敌人的一次普攻为 1 倍，所以拿这场战斗里实际挨过的普攻去乘。
 * 自己挨过的预兆更准，直接用当时的伤害。
 */

/** 防御姿态大约只受一成伤害。固定伤害、按 HP 比例的伤害挡不住。 */
const GUARD_RATE = 0.1;
/** 随机多段伤害有人多挨有人少挨，「偏坏的情况」取平均再加两倍标准差。 */
const BAD_LUCK = 2;

/**
 * @typedef {'safe'|'guard'|'down'|'unknown'} Outcome 扛得住 / 防御才扛得住 / 防御也会倒下 / 算不出来
 *
 * @typedef {object} MemberThreat
 * @property {number} index    队伍下标
 * @property {string} name
 * @property {number} hp
 * @property {number|null} expected 平均会受到多少，null 表示算不出来
 * @property {number|null} worst    运气不好时会受到多少
 * @property {number|null} guarded  防御时最多受到多少
 * @property {boolean} guarding     已经在防御
 * @property {Outcome} outcome
 *
 * @typedef {object} Threat
 * @property {'record'|'fixed'|'estimate'|'unmeasured'|'unknown'} basis
 *   以前挨过 / 和普攻无关的固定伤害 / 按倍数估计 / 知道倍数但还没挨过普攻 / 没有资料
 * @property {boolean} picksSome    只会打中其中几个人
 * @property {boolean} isKill       本来就是直接打倒的技能，和伤害高低无关
 * @property {number} times         每人大约受到几倍，没有按倍数算的伤害时是 0
 * @property {MemberThreat[]} members
 * @property {Outcome} outcome      被点名的人里最坏的结果
 */

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** 敌人一次普攻打这个角色多少。自己没挨过就参考队友，都没有就是 null。 */
function normalHitOn(member, front) {
  if (member.normalHits.length > 0) return mean(member.normalHits);
  const others = front.filter(({ normalHits }) => normalHits.length > 0);
  return others.length > 0 ? mean(others.map(({ normalHits }) => mean(normalHits))) : null;
}

/** 一个角色会挨到几下：平均和运气不好时。只有随机多段需要算概率。 */
function hitsTaken({ target, count }, partySize) {
  if (target !== 'random') return { average: 1, worst: 1 };
  const chance = 1 / partySize;
  const average = count * chance;
  return { average, worst: Math.min(count, average + BAD_LUCK * Math.sqrt(average * (1 - chance))) };
}

const isGuardable = ({ times, pierce }) => times !== undefined && !pierce;

/** 每挨一下多少伤害；算不出来时返回 null。 */
function damagePerHit(part, member, normalHit) {
  if (part.exceptLeader && member.index === 0) return 0;
  if (part.times === 0) return 0;
  if (part.times !== undefined) return normalHit === null ? null : (part.target === 'random' ? part.times / part.count : part.times) * normalHit;
  if (part.amount !== undefined) return part.amount;
  if (part.maxHp !== undefined) return (member.hpMax * part.maxHp) / 100;
  return (member.hp * part.currentHp) / 100;
}

/** 把几份伤害加起来。`isComplete` 表示每一份都算得出来。 */
function estimateOn(member, hurt, front) {
  const normalHit = normalHitOn(member, front);
  const total = { expected: 0, worst: 0, guarded: 0, isComplete: hurt.length > 0 };
  for (const part of hurt) {
    const perHit = damagePerHit(part, member, normalHit);
    if (perHit === null) {
      total.isComplete = false;
      continue;
    }
    const { average, worst } = hitsTaken(part, front.length);
    total.expected += perHit * average;
    total.worst += perHit * worst;
    total.guarded += perHit * worst * (isGuardable(part) ? GUARD_RATE : 1);
  }
  return total;
}

/** 以前挨过的伤害。防御能挡多少按倍数里挡得住的比例算，没有资料就当作都挡得住。 */
function recordOn(estimate, hurt, taken) {
  const rate = estimate.worst > 0 ? estimate.guarded / estimate.worst : hurt.every(isGuardable) ? GUARD_RATE : 1;
  const worst = Math.max(...taken.map(({ max }) => max));
  return { expected: mean(taken.map(({ average }) => average)), worst, guarded: worst * rate, isComplete: true };
}

function outcomeOf(member, { worst, guarded, isComplete }) {
  if (guarded >= member.hp || (worst >= member.hp && !member.canGuard && !member.guarding)) return 'down';
  if (worst >= member.hp) return 'guard';
  return isComplete ? 'safe' : 'unknown';
}

function basisOf(hurt, taken, members) {
  if (taken.length > 0) return 'record';
  if (hurt.length === 0) return 'unknown';
  if (members.some(({ expected }) => expected === null)) return 'unmeasured';
  return hurt.every(({ times }) => times === undefined) ? 'fixed' : 'estimate';
}

const SEVERITY = ['safe', 'unknown', 'guard', 'down'];
const worstOutcome = (outcomes) => SEVERITY[Math.max(0, ...outcomes.map((outcome) => SEVERITY.indexOf(outcome)))];

/**
 * @param {object} state
 * @param {{targets: 'all'|number[], hurt: object[], taken?: {average: number, max: number}[]}} omen
 *   hurt 是攻略里的伤害（见 notation.js），taken 是以前没解掉时受到的伤害
 * @returns {Threat}
 */
export function forecastHurt(state, { targets, hurt, taken = [] }) {
  const front = state.formation.map((index) => state.members[index]).filter((member) => member?.alive);
  const targeted = front.filter(({ index }) => targets === 'all' || targets.includes(state.formation.indexOf(index)));
  const members = targeted.map((member) => {
    const estimate = estimateOn(member, hurt, front);
    const total = taken.length > 0 ? recordOn(estimate, hurt, taken) : estimate;
    const known = (value) => (total.isComplete ? Math.round(value) : null);
    return {
      index: member.index,
      name: member.name,
      hp: member.hp,
      expected: known(total.expected),
      worst: known(total.worst),
      guarded: known(total.guarded),
      guarding: member.guarding,
      outcome: outcomeOf(member, total),
    };
  });
  return {
    basis: basisOf(hurt, taken, members),
    picksSome: targets === 'all' && hurt.some(({ target }) => target === 'single'),
    isKill: hurt.some(({ ko }) => ko),
    times: hurt.reduce((sum, { target, times = 0 }) => sum + (target === 'random' ? times / front.length : times), 0),
    members,
    // 已经摆好防御的人，防御能挡住就算安全。
    outcome: worstOutcome(members.map(({ outcome, guarding }) => (outcome === 'guard' && guarding ? 'safe' : outcome))),
  };
}
