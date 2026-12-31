/**
 * 提示：偷偷把每个技能、把「攻击」各试几遍，看看结果大概怎样。真正的战况不变。
 *
 * 试的时候换别的种子。用原来的种子会正好算出接下来的结果，等于提前看到弱体会不会打空。
 */
import { act, refusal } from './battle/index.js';
import { amountOf } from './battle/omens.js';

const SKILL_TRIALS = 5;
const ATTACK_TRIALS = 40;

const reseed = (state, trial) => ({ ...state, seed: (state.seed + Math.imul(trial + 1, 0x6d2b79f5)) >>> 0 });
const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function attempt(setup, state, command, trials) {
  return Array.from({ length: trials }, (_, trial) => act(setup, reseed(state, trial), command, { record: false }).state);
}

/** 正在打的敌人，和它现在能解的预兆。 */
function currentOmen(state) {
  const index = state.foes[state.target].hp > 0 ? state.target : state.foes.findIndex(({ hp }) => hp > 0);
  const omen = state.foes[index]?.omen;
  return { index, omen: omen && !omen.cancelled && omen.progress.length > 0 ? omen : null };
}

/** 要从几种效果里选的，每一种都试。 */
const skillCommands = (unit, skill, { choices }) => (choices ? choices.map((_, choice) => ({ type: 'skill', unit, skill, choice })) : [{ type: 'skill', unit, skill }]);

/**
 * 每个现在能用的技能、召唤、FC，能把预兆推进多少。
 * @returns {{command: object, gains: number[], cancels: number}[]} gains 和预兆的条件一一对应，cancels 是解掉的机会
 */
export function previewSkills(setup, state) {
  const { index, omen } = currentOmen(state);
  if (!omen) return [];
  const commands = [
    ...state.front.flatMap((unit) => (unit === null ? [] : setup.units[unit].skills.flatMap((spec, skill) => skillCommands(unit, skill, spec)))),
    ...setup.summons.map((_, summon) => ({ type: 'summon', index: summon })),
    { type: 'fatalChain' },
  ];
  return commands.flatMap((command) => {
    if (refusal(setup, state, command)) return [];
    const results = attempt(setup, state, command, SKILL_TRIALS).map(({ foes }) => foes[index]);
    const gains = omen.progress.map((before, i) => average(results.map((body) => amountOf(body.omen.progress[i]) - amountOf(before))));
    if (gains.every((gain) => gain === 0)) return [];
    return { command, gains, cancels: average(results.map((body) => Number(body.omen.cancelled))) };
  });
}

/** 这一步里最后一个预兆有没有解掉。 */
const isCancelledIn = (before, after) => after.history.slice(before.history.length).some(({ isCancelled }) => isCancelled);

const dealtBy = ({ units, shared }) => [...units.map(({ dealt }) => dealt), shared].flatMap(Object.values).reduce((sum, value) => sum + value, 0);

/**
 * 现在就按「攻击」，大概会怎样。
 * @returns {{cancel: number|null, dealt: number, wins: number, units: {index: number, lost: number, down: number}[]}|null}
 *   cancel 是解掉预兆的机会，没有能解的预兆时是 null；lost 是平均掉最大 HP 的几分之几，down 是倒下的机会
 */
export function previewAttack(setup, state) {
  if (refusal(setup, state, { type: 'attack' })) return null;
  const { index, omen } = currentOmen(state);
  const results = attempt(setup, state, { type: 'attack' }, ATTACK_TRIALS);
  return {
    cancel: omen && average(results.map(({ foes }) => Number(isCancelledIn(state.foes[index], foes[index])))),
    dealt: average(results.map(dealtBy)) - dealtBy(state),
    wins: average(results.map(({ phase }) => Number(phase === 'won'))),
    units: state.front.flatMap((unit) => {
      if (unit === null || state.units[unit].hp <= 0) return [];
      const [{ hp }, max] = [state.units[unit], setup.units[unit].hp];
      return {
        index: unit,
        lost: average(results.map(({ units }) => Math.max(0, hp - units[unit].hp) / max)),
        down: average(results.map(({ units }) => Number(units[unit].hp <= 0))),
      };
    }),
  };
}
