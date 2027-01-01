/**
 * 解掉现在这个预兆最省的办法：先用哪几个技能，再按「攻击」。
 *
 * 有的技能直接推进预兆（打中几下、附加弱体），有的要到攻击时才看得出作用（攒奥义槽、必定三连击），
 * 所以量一个技能的作用，是拿「用了再攻击」和「直接攻击」比较。先照推进量粗算哪些组合够用，
 * 再从用得最少的开始真的试一试，挑第一个把握够大的。
 */
import { act, refusal } from './battle/index.js';
import { amountOf, conditionsOf } from './battle/omens.js';
import { average, currentOmen, reseed, usableCommands } from './hints.js';

/** 量一个技能的作用要试几次，核实一套办法要试几次。 */
const TRIALS = 6;
const CHECKS = 24;
/** 有这么大把握就不再找更好的。 */
const SURE = 0.95;
/** 一套办法最多用几个技能，粗算时从最有用的这些里面挑，最多核实几套。 */
const MOST_ACTIONS = 5;
const MOST_CANDIDATES = 12;
const MOST_CHECKED = 12;
/** 推进不到要求的这么多，当作没用。 */
const LEAST_SHARE = 0.03;

/** 先强化、再弱体、最后打伤害。 */
const ORDER = ['buff', 'heal', 'debuff', 'damage', 'summon', 'fatalChain'];
const SUMMON_COST = 2.5;
const FATAL_CHAIN_COST = 3;

/** 间隔越长越舍不得用。数值只用来比较高低。 */
function costOf({ units }, { type, unit, skill }) {
  if (type !== 'skill') return type === 'summon' ? SUMMON_COST : FATAL_CHAIN_COST;
  const { type: kind, recast } = units[unit].skills[skill];
  return 1 + Math.min(recast, 15) / 10 + (kind === 'heal' ? 1 : 0);
}

const orderOf = ({ units }, { type, unit, skill }) => ORDER.indexOf(type === 'skill' ? units[unit].skills[skill].type : type);

/** 要选一名队员的，每个人都试。 */
function withTargets({ units, summons }, { front, units: bodies }, command) {
  const effects = command.type === 'skill' ? units[command.unit].skills[command.skill].effects : command.type === 'summon' ? summons[command.index].call.effects : [];
  const isPicked = (effect) => effect.target === 'ally' || Boolean(effect.effects?.some(isPicked));
  return effects.some(isPicked) ? front.filter((index) => index !== null && bodies[index].hp > 0).map((to) => ({ ...command, to })) : [command];
}

/** 用完这些再攻击，预兆推进到哪、解掉没有。 */
function tryOut(setup, state, commands, foe, trial) {
  const seen = state.foes[foe].history.length;
  let now = reseed(state, trial);
  const isOpen = () => now.phase === 'command' && now.foes[foe].history.length === seen;
  for (const command of [...commands, { type: 'attack' }]) {
    if (isOpen() && !refusal(setup, now, command)) now = act(setup, now, command, { record: false }).state;
  }
  const ended = now.foes[foe].history[seen];
  return {
    isCancelled: now.phase === 'won' || Boolean(ended?.isCancelled),
    progress: ended?.progress ?? (now.foes[foe].omen?.progress ?? []).map(amountOf),
  };
}

const times = (count, work) => Array.from({ length: count }, (_, trial) => work(trial));

/** 同一个技能只能用一次，召唤一回合也只有一次。 */
const clashes = (a, b) => a.type === b.type && (a.type !== 'skill' || (a.unit === b.unit && a.skill === b.skill));

/**
 * 照推进量粗算够用的组合，省的排前面。去掉其中任何一个都不够，才算一套。
 * @param {{command: object, cost: number, gains: number[]}[]} candidates
 * @param {number[]} lacking 直接攻击还差多少
 */
function combine(candidates, lacking) {
  const found = [];
  const isEnough = (chosen) => lacking.every((need, i) => chosen.reduce((sum, { gains }) => sum + gains[i], 0) >= need);
  const grow = (chosen, from) => {
    if (chosen.length > 0 && isEnough(chosen)) {
      const isTight = chosen.every((each) => !isEnough(chosen.filter((other) => other !== each)));
      if (isTight) found.push(chosen);
      return;
    }
    if (chosen.length === MOST_ACTIONS) return;
    for (let i = from; i < candidates.length; i += 1) {
      if (!chosen.some(({ command }) => clashes(command, candidates[i].command))) grow([...chosen, candidates[i]], i + 1);
    }
  };
  grow([], 0);
  const total = (chosen) => chosen.reduce((sum, { cost }) => sum + cost, 0);
  return found.sort((a, b) => total(a) - total(b));
}

/** 怎么都不够的时候，把最有用的都用上。 */
function everything(candidates) {
  const chosen = [];
  for (const candidate of candidates) if (chosen.length < MOST_ACTIONS && !chosen.some(({ command }) => clashes(command, candidate.command))) chosen.push(candidate);
  return chosen;
}

/**
 * @param {import('./setup.js').Setup} setup
 * @param {object} state
 * @param {() => Promise<boolean>} [pause] 算的时候隔一会儿问一次，让页面喘口气；回答 false 就不用再算了
 * @returns {Promise<{commands: object[], chance: number}|null>} commands 是攻击之前要用的，空的就是直接攻击；没有能解的预兆是 null
 */
export async function findPlan(setup, state, pause = async () => true) {
  const { index: foe, omen } = currentOmen(state);
  if (!omen) return null;
  const needs = conditionsOf(setup.foes[foe], omen).map(({ need }) => need);

  const bare = times(CHECKS, (trial) => tryOut(setup, state, [], foe, trial));
  const direct = { commands: [], chance: average(bare.map(({ isCancelled }) => Number(isCancelled))) };
  if (direct.chance >= SURE) return direct;
  const reached = needs.map((need, i) => Math.min(need, average(bare.map(({ progress }) => progress[i] ?? 0))));

  const candidates = [];
  for (const command of usableCommands(setup, state).flatMap((each) => withTargets(setup, state, each))) {
    if (!(await pause())) return null;
    const results = times(TRIALS, (trial) => tryOut(setup, state, [command], foe, trial));
    const gains = needs.map((need, i) => average(results.map(({ progress, isCancelled }) => (isCancelled ? Math.max(need, progress[i] ?? 0) : (progress[i] ?? 0)))) - reached[i]);
    const share = gains.reduce((sum, gain, i) => sum + Math.max(0, Math.min(1, gain / needs[i])), 0);
    if (share >= LEAST_SHARE) candidates.push({ command, gains, share, cost: costOf(setup, command) });
  }
  candidates.sort((a, b) => b.share / b.cost - a.share / a.cost).splice(MOST_CANDIDATES);

  const combos = combine(candidates, needs.map((need, i) => need - reached[i])).slice(0, MOST_CHECKED);
  if (candidates.length > 0) combos.push(everything(candidates));
  let best = direct;
  for (const combo of combos) {
    if (!(await pause())) return null;
    const commands = combo.map(({ command }) => command).sort((a, b) => orderOf(setup, a) - orderOf(setup, b));
    const chance = average(times(CHECKS, (trial) => Number(tryOut(setup, state, commands, foe, trial).isCancelled)));
    if (chance > best.chance) best = { commands, chance };
    if (best.chance >= SURE) break;
  }
  return best;
}
