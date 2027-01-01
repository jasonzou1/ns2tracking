/**
 * 一个人现在出手有什么特别的：不能动、不能普攻、奥义会白送一次、奥义槽涨得比平常快。
 *
 * 接口不会直说，只能看身上的状态：名字和说明里写着的直接认；没写的看以前的记录，
 * 总是带着某个状态时才那样，就当作是它造成的。
 */
import { chargeRate } from './charge.js';
import { statusesOf } from './status-names.js';

/** 动不了的状态。「麻痺耐性UP」之类是挡它的，不算。说明里可能只是顺带提到，所以只看名字。 */
const HELPLESS = /麻痺|麻痹|石化|気絶|气绝|昏厥|睡眠|\bparaly|\bpetrif|\bstun|\bsleep|\basleep/i;
const WARDS = /耐性|無効|无效|免疫|\bresist|\bimmun|\bward/i;
const NO_ATTACK = /(?:通常攻撃|普通攻击|普攻)[^/]{0,6}(?:不可|できない|しない|行わない|无法|不能)|(?:无法|不能)[^/]{0,4}(?:普通攻击|普攻)|\b(?:can't|cannot|unable to) (?:use )?(?:normal )?attack/i;
/** 「奥義再発動(1回)」。编号都一样，名字没见过也认得出来。 */
const REPEAT_ID = '6410';
const REPEATS = /奥義(?:が|を)?(?:再発動|追加で発動|2回発動)|奥义(?:再次|再|追加)发动|\bcharge attack (?:activates|triggers) (?:twice|again)/i;

const baseOf = (status) => status.split('_', 1)[0];

const everySample = (book) => Object.values(book).flatMap(({ samples }) => samples);

/**
 * `yes` 里都有、`no` 里从没有过的状态。新的记录优先，早先的对不上就不管。
 * `no` 包括队友的：队友带着同一个状态照样普攻，那就不是它的缘故。
 */
function causesOf(yes, no) {
  const ruledOut = new Set(no.flatMap(({ self = [] }) => self.map(baseOf)));
  const suspects = yes.map(({ self = [] }) => new Set(self.map(baseOf).filter((id) => !ruledOut.has(id)))).reverse();
  return suspects.reduce((common, own) => {
    const both = new Set([...common].filter((id) => own.has(id)));
    return both.size > 0 ? both : common;
  }, suspects[0] ?? new Set());
}

/** 以前没出手的那几次是不是因为现在身上也有的状态。 */
function isIdling({ statuses, pid }, { idle = {}, attacks = {} }) {
  const samples = idle[pid]?.samples ?? [];
  if (samples.length === 0) return false;
  const causes = causesOf(samples, everySample(attacks));
  return statuses.some((status) => causes.has(baseOf(status)));
}

/** 是不是每次奥义都会白送一次。只见过一次的，要当时的状态现在都还在才算。 */
function isDoubling({ statuses, pid }, { cas = {} }) {
  const isPuzzling = ({ repeated, self = [] }) => repeated && !self.some((status) => baseOf(status) === REPEAT_ID);
  const repeated = (cas[pid]?.samples ?? []).filter(isPuzzling);
  if (repeated.length === 0) return false;
  const causes = [...causesOf(repeated, everySample(cas).filter((sample) => !sample.repeated && !sample.isRepeat))];
  const own = new Set(statuses.map(baseOf));
  return repeated.length > 1 ? causes.some((id) => own.has(id)) : causes.length > 0 && causes.every((id) => own.has(id));
}

/**
 * @typedef {object} Traits
 * @property {boolean} canAct     能不能出手
 * @property {boolean} canAttack  能不能普攻；不能的话就只放奥义
 * @property {number} repeats     这回合有几次奥义会白送一次：0、1，或者 Infinity（次次都送）
 * @property {number} chargeRate  奥义槽涨得多快，1 是平常的速度
 */

/**
 * @param {object} member 战斗状态里的一个角色
 * @param {{state?: {isLater?: boolean}, learned: import('./learner.js').Learned, statusNames?: import('./status-names.js').StatusNames}} context
 *   `isLater` 是推算几回合以后的局面，到时候现在这些状态多半没了
 * @returns {Traits}
 */
export function traitsOf(member, { state, learned, statusNames = {} }) {
  const traits = { canAct: true, canAttack: true, repeats: 0, chargeRate: chargeRate(member) };
  if (state?.isLater) return traits;
  const known = statusesOf(member, statusNames);
  const mentions = (words) => known.some(({ name, detail }) => words.test(name) || words.test(detail));
  return {
    ...traits,
    canAct: !known.some(({ name }) => HELPLESS.test(name) && !WARDS.test(name)),
    canAttack: !mentions(NO_ATTACK) && !isIdling(member, learned),
    repeats: isDoubling(member, learned) ? Infinity : member.statuses.some((status) => baseOf(status) === REPEAT_ID) || mentions(REPEATS) ? 1 : 0,
  };
}
