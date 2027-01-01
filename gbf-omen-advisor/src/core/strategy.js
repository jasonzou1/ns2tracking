/**
 * 取舍：哪些预兆值得花技能解，哪些扛过去更划算，哪些技能要留给后面更要紧的预兆。
 */
import { isReady, projectState } from './battle-state.js';
import { conditionsOf, findOmen, priorityKey } from './guide.js';
import { forecastHurt } from './incoming.js';
import { LEVELS } from './levels.js';
import { effectsIn, readOmenComment } from './omen-comment.js';
import { isCancellable, SAVING_COST, sketch, solve } from './solver.js';
import { hpAtTurnStart } from './upcoming.js';

const isKey = (level) => LEVELS[level].rank >= LEVELS.should.rank;
const highest = (levels) => levels.reduce((a, b) => (LEVELS[b].rank > LEVELS[a].rank ? b : a));

/** 再往后变数太大，不为它留技能。 */
const HORIZON = 8;
/** 奥义槽两三回合就攒回来了，只有马上要用才需要按住。 */
const CHARGE_HORIZON = 2;

/* ---------- 重要程度 ---------- */

const DEADLY = /即死|戦闘不能|全滅|全灭|\binstant(?:ly)? (?:kill|death|ko)|\bknock(?:s|ed)? out\b/i;
/** 伤害不高也很麻烦的效果。 */
const CRIPPLING =
  /封印|不可|麻痺|麻痹|気絶|气绝|石化|睡眠|魅了|魅惑|恐怖|恐惧|氷牢|強圧|强压|(?:奥義|奥义)(?:ゲージ|槽)|(?:強化|强化)[^/]{0,8}(?:無効|消去|消除|解除)|\bseal|\bcan(?:'|no)t\b|\bunable\b|\bparaly|\bpetrif|\bcharge bar\b|\bremove\w* [^/]{0,12}buffs?\b/i;
/** 受到的伤害不到 HP 的一半，就算不疼。 */
const LIGHT_DAMAGE = 0.5;

/** 攻略里写了这些的，减伤或者回避挡不住。 */
const IGNORES_CUT = /无视全属性减伤/;
const SURE_HIT = /不能回避/;

/** 攻略里没有的预兆，按说明文字、说明里写的伤害和以前挨打的记录判断。 */
function levelFromExperience(comment, { basis, outcome, members, isKill }) {
  const effects = effectsIn(comment);
  if (isKill || DEADLY.test(effects)) return { level: 'must', source: 'text' };
  const source = { record: 'record', fixed: 'comment', estimate: 'comment' }[basis];
  if (!source) return { level: 'should', source: 'default' };
  if (outcome === 'down') return { level: 'must', source };
  if (members.some(({ hp, worst }) => worst >= hp * LIGHT_DAMAGE)) return { level: 'should', source };
  return CRIPPLING.test(effects) ? { level: 'should', source: 'effect' } : { level: 'optional', source };
}

/** 会受到多少伤害：游戏在说明里写了数字就用它的，难度变了也对得上；没写清楚才用攻略的。 */
function hurtOf(guide, comment) {
  const { hurt, isComplete } = readOmenComment(comment);
  if (!isComplete) return guide?.hurt ?? [];
  const isPiercing = guide?.hurt.some(({ pierce }) => pierce);
  return isPiercing ? hurt.map((part) => ({ ...part, pierce: true })) : hurt;
}

/**
 * 重要程度依次看：玩家自己的设置、攻略、以往的经验。
 * @param {object} context 见 advisor.js 的 Context
 * @param {object} omen
 * @param {import('../data/library.js').GuideOmen|null} omen.guide
 * @param {string} omen.name
 * @param {string} omen.comment
 * @param {object[]} omen.conditions
 * @param {'all'|number[]} omen.targets
 * @param {object[]} [omen.taken]
 * @param {number} omen.pos       哪个敌人的
 * @param {boolean} omen.isShown  正在显示的才看身上的无敌、减伤，以后的到时候早就没了
 */
function appraise({ state, priorities, statusNames = {} }, { guide, name, comment, conditions, targets, taken, pos, isShown }) {
  const hurt = hurtOf(guide, comment);
  const threat = forecastHurt(state, {
    targets,
    hurt,
    taken,
    element: state.bosses[pos]?.element,
    ignoresCut: IGNORES_CUT.test(guide?.effect ?? ''),
    // 普攻都躲不掉的敌人，特殊技多半也躲不掉。
    sureHit: SURE_HIT.test(guide?.effect ?? '') || Boolean(state.enemyTurns?.at(-1)?.sureHit),
    names: isShown ? statusNames : null,
  });
  const priority = priorityKey(guide, { name, conditions });
  if (Object.hasOwn(priorities, priority)) return { priority, hurt, threat, level: priorities[priority], source: 'player' };
  return { priority, hurt, threat, ...(guide?.level ? { level: guide.level, source: 'guide' } : levelFromExperience(comment, threat)) };
}

/**
 * @typedef {object} Assessment 正在显示的一个预兆，在 evaluateOmen 的结果之外再加上：
 * @property {string} zh               译名，攻略里没有就是空的
 * @property {import('../data/library.js').GuideOmen|null} guide
 * @property {string} priority         记住玩家设置用的键
 * @property {keyof LEVELS} level
 * @property {'player'|'guide'|'danger'|'record'|'comment'|'effect'|'text'|'default'} source 重要程度的依据
 * @property {object[]} hurt          不解掉会受到的伤害，写法见 notation.js
 * @property {import('./incoming.js').Threat} threat 没解掉会怎样
 * @property {number} turnsLeft        还可以分几回合解，1 表示这回合就要解完
 */

/** @returns {Assessment} */
export function assess(context, found, evaluated) {
  const { state, book } = context;
  const { omen, goals, key } = evaluated;
  const conditions = conditionsOf(evaluated);
  const match = findOmen(found, { ...omen, conditions, hpPercent: hpAtTurnStart(state, omen.pos), turn: omen.shownAt });
  const guide = match?.isTrusted ? match.guide : null;
  const record = book[state.bosses[omen.pos]?.enemyId]?.omens[key];
  // 同名的有好几种时，分不清以前挨的是哪一种，不如按倍数算。
  const taken = guide && !match.isUnique && guide.hurt.length > 0 ? [] : record?.taken;
  const appraisal = appraise(context, { ...omen, guide, conditions, taken, isShown: true });

  // 攻略说可以扛，但现在的 HP 防御也扛不住，还是解掉好。直接打倒的技能除外，那是攻略已经权衡过的。
  const { level, source, threat } = appraisal;
  const isDangerous = source !== 'player' && !isKey(level) && threat.outcome === 'down' && !threat.isKill;
  const pace = guide?.pace ?? Math.max(1, ...goals.map(({ turnLimit }) => turnLimit));
  return {
    ...evaluated,
    zh: match?.guide.zh ?? '',
    guide,
    ...appraisal,
    ...(isDangerous && { level: 'should', source: 'danger' }),
    turnsLeft: Math.max(1, pace - (state.turn - omen.shownAt)),
  };
}

/* ---------- 为之后的预兆留资源 ---------- */

/**
 * @typedef {object} UpcomingPlan 在 UpcomingOmen 之外再加上 appraise 的结果、所在那组的 turns 和 trigger，以及：
 * @property {'uncancellable'|'unknown'|'unmeasured'|'impossible'|'partial'|'ready'|null} verdict
 *   到时候解不解得掉，见 solver.js 的 sketch；partial 是几种可能的条件里有的解不掉，null 是没有算
 * @property {string[]} keys                 到时候要用的行动
 * @property {import('./solver.js').Candidate[]} keep 其中现在用掉就来不及转好的
 * @property {boolean} needsCharge           要靠现在攒着的奥义槽
 */

const usesCharge = ({ kind, source }) => kind === 'caCount' || kind === 'chainBurst' || source === 'ca';
const canRelease = ({ formation, members }) => formation.some((index) => members[index]?.alive && members[index].charge >= members[index].caCost);

function planOmen(context, { pos, turns, trigger }, omen, spent) {
  const { state } = context;
  const { guide, entry, variants } = omen;
  const appraisal = appraise(context, {
    pos,
    isShown: false,
    guide,
    name: entry?.name ?? guide.names[0],
    comment: entry?.comment ?? '',
    conditions: variants.flatMap(conditionsOf),
    targets: 'all',
    taken: guide?.hurt.length > 0 ? [] : entry?.taken,
  });
  const result = { ...omen, ...appraisal, turns, trigger, verdict: null, keys: [], keep: [], needsCharge: false };
  const solvable = variants.filter(isCancellable);
  if (solvable.length === 0) return { ...result, verdict: 'uncancellable' };
  if (!isKey(appraisal.level) || turns > HORIZON) return result;

  const sketchAll = (releaseNow) => {
    const future = { ...context, state: projectState(state, turns, { spent, releaseNow }) };
    return solvable.map((variant) => sketch(future, variant));
  };
  const plans = sketchAll(false);
  const isAll = (verdict) => plans.every((plan) => plan.verdict === verdict);
  const verdict = ['ready', 'impossible', 'unmeasured', 'unknown'].find(isAll) ?? 'partial';
  // 凑不够时奥义槽更要留着，所以只看现在放掉之后还凑不凑得齐。
  const isShortOnCharge = () => canRelease(state) && sketchAll(true).some((plan) => plan.verdict !== 'ready');
  const chosen = [...new Map(plans.flatMap((plan) => plan.chosen.map((candidate) => [candidate.key, candidate]))).values()];
  const isBackInTime = (key) => isReady(projectState(state, turns, { spent: new Map([[key, 0]]) }), key);
  return {
    ...result,
    verdict,
    keys: chosen.map(({ key }) => key),
    keep: chosen.filter(({ key }) => isReady(state, key) && !isBackInTime(key)),
    needsCharge: turns <= CHARGE_HORIZON && solvable.some((variant) => conditionsOf(variant).some(usesCharge)) && isShortOnCharge(),
  };
}

/**
 * 预先安排接下来的预兆，前面的先挑，后面的只能用剩下的和转好的。
 * @param {object} context
 * @param {import('./upcoming.js').UpcomingGroup[]} groups
 * @returns {(import('./upcoming.js').UpcomingGroup & {omens: UpcomingPlan[]})[]}
 */
export function planAhead(context, groups) {
  const spent = new Map();
  return groups.map((group) => {
    const omens = group.omens.map((omen) => planOmen(context, group, omen, spent));
    // 会随机来一个的，按其中最要紧的安排。
    const main = omens.find(({ level }) => level === highest(omens.map((omen) => omen.level)));
    for (const key of main.keys) spent.set(key, group.turns);
    return { ...group, omens };
  });
}

/* ---------- 这回合怎么办 ---------- */

/**
 * @typedef {object} Decision
 * @property {'solve'|'spread'|'endure'} action 解掉 / 分几回合解 / 扛过去
 * @property {import('./solver.js').Solution} solution endure 时是「还是想解」的方案，可能没有
 * @property {Assessment[]} targets   方案针对的预兆
 * @property {'expensive'|'reserved'|'level'} [reason] 为什么扛
 * @property {number} [pace]          分几回合解时，照这样打一共要几回合
 * @property {UpcomingPlan[]} rivals  扛或者省，是为了后面的哪些预兆
 * @property {UpcomingPlan|null} hold 要为它按住奥义
 */

/** 跨回合累计的条件，这回合只完成一份。`slowdown` 是比建议的节奏慢几倍。 */
const shareOf = ({ turnsLeft, goals, ...omen }, slowdown) => {
  const parts = turnsLeft > 1 ? turnsLeft * slowdown : 1;
  const split = (option) => ({ ...option, remaining: Math.ceil(option.remaining / parts) });
  return { ...omen, goals: goals.map((goal) => ({ ...goal, alternatives: goal.alternatives.map(split) })) };
};
/** 按建议的节奏推不动时，慢一点也比不推进好。 */
const SLOWDOWNS = [1, 2, 4];

const keysOf = (plans) => new Set(plans.flatMap(({ keep }) => keep.map(({ key }) => key)));

/**
 * @param {object} context
 * @param {Assessment[]} omens
 * @param {ReturnType<typeof planAhead>} ahead
 * @returns {Decision}
 */
export function decide(context, omens, ahead) {
  const open = omens.filter((omen) => isCancellable(omen) && !omen.met);
  if (open.length === 0) return { action: 'solve', solution: solve(context, omens), targets: omens, rivals: [], hold: null };

  // 同时出现好几个时，不为次要的花资源。
  const level = highest(open.map((omen) => omen.level));
  const targets = isKey(level) ? open.filter((omen) => isKey(omen.level)) : open;
  const { rank, budget } = LEVELS[level];

  const future = ahead.flatMap((group) => group.omens).filter((omen) => isKey(omen.level) && LEVELS[omen.level].rank >= rank);
  const rivals = future.filter((omen) => LEVELS[omen.level].rank > rank && omen.keep.length > 0);
  const reserved = keysOf(rivals);
  const saving = keysOf(future);
  const hold = future.find(({ needsCharge }) => needsCharge) ?? null;
  const attempt = (goal, options) => solve({ ...context, saving, reserved, holdCharge: hold !== null, ...options }, goal);
  const result = { targets, rivals: [], hold };

  const isSurvivable = targets.every(({ threat }) => threat.outcome === 'safe' || threat.outcome === 'guard');
  const limit = isSurvivable || !isKey(level) ? budget : Infinity;
  const priceOf = ({ keys, cost }) => cost - SAVING_COST * [...new Set(keys)].filter((key) => saving.has(key)).length;
  const isAffordable = ({ plan }, most = limit) => Boolean(plan) && priceOf(plan) <= most;

  // 能不动用留给后面的东西最好；不行先放开奥义，最后才放开技能。
  const thrifty = attempt(targets);
  if (thrifty.verdict === 'unknown') return { ...result, action: 'solve', solution: thrifty };
  const first = thrifty.plan || !hold ? thrifty : attempt(targets, { holdCharge: false });

  const turnsLeft = Math.max(...targets.map((omen) => omen.turnsLeft));
  if (isAffordable(first, turnsLeft > 1 ? LEVELS.should.budget : limit)) return { ...result, action: 'solve', solution: first };
  if (turnsLeft > 1) {
    for (const slowdown of SLOWDOWNS) {
      const share = attempt(targets.map((omen) => shareOf(omen, slowdown)));
      if (isAffordable(share)) return { ...result, action: 'spread', solution: share, pace: turnsLeft * slowdown };
    }
  }
  if (first.plan) return { ...result, action: 'endure', reason: 'expensive', solution: first };

  const full = reserved.size > 0 ? attempt(targets, { reserved: null, saving: new Set([...saving, ...reserved]), holdCharge: false }) : null;
  if (full?.plan) {
    const isWorthwhile = isKey(level) && !isSurvivable;
    return { ...result, action: isWorthwhile ? 'solve' : 'endure', reason: 'reserved', solution: full, rivals };
  }
  return { ...result, action: isKey(level) ? 'solve' : 'endure', reason: 'level', solution: first };
}
