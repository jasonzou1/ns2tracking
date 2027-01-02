/**
 * 我方身上的增益是哪来的、还剩几回合。
 *
 * 接口里只有状态的编号，不说这些，所以用技能的时候自己记：跳出来的提示写着谁得到了什么，技能详情写着持续几回合。
 * 被动、奥义给的没有地方写，不知道就是不知道。
 */
import { toEntries } from './scenario.js';
import { namedStatuses } from './status-names.js';

/**
 * @typedef {object} Source 一份增益
 * @property {string} by          哪个技能、召唤石给的，它们的 id
 * @property {number} at          第几回合得到的
 * @property {number|null} turns  持续几回合，不知道、用掉为止的是 null
 * @property {number} count       一份里同样的编号有几个，见 battle-state.js 的 Gives
 * @property {number} times       这个技能一共给过几次，中间断过就重新数
 *
 * @typedef {object} Giver 刚用过的技能、召唤石
 * @property {string} id
 * @property {import('./battle-state.js').Gives[]} [gives]
 * @property {number|null} [turns]
 */

/**
 * 技能（或召唤石）本身给了谁什么。第二条 `ability` 开始是被动之类顺带触发的，不算。
 * @param {object[]} scenario
 * @returns {[number, string[]][]} 前排位置 → 状态的编号
 */
export function givenBy(scenario) {
  const given = [];
  let abilities = 0;
  for (const entry of scenario) {
    if (entry.cmd === 'ability' && (abilities += 1) > 1) break;
    if (entry.cmd !== 'message') continue;
    for (const [pos, messages] of toEntries(entry.data?.player)) given.push([pos, namedStatuses(messages).map(({ id }) => id)]);
  }
  return given;
}

/** 同一个技能再用一次是重新计时，不是再加一份。 */
function addSource(sources, source) {
  const at = sources.findIndex(({ by }) => by === source.by);
  return at < 0 ? [...sources, { ...source, times: 1 }] : sources.with(at, { ...source, times: sources[at].times + 1 });
}

/** 记下这次得到的（原地修改）。 @param {object} state @param {Giver|null} giver @param {ReturnType<typeof givenBy>} given */
export function receive(state, giver, given) {
  if (!giver) return;
  const { id: by, gives = [], turns = null } = giver;
  for (const [pos, ids] of given) {
    const member = state.members[state.formation[pos]];
    if (!member) continue;
    for (const id of new Set(ids)) {
      const known = gives.find((item) => item.id === id);
      // 有详情却没写回合数的，是用掉为止，或者按时间算。
      const source = { by, at: state.turn, turns: known || gives.length > 0 ? (known?.turns ?? null) : turns, count: known?.details.length || 1 };
      member.sources[id] = addSource(member.sources[id] ?? [], source);
    }
  }
}

/** 还剩几回合，这回合也算；不知道是 null。到时候了却还在，是被延长过，也不知道。 @param {Source} source @param {number} turn 现在是第几回合 */
export function turnsLeft({ at, turns }, turn) {
  const left = turns === null ? null : turns - (turn - at);
  return left > 0 ? left : null;
}

const total = (sources) => sources.reduce((sum, { count }) => sum + count, 0);

/** 状态没了，来源也跟着去掉；只少了一份时，先去掉用掉为止的、剩得最少的（原地修改）。 */
export function settleSources(state) {
  for (const member of state.members) {
    const held = new Map();
    for (const id of member.statuses) held.set(id, (held.get(id) ?? 0) + 1);
    const kept = Object.entries(member.sources).flatMap(([id, sources]) => {
      const count = held.get(id) ?? 0;
      const left = sources.toSorted((a, b) => (turnsLeft(b, state.turn) ?? 0) - (turnsLeft(a, state.turn) ?? 0));
      while (left.length > 1 && total(left) > count) left.pop();
      return count > 0 ? [[id, left]] : [];
    });
    member.sources = Object.fromEntries(kept);
  }
}
