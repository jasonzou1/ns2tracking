/**
 * 预估预兆没解掉会受到多少伤害。
 *
 * 倍数以敌人的一次普攻为 1 倍，所以拿这场战斗里实际挨过的普攻去乘。
 * 自己挨过的预兆更准，直接用当时的伤害。两种数字记的都是减伤之前的，再按现在身上的无敌、减伤折算。
 */
import { readProtection, resist } from './protection.js';
import { statusesOf } from './status-names.js';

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
 * @property {string[]} shields     身上派得上用场的状态，例如「無敵」；援护写的是谁在挡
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

/* ---------- 身上的无敌、减伤、援护 ---------- */

const NO_SHIELD = { rate: 1, cap: Infinity, free: 0 };
/** 按当前或最大 HP 算的伤害、没写属性的固定伤害，减伤没有用。 */
const isReducible = ({ times, amount, element }) => times !== undefined || (amount !== undefined && element > 0);

const protectionsOf = (member, names) => statusesOf(member, names).flatMap((status) => readProtection(status) ?? []);

/** 每个人身上能挡伤害的状态。`names` 是状态字典，为 null 表示不看（算以后的预兆时，现在的状态早就没了）。 */
function shieldsIn(front, names) {
  const protections = new Map(front.map((member) => [member, names ? protectionsOf(member, names) : []]));
  return { protections, guardian: front.find((member) => protections.get(member).some(({ kind }) => kind === 'cover')) ?? null };
}
const noShields = (front) => ({ protections: new Map(front.map((member) => [member, []])), guardian: null });

/** 打全体的，只有写明「全体攻撃含む」的援护才管用。 */
function guardianAgainst({ target }, { protections, guardian }) {
  if (target !== 'all') return guardian;
  return guardian && protections.get(guardian).some(({ kind, coversAll }) => kind === 'cover' && coversAll) ? guardian : null;
}

/** 一份伤害里，这个人会挨到几下、每下剩多少。 */
function shielded(part, member, front, shields, attack) {
  const { rate, cap, free } = part.ko ? NO_SHIELD : resist(shields.protections.get(member), { ...attack, element: part.element ?? attack.element });
  // 有人援护时，大家的都由他来挨。
  const guardian = part.ko ? null : guardianAgainst(part, shields);
  const everyHit = part.target === 'all' ? front.length : part.count;
  const hits = guardian === null ? hitsTaken(part, front.length) : { average: 0, worst: 0, ...(member === guardian && { average: everyHit, worst: everyHit }) };
  return {
    average: Math.max(0, hits.average - free),
    worst: Math.max(0, hits.worst - free),
    soften: (perHit) => Math.min(isReducible(part) ? perHit * rate : perHit, cap),
  };
}

/** 派得上用场的状态叫什么。 */
function usefulShields(member, hurt, shields, attack) {
  const parts = hurt.length > 0 ? hurt : [{ target: 'all', times: 1 }];
  if (parts.some(({ ko }) => ko)) return [];
  const useful = shields.protections.get(member).filter((item) =>
    parts.some((part) => {
      const { rate, cap, free } = resist([item], { ...attack, element: part.element ?? attack.element });
      return free > 0 || cap < Infinity || (rate < 1 && isReducible(part));
    }),
  );
  const guardians = hurt.map((part) => guardianAgainst(part, shields)).filter((guardian) => guardian && guardian !== member);
  return [...new Set([...useful.map(({ name }) => name), ...guardians.map(({ name }) => `${name}援护`)])];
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
function estimateOn(member, hurt, front, shields, attack) {
  const normalHit = normalHitOn(member, front);
  const total = { expected: 0, worst: 0, guarded: 0, isComplete: hurt.length > 0 };
  for (const part of hurt) {
    const { average, worst, soften } = shielded(part, member, front, shields, attack);
    // 一下都挨不到的，伤害多高都没关系。
    const perHit = worst > 0 ? damagePerHit(part, member, normalHit) : 0;
    if (perHit === null) {
      total.isComplete = false;
      continue;
    }
    total.expected += soften(perHit) * average;
    total.worst += soften(perHit) * worst;
    total.guarded += soften(perHit) * worst * (isGuardable(part) ? GUARD_RATE : 1);
  }
  return total;
}

/** 以前挨过的伤害，按现在身上的状态折算。防御能挡多少按倍数里挡得住的比例算，没有资料就当作都挡得住。 */
function recordOn(member, hurt, front, shields, attack, taken) {
  const now = estimateOn(member, hurt, front, shields, attack);
  const plain = estimateOn(member, hurt, front, noShields(front), attack);
  const own = resist(shields.protections.get(member), attack);
  // 不知道是怎么打的，就只算减伤和「这回合都有效」的无敌、回避。
  const share = plain.worst > 0 ? now.worst / plain.worst : own.free === Infinity ? 0 : own.rate;
  const guardRate = plain.worst > 0 ? plain.guarded / plain.worst : hurt.every(isGuardable) ? GUARD_RATE : 1;
  const worst = Math.min(Math.max(...taken.map(({ max }) => max)) * share, own.cap);
  return { expected: Math.min(mean(taken.map(({ average }) => average)) * share, worst), worst, guarded: worst * guardRate, isComplete: true };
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
 * 挨到的伤害在减伤之前是多少，记录用。被封顶或者完全挡掉的看不出来，返回 null。
 * @param {import('./status-names.js').StatusNames} names
 */
export function rawDamage(member, value, element, names) {
  const { rate, cap } = resist(protectionsOf(member, names), { element });
  return rate > 0 && value < cap ? value / rate : null;
}

/**
 * @param {object} state
 * @param {object} omen
 * @param {'all'|number[]} omen.targets
 * @param {object[]} omen.hurt 多少伤害，写法见 notation.js；`element` 是属性编号，没写就是敌人的属性
 * @param {{average: number, max: number}[]} [omen.taken] 以前没解掉时受到的伤害
 * @param {number} [omen.element] 敌人的属性编号
 * @param {boolean} [omen.ignoresCut] 无视全属性减伤
 * @param {boolean} [omen.sureHit]    不能回避
 * @param {import('./status-names.js').StatusNames|null} [omen.names] 状态字典；不给就不看身上的状态
 * @returns {Threat}
 */
export function forecastHurt(state, { targets, hurt, taken = [], element = 0, ignoresCut = false, sureHit = false, names = null }) {
  const front = state.formation.map((index) => state.members[index]).filter((member) => member?.alive);
  const targeted = front.filter(({ index }) => targets === 'all' || targets.includes(state.formation.indexOf(index)));
  const attack = { element, ignoresCut, sureHit };
  const shields = shieldsIn(front, names);
  const members = targeted.map((member) => {
    const total = taken.length > 0 ? recordOn(member, hurt, front, shields, attack, taken) : estimateOn(member, hurt, front, shields, attack);
    const known = (value) => (total.isComplete ? Math.round(value) : null);
    return {
      index: member.index,
      name: member.name,
      hp: member.hp,
      expected: known(total.expected),
      worst: known(total.worst),
      guarded: known(total.guarded),
      guarding: member.guarding,
      shields: usefulShields(member, hurt, shields, attack),
      outcome: outcomeOf(member, total),
    };
  });
  return {
    basis: basisOf(hurt, taken, members),
    picksSome: targets === 'all' && hurt.some(({ target, count }) => target === 'single' && count < front.length),
    isKill: hurt.some(({ ko }) => ko),
    times: hurt.reduce((sum, { target, times = 0 }) => sum + (target === 'random' ? times / front.length : times), 0),
    members,
    // 已经摆好防御的人，防御能挡住就算安全。
    outcome: worstOutcome(members.map(({ outcome, guarding }) => (outcome === 'guard' && guarding ? 'safe' : outcome))),
  };
}
