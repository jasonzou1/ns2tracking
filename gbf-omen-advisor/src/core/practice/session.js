/**
 * 一局练习：开局、一步一步操作、撤销、回到某个回合，和打完之后能照着打的操作顺序。
 */
import { act, refusal, startBattle } from './battle/index.js';
import { describeFrames } from './log.js';

/**
 * @typedef {import('./battle/index.js').Command} Command
 *
 * @typedef {object} Step
 * @property {Command|null} command 开局那一步是 null
 * @property {number} turn 在第几回合做的
 * @property {object} state 这一步之后的战况
 * @property {import('./battle/fight.js').Frame[]} frames
 */

/**
 * @param {import('./setup.js').Setup} setup
 * @param {number} seed 决定这一局的运气
 */
export function openSession(setup, seed) {
  /** @type {Step[]} */
  const steps = [{ command: null, turn: 1, ...startBattle(setup, seed) }];
  return {
    setup,
    steps,
    get state() {
      return steps.at(-1).state;
    },
    /** @param {Command} command @returns {Step} */
    act(command) {
      const { state } = steps.at(-1);
      steps.push({ command, turn: state.turn, ...act(setup, state, command) });
      return steps.at(-1);
    },
    /** 退回一步；开局那一步不能退。 */
    undo() {
      if (steps.length > 1) steps.pop();
    },
    /** 回到某个回合刚开始的时候。 @param {number} turn */
    backTo(turn) {
      steps.splice(steps.findIndex(({ state }) => state.turn === turn) + 1);
    },
  };
}

/** 一步的记录，写过一次就记着。 @param {Step & {log?: ReturnType<typeof describeFrames>}} step */
export const logOf = (setup, step) => (step.log ??= describeFrames(setup, step.frames));

/* ---------- 操作顺序 ---------- */

const POTIONS = { green: '绿药水', blue: '蓝药水' };

/** 一个操作写成几个字；只在练习里有、游戏里做不了的不写。 @returns {string|null} */
export function describeCommand({ units, summons, foes }, { type, ...command }) {
  const nameOf = (index) => units[index].name;
  const whom = command.to === undefined ? '' : `（给${nameOf(command.to)}）`;
  switch (type) {
    case 'skill': {
      const { name, skills } = units[command.unit];
      const skill = skills[command.skill];
      const choice = command.choice === undefined ? '' : `：${skill.choices[command.choice].name}`;
      return `${name}「${skill.name}${choice}」${whom}`;
    }
    case 'summon':
      return `召唤「${summons[command.index].name}」${whom}`;
    case 'fatalChain':
      return 'FC';
    case 'potion':
      return `${POTIONS[command.kind]}${whom}`;
    case 'guard':
      return `${command.unit === null ? '全员' : nameOf(command.unit)}${command.on ? '防御' : '取消防御'}`;
    case 'caOn':
      return command.on ? '打开奥义' : '关闭奥义';
    case 'target':
      return `瞄准${foes[command.foe].name}`;
    case 'attack':
      return '攻击';
    case 'revive':
      return '全员复活';
    default:
      return null;
  }
}

/** 照着打的顺序，一回合一行，能直接贴给别人。 @param {Step[]} steps */
export function describeScript(setup, steps) {
  const turns = new Map();
  for (const { command, turn } of steps) {
    const text = command && describeCommand(setup, command);
    if (text) turns.set(turn, [...(turns.get(turn) ?? []), text]);
  }
  return [...turns].map(([turn, texts]) => `第 ${turn} 回合：${texts.join(' → ')}`).join('\n');
}

/* ---------- 再打几次 ---------- */

/** 每个预兆的结局和胜负，一局一份。 */
const outcomeOf = ({ phase, turn, foes, units }) => ({
  phase,
  turn,
  fallen: units.filter(({ hp }) => hp <= 0).length,
  omens: foes.flatMap(({ history }, index) => history.map((entry) => ({ ...entry, foe: index }))),
});

/**
 * 换一种运气，照同样的顺序再打一遍。这次不能用的操作（例如技能被封住）跳过。
 * @param {Command[]} commands
 */
export function replay(setup, commands, seed) {
  let { state } = startBattle(setup, seed);
  for (const command of commands) {
    if (state.phase !== 'command' && command.type !== 'revive') break;
    if (!refusal(setup, state, command)) ({ state } = act(setup, state, command, { record: false }));
  }
  return outcomeOf(state);
}

/**
 * 打了好几次的合计。
 * @param {ReturnType<typeof outcomeOf>[]} outcomes
 */
export function summarizeReplays({ foes }, outcomes) {
  const share = (matches) => outcomes.filter(matches).length / outcomes.length;
  const omens = new Map();
  for (const { omens: seen } of outcomes) {
    for (const { turn, foe, move, isCancelled } of seen) {
      const key = `${turn} ${foe} ${move}`;
      const omen = omens.get(key) ?? { turn, name: foes[foe].moves[move].name, times: 0, cancelled: 0 };
      omens.set(key, { ...omen, times: omen.times + 1, cancelled: omen.cancelled + Number(isCancelled) });
    }
  }
  return {
    times: outcomes.length,
    won: share(({ phase }) => phase === 'won'),
    lost: share(({ phase }) => phase === 'lost'),
    /** 平均倒下几个人。 */
    fallen: outcomes.reduce((sum, { fallen }) => sum + fallen, 0) / outcomes.length,
    /** times 是几次里出现过，cancelled 是其中解掉的次数。 */
    omens: [...omens.values()].sort((a, b) => a.turn - b.turn || b.times - a.times),
  };
}
