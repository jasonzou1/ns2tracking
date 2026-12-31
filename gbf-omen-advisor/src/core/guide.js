/**
 * 把战斗里实际看到的敌人和预兆，和策略库里的条目对上号。
 */
import { LIBRARY } from '../data/library.js';
import { nameKey } from './text.js';

/** 总 HP 相差不到这个倍数，就当作同一难度。 */
const SAME_DIFFICULTY = 1.5;
/** 太短的名字（ラー、Ra）容易误伤，只认完全一致。 */
const MIN_PARTIAL_LENGTH = 3;
/** 靠预兆名来认敌人时，太短的名字（雷撃）不算数。 */
const MIN_OMEN_NAME = 4;

/* ---------- 敌人 ---------- */

/** 名字有多吻合：完全一致最高，其次是越长越好的包含关系。 */
function nameScore(guideKeys, bossKeys) {
  const scores = guideKeys.flatMap((key) =>
    bossKeys.map((bossKey) => {
      if (bossKey === key) return 1000;
      return key.length >= MIN_PARTIAL_LENGTH && bossKey.includes(key) ? key.length : 0;
    }),
  );
  return Math.max(0, ...scores);
}

/** 和已知难度的总 HP 差几倍，不知道 HP 时当作一致。 */
function hpGap(guideBoss, hpMax) {
  if (!(hpMax > 0)) return 1;
  return Math.min(...guideBoss.hp.map((hp) => Math.max(hp / hpMax, hpMax / hp)));
}

/**
 * @param {{names: string[], hpMax: number}} boss
 * @param {string[]} omenNames 这个敌人出现过的预兆，名字对不上时靠它来认
 * @returns {{guide: import('../data/library.js').GuideBoss, sameDifficulty: boolean}|null}
 */
export function findBoss(boss, omenNames = []) {
  const closest = (candidates) =>
    candidates
      .map((guide) => ({ guide, gap: hpGap(guide, boss.hpMax) }))
      .sort((a, b) => a.gap - b.gap)
      .map(({ guide, gap }) => ({ guide, sameDifficulty: gap <= SAME_DIFFICULTY }))[0] ?? null;

  const bossKeys = boss.names.map(nameKey);
  const scored = LIBRARY.map((guide) => ({ guide, score: nameScore(guide.keys, bossKeys) })).filter(({ score }) => score > 0);
  if (scored.length > 0) {
    const best = Math.max(...scored.map(({ score }) => score));
    return closest(scored.filter(({ score }) => score === best).map(({ guide }) => guide));
  }

  const omenKeys = omenNames.map(nameKey).filter((key) => key.length >= MIN_OMEN_NAME);
  const found = closest(LIBRARY.filter((guide) => guide.omens.some(({ keys }) => keys.some((key) => omenKeys.includes(key)))));
  return found?.sameDifficulty ? found : null;
}

/* ---------- 预兆 ---------- */

const sameKind = (a, b) =>
  a.kind === b.kind &&
  (a.source ?? 'any') === (b.source ?? 'any') &&
  a.skillType === b.skillType &&
  (a.kind !== 'status' || a.statuses.some((id) => b.statuses.includes(id)));
const sameNeed = (a, b) => a.need === b.need && (a.threshold ?? 0) === (b.threshold ?? 0);

/** 条件有多吻合：0 完全不像，3 连数字都一样。 */
function conditionScore({ variants }, conditions) {
  if (variants.length === 0 || conditions.length === 0) return variants.length === conditions.length ? 3 : 0;
  return Math.max(
    ...variants.map((variant) => {
      const pairs = variant.map((expected) => conditions.find((condition) => sameKind(expected, condition)));
      const matched = pairs.filter(Boolean).length;
      if (matched < variant.length || matched < conditions.length) return matched > 0 ? 1 : 0;
      return pairs.every((condition, i) => sameNeed(condition, variant[i])) ? 3 : 2;
    }),
  );
}

export const inRange = ({ from, to }, hpPercent) => Math.ceil(hpPercent) <= from && Math.ceil(hpPercent) >= to;

/** 某个时机和实际出现的局面有多吻合，最高 1。 */
function momentScore(trigger, { isCtMax, hpPercent, turn }) {
  switch (trigger.type) {
    case 'turn':
      return trigger.turn === turn ? 1 : 0;
    case 'ct':
      return isCtMax && inRange(trigger, hpPercent) ? 1 : 0.2;
    case 'hp': {
      const passed = trigger.percents.filter((percent) => percent >= hpPercent);
      return !isCtMax && passed.length > 0 ? 1 - (Math.min(...passed) - hpPercent) / 100 : 0;
    }
    default:
      return 0.4;
  }
}

const triggerScore = ({ when }, moment) => Math.max(...when.map((trigger) => momentScore(trigger, moment)));

/** 预兆要求的条件，去掉「等几回合」和认不出的。同一条要求有几种达成方式时取第一种。 */
export function conditionsOf({ goals }) {
  return goals.flatMap(({ alternatives }) => {
    const usable = alternatives.find(({ condition }) => condition.kind !== 'unknown' && condition.kind !== 'wait');
    return usable ? { ...usable.condition, need: usable.total } : [];
  });
}

/**
 * @typedef {object} OmenMatch
 * @property {import('../data/library.js').GuideOmen} guide
 * @property {boolean} isTrusted  条件也对得上，或者就是同一难度：取舍和伤害倍数可以照用；否则只借用译名
 * @property {boolean} isUnique   这个敌人只有一条预兆叫这个名字
 */

/**
 * 同名的预兆可能有好几条（不同 HP、不同条件），挑条件和时机都最像的一条。
 * 名字对不上时，只有条件一模一样、而且只有一条符合才算找到。
 * @param {ReturnType<typeof findBoss>} found
 * @param {{name: string, isCtMax: boolean, conditions: object[], hpPercent: number, turn?: number}} omen turn 是出现的回合
 * @returns {OmenMatch|null}
 */
export function findOmen(found, omen) {
  if (!found) return null;
  const { omens } = found.guide;
  const key = nameKey(omen.name);
  const named = omens.filter(({ keys }) => keys.includes(key));
  if (named.length > 0) {
    const score = (candidate) => conditionScore(candidate, omen.conditions) + triggerScore(candidate, omen);
    const guide = named.reduce((best, candidate) => (score(candidate) > score(best) ? candidate : best));
    return { guide, isTrusted: found.sameDifficulty || conditionScore(guide, omen.conditions) >= 2, isUnique: named.length === 1 };
  }
  if (omen.conditions.length === 0) return null;
  const alike = omens.filter((candidate) => conditionScore(candidate, omen.conditions) === 3 && triggerScore(candidate, omen) > 0.5);
  return alike.length === 1 ? { guide: alike[0], isTrusted: true, isUnique: true } : null;
}

/* ---------- 玩家的取舍设置 ---------- */

const signature = (conditions) =>
  conditions
    .map(({ kind, source = 'any', skillType }) => [kind, source === 'any' ? '' : source, skillType ?? ''].filter(Boolean).join(':'))
    .sort()
    .join('+');

/** 记住玩家对某个预兆的取舍时用的键。不含次数，所以 9 / 12 / 15 次这种一套的共用一个设置。 */
export function priorityKey(guideOmen, { name, conditions }) {
  return guideOmen
    ? `${guideOmen.keys[0]}|${guideOmen.variants.map(signature).join('/')}`
    : `${nameKey(name)}|${signature(conditions)}`;
}
