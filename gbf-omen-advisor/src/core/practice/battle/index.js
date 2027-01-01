/**
 * 离线战斗引擎的入口：开局，执行一条指令，判断一条指令能不能用。
 *
 * 战况是一份 JSON，每次执行指令都给出新的一份，原来的不变。所以界面上的「撤销」就是换回上一份，
 * 「重掷运气」就是换一个种子再来一遍，提示也可以先偷偷试一下结果。
 */
import { describeNeeds } from '../conditions.js';
import { callSummon, contentOf, drinkPotion, fatalChain, useSkill } from './allies.js';
import { notify, notifyFoe } from './events.js';
import { ally, bodyOf, foe, FRONT_SIZE, frontline, FULL_GAUGE, livingFoes, openFight, openFrame, sealFrame, specOf } from './fight.js';
import { strike } from './foe-turn.js';
import { chooseOmens } from './omens.js';
import { settle } from './settle.js';
import { attackTurn, fillFront, judge } from './turn.js';
import { findFlag, holds, hpMaxOf } from './values.js';

/**
 * @typedef {object} Command 玩家的一个操作
 *   {type: 'skill', unit, skill, to?, choice?} 用技能；to 是选择的队员，choice 是从几种效果里选了第几个
 *   {type: 'summon', index, to?}
 *   {type: 'fatalChain'}
 *   {type: 'potion', kind: 'green'|'blue', to?}
 *   {type: 'guard', unit, on}          unit 是 null 时全员
 *   {type: 'caOn', on}                 攻击时放不放奥义
 *   {type: 'target', foe}
 *   {type: 'call', foe, move}          让某个预兆下回合出现，练习用
 *   {type: 'attack'}
 *   {type: 'revive'}                   全灭之后全员复活再来
 */

/* ---------- 开局 ---------- */

function firstUnit({ skills }, hp, charge) {
  return {
    hp,
    charge,
    recasts: skills.map(({ opening }) => opening),
    used: skills.map(() => 0),
    /** 这回合靠「技能再使用」免掉间隔的技能。 */
    reused: [],
    /** 用过就变的技能，现在轮到第几种。 */
    stances: skills.map(() => 0),
    statuses: [],
    guarding: false,
    /** 这回合受过伤没有、攻击过没有。 */
    isHurt: false,
    hasActed: false,
    limits: {},
    dealt: {},
  };
}

function firstFoe({ hp, marks, moves, watches }, hpPercent) {
  return {
    hp: Math.round((hp * hpPercent) / 100),
    ct: 0,
    statuses: [],
    omen: null,
    levels: Object.fromEntries(marks.map(({ name, start }) => [name, start])),
    /** 各种累计，序号和 watches 对应。 */
    tallies: watches.map(() => 0),
    limits: {},
    /** 每个预兆出现过几次。 */
    fired: {},
    skipped: {},
    /** 已经结束过的、解除后不会再来的、因为计数出现过的预兆。 */
    resolved: [],
    cleared: [],
    reached: [],
    /** 用掉的最低一个 HP 时机，和 HP 到过的最低点。 */
    passed: moves.length > 0 ? 101 : 0,
    lowest: 101,
    /** 这回合的事，回合结束时清掉。 */
    last: null,
    hurt: 0,
    wasEarly: false,
    /** 漏掉了几次 CT 预兆。 */
    missed: 0,
    /** 玩家指定下回合出现的预兆。 */
    forced: null,
    /** 出现过的预兆和结果，打完之后回顾用。 */
    history: [],
  };
}

/**
 * @param {import('../setup.js').Setup} setup
 * @param {number} seed 决定这一局的运气
 * @returns {{state: object, frames: import('./fight.js').Frame[]}}
 */
export function startBattle(setup, seed) {
  const { options } = setup;
  const state = {
    seed,
    step: 0,
    turn: 1,
    /** command 等玩家操作，won、lost 是结束了。 */
    phase: 'command',
    front: Array.from({ length: FRONT_SIZE }, (_, i) => (i < setup.units.length ? i : null)),
    units: setup.units.map((unit) => firstUnit(unit, unit.hp, Math.min(unit.chargeMax, options.startCharge))),
    foes: setup.foes.map((spec) => firstFoe(spec, options.foeHpPercent)),
    target: 0,
    summons: setup.summons.map(({ call }) => ({ recast: call.opening, isSpent: false })),
    hasSummoned: false,
    chainGauge: 0,
    caOn: true,
    potions: { ...options.potions },
    repeats: [],
    /** 奥义连锁、FC 这类不算在某个人头上的伤害。 */
    shared: {},
  };
  const fight = openFight(setup, state, { record: true, stage: 'start' });
  openFrame(fight, 'turnEnd', '战斗开始');
  for (const index of livingFoes(fight)) {
    const spec = specOf(fight, foe(index));
    for (const { name, startsRandom, min, max } of spec.marks) {
      if (startsRandom) bodyOf(fight, foe(index)).levels[name] = min + Math.floor(fight.random() * (max - min + 1));
    }
    notifyFoe(fight, index, 'battleStart');
    settle(fight);
    for (const move of spec.moves) if (move.when.some(({ type }) => type === 'opening')) strike(fight, index, move);
  }
  notify(fight, 'battleStart');
  settle(fight);
  fillFront(fight);
  chooseOmens(fight);
  fight.stage = 'command';
  notify(fight, 'turnStart');
  settle(fight);
  judge(fight);
  sealFrame(fight);
  return { state, frames: fight.frames };
}

/* ---------- 指令 ---------- */

function reviveAll(fight) {
  const { state } = fight;
  openFrame(fight, 'potion', '全员复活');
  state.phase = 'command';
  state.units.forEach((unit, index) => {
    Object.assign(unit, { statuses: [], charge: specOf(fight, ally(index)).chargeMax, guarding: false });
    unit.hp = hpMaxOf(fight, ally(index));
  });
}

const COMMANDS = {
  skill: (fight, { unit, skill, to, choice }) => useSkill(fight, unit, skill, { to, choice }),
  summon: (fight, { index, to }) => callSummon(fight, index, to),
  fatalChain,
  potion: (fight, { kind, to }) => drinkPotion(fight, kind, to),
  guard(fight, { unit, on }) {
    for (const index of unit === null ? frontline(fight) : [unit]) bodyOf(fight, ally(index)).guarding = on && !guardRefusal(fight, index);
  },
  caOn: ({ state }, { on }) => (state.caOn = on),
  target: ({ state }, { foe: index }) => (state.target = index),
  call: (fight, { foe: index, move }) => (bodyOf(fight, foe(index)).forced = move),
  attack: attackTurn,
  revive: reviveAll,
};

/**
 * 执行一条指令。能不能用请先问 refusal。
 * @param {object} state 不会被改动
 * @param {Command} command
 * @param {{record?: boolean}} [options] 只想知道结果时不用记录画面
 * @returns {{state: object, frames: import('./fight.js').Frame[]|null}}
 */
export function act(setup, state, command, { record = true } = {}) {
  const next = structuredClone(state);
  next.step += 1;
  const fight = openFight(setup, next, { record, stage: 'command' });
  COMMANDS[command.type](fight, command);
  settle(fight);
  // 用技能时被反击打倒的，马上由后备补上，免得前排没有人。
  fillFront(fight);
  judge(fight);
  sealFrame(fight);
  return { state: next, frames: fight.frames };
}

/* ---------- 能不能用 ---------- */

const blockedBy = (fight, who, ...flags) => {
  const status = flags.map((flag) => findFlag(fight, who, flag)).find(Boolean);
  return status ? `${fight.setup.statuses[status.id].label}中` : null;
};

function guardRefusal(fight, unit) {
  if (fight.setup.foes.some(({ legacy }) => legacy)) return '这个 Boss 是旧战斗系统，不能防御';
  return blockedBy(fight, ally(unit), 'stunned', 'noGuard');
}

const waiting = (turns) => `还要等 ${turns} 回合`;

const REFUSALS = {
  skill(fight, { unit, skill: index, choice = null }) {
    const who = ally(unit);
    const body = bodyOf(fight, who);
    if (body.hp <= 0) return '已经倒下';
    if (!fight.state.front.includes(unit)) return '不在前排';
    if (body.recasts[index] > 0) return waiting(body.recasts[index]);
    if (body.used[index] >= (specOf(fight, who).skills[index].uses ?? Infinity)) return '次数用完了';
    const missing = (contentOf(fight, unit, index, choice).needs ?? []).filter((need) => !holds(fight, who, need));
    return missing.length > 0 ? describeNeeds(missing, fight.setup.statuses) : blockedBy(fight, who, 'stunned', 'noSkill');
  },
  summon(fight, { index }) {
    const { state } = fight;
    if (state.summons[index].isSpent) return '这场已经召唤过';
    if (state.hasSummoned) return '这回合已经召唤过';
    if (state.summons[index].recast > 0) return waiting(state.summons[index].recast);
    const caller = frontline(fight)[0];
    return caller === undefined ? '没有人能召唤' : blockedBy(fight, ally(caller), 'noSummon');
  },
  fatalChain: ({ state }) => (state.chainGauge < FULL_GAUGE ? 'FC 槽还没满' : null),
  potion: ({ state }, { kind }) => (state.potions[kind] <= 0 ? '用完了' : null),
  guard: (fight, { unit, on }) => (on ? guardRefusal(fight, unit ?? frontline(fight)[0]) : null),
};

/**
 * @param {Command} command
 * @returns {string|null} 不能用的原因，能用就是 null
 */
export function refusal(setup, state, command) {
  if (command.type === 'revive') return state.phase === 'lost' ? null : '还没有全灭';
  if (state.phase !== 'command') return state.phase === 'won' ? '战斗已经胜利' : '全队已经倒下';
  return REFUSALS[command.type]?.(openFight(setup, state, { record: false, stage: 'command' }), command) ?? null;
}
