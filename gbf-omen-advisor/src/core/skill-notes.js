/**
 * 技能说明里「◆」后面的补充。大多带条件，例如「成就の慧矢が6の時、1ターンに連続2回まで使用可能」：
 * 条件说的是使用者身上的状态、HP 时，看他现在的样子就知道满不满足；「回避時に」「敵が特殊技を使用時」之类说不准。
 */
import { statusesOf } from './status-names.js';
import { nameKey } from './text.js';

/**
 * @typedef {object} SkillUser 使用者现在的样子，用来判断条件
 * @property {(name: string) => number|null} levelOf 身上某个状态有几层，没有是 0；没见过这个名字、说不准的是 null
 * @property {number|null} hpPercent
 */

/** 什么都不知道：还没进战斗，或者在推算几回合以后。 @type {SkillUser} */
export const ANYONE = { levelOf: () => null, hpPercent: null };

const keyOf = (name) => nameKey(name.replace(/Lv\.?\s*\d*$/i, ''));

/** 层数写在编号的下划线后面；没有下划线的五位编号是最后一位（`69616` 是 6 层）；再不然就看同样的有几个。 */
function levelIn({ id, count }) {
  const [base, level] = id.split('_');
  if (level !== undefined) return Number(level);
  return base.length >= 5 ? Math.max(count, Number(base.at(-1))) : count;
}

/**
 * @param {{statuses: string[], labels?: Record<string, string>, hp: number, hpMax: number}} member
 * @param {import('./status-names.js').StatusNames} [statusNames]
 * @returns {SkillUser}
 */
export function skillUserOf(member, statusNames = {}) {
  const isNamed = (key, name) => name.length >= key.length && keyOf(name) === key;
  const own = statusesOf(member, statusNames);
  const isKnown = (key) => [...Object.values(statusNames).map(({ name = '' }) => name), ...Object.values(member.labels ?? {})].some((name) => isNamed(key, name));
  return {
    levelOf(name) {
      const key = keyOf(name);
      const levels = own.filter((status) => isNamed(key, status.name)).map(levelIn);
      if (levels.length > 0) return Math.max(...levels);
      return key && isKnown(key) ? 0 : null;
    },
    hpPercent: member.hpMax > 0 ? (member.hp / member.hpMax) * 100 : null,
  };
}

/** 满足了才能用这个技能。能用就说明满足了，接口会直接说能不能用。 */
const REQUIREMENT = /(?:のみ|[時时])(?:才)?(?:に)?(?:使用|発動|发动)(?:可能|できる|不可)|(?<!再)使用不可|[仅只][^/]*(?:使用|发动)/;
/** 「まだ起動していない時のみ」：用了就开始，后面的「……中」说的是用了之后。 */
const NOT_YET = /(?:て|で)いない/;
const LEVEL = /^(.+?)が(\d+)(以上)?の(?:時|場合)(?:に|は)?/;
const HP = /^(?:自分の)?(?:残り)?HPが(\d+)%(以上|以下|未満)の(?:時|場合)(?:に|は)?/;
const SPENDING = /^(.+?)を(\d+)(?:つ|個)?消費して/;
const DURING = /^(.*?)(?:効果|效果|状態|状态)?(?:中|期间)(?:は|に|$)/;
const WHEN = /^(.+?)[時时](?:に|は|$)/;
/** 别的条件，都说不准。 */
const UNCERTAIN =
  /[時时](?:[:、,に]|追加|额外|$)|たびに|度に|毎に|毎ターン|ターン(?:開始|終了)|每次|每回合|回合结束|場合|场合|处于|状[態态][の的]|応じて|使用後|発動後|発動で|すると|消[耗费費]|\bwhen(?:ever)?\b|\bif\b/i;

const COMPARISONS = {
  以上: (actual, wanted) => actual >= wanted,
  以下: (actual, wanted) => actual <= wanted,
  未満: (actual, wanted) => actual < wanted,
  の: (actual, wanted) => actual === wanted,
};
/** 满不满足，不知道实际是多少时说不准。 */
const check = (actual, compare, wanted) => (actual === null ? null : compare(actual, wanted));

/** 分句开头写的条件满足没有，`rest` 是剩下的。 @returns {{holds: boolean|null, times?: number, rest: string}|null} 没有写条件时是 null */
function conditionOf(clause, { levelOf, hpPercent }, isOwn) {
  const after = ([matched]) => clause.slice(matched.length);

  const hp = HP.exec(clause);
  if (hp) return { holds: check(hpPercent, COMPARISONS[hp[2]], Number(hp[1])), rest: after(hp) };

  const leveled = LEVEL.exec(clause);
  if (leveled) {
    const [, name, wanted, orMore = 'の'] = leveled;
    return { holds: check(levelOf(name), COMPARISONS[orMore], Number(wanted)), rest: after(leveled) };
  }
  const spending = SPENDING.exec(clause);
  if (spending) {
    const [, name, price] = spending;
    const level = levelOf(name);
    return { holds: check(level, COMPARISONS.以上, Number(price)), times: Math.floor((level ?? 0) / price), rest: after(spending) };
  }
  const during = DURING.exec(clause);
  if (during) return { holds: isOwn(during[1]) || check(levelOf(during[1]), COMPARISONS.以上, 1), rest: after(during) };
  // 「剛毅果断時に」说的是状态，「回避時に」不是：见过叫这个名字的状态才算。
  const when = WHEN.exec(clause);
  if (when) return { holds: check(levelOf(when[1]), COMPARISONS.以上, 1), rest: after(when) };

  return UNCERTAIN.test(clause) ? { holds: null, rest: clause } : null;
}

/**
 * 一段补充里的每个分句现在算不算数。一个条件管到这段的末尾，或者下一个条件为止。
 * @param {string[]} clauses
 * @param {string} main 前面的正文；里面给了某个状态的话，「那个状态中」就是用了之后
 * @param {SkillUser} user
 * @returns {{clause: string, holds: boolean|null, times: number}[]}
 *   holds 是条件满足没有，null 是说不准；times 是攒着的层数够满足几次
 */
export function readNote(clauses, main, user) {
  let scope = { holds: true, times: 1 };
  let isStarting = false;
  return clauses.flatMap((clause) => {
    if (REQUIREMENT.test(clause)) {
      scope = { holds: true, times: 1 };
      isStarting ||= NOT_YET.test(clause);
      return [];
    }
    const condition = conditionOf(clause, user, (name) => isStarting || main.includes(name));
    if (!condition) return [{ clause, ...scope }];
    scope = { holds: condition.holds, times: condition.times ?? 1 };
    return condition.rest ? [{ clause: condition.rest, ...scope }] : [];
  });
}
