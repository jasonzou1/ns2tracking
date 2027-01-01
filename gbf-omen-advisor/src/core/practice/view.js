/**
 * 战斗画面要显示的内容：把战况整理成文字和数字，界面只管摆出来。
 */
import { describeNeed, formatCount, formatValue } from '../labels.js';
import { describeCancel, describeMark, describeMoment, describeOutcome, describeRule } from './describe.js';
import { statusName } from './conditions.js';
import { chargeNote, usageNotes, viewCa, viewEffects, viewPassives } from './contents.js';
import { aboutStatus } from './effects.js';
import { changesIn, GRID_NAME } from './grid.js';
import { inRange } from '../guide.js';
import { contentOf } from './battle/allies.js';
import { ally, foe, openFight } from './battle/fight.js';
import { refusal } from './battle/index.js';
import { levelText } from './battle/levels.js';
import { amountOf, conditionsOf, ctMaxOf } from './battle/omens.js';
import { chainGaugeMax, gridOn, hpMaxOf, hpPercentOf, isAmong, strengthOf } from './battle/values.js';

/** 只查数值，不推进战斗。 */
const lookAt = (setup, state) => openFight(setup, state, { record: false, stage: 'command' });

/* ---------- 状态 ---------- */

/** 敌人身上的灼热这类是固定数值，不是百分比。 */
const unitOf = ({ perTurn, unit }, value) => (perTurn === 'damage' && value > 100 ? '' : unit);

/**
 * @param {Record<string, import('./status-book.js').StatusKind>} statuses
 * @param {import('./battle/fight.js').Status} status
 */
export function viewStatus(statuses, status) {
  const kind = statuses[status.id];
  const value = strengthOf(status);
  const unit = unitOf(kind, value);
  const strength = unit === undefined || value === 0 ? '' : `${formatCount(Math.abs(value))}${unit}`;
  const level = kind.max || status.level > 1 ? `${status.level} 级` : '';
  const name = statusName(kind, status.element);
  const detail = [
    [name, level, strength, status.amount && `几率${kind.mods?.crit ? '多打' : '减少'} ${status.amount}%`].filter(Boolean).join(' '),
    ...aboutStatus(kind),
    status.turns !== null && `还剩 ${status.turns} 回合`,
    status.uses > 1 && `还能触发 ${status.uses} 次`,
    status.fragile && `再受到${status.fragile > 1 ? ` ${status.fragile} 次` : ''}伤害就消失`,
    status.fixed && '不能清除',
  ];
  return {
    id: status.id,
    element: status.element,
    name,
    side: kind.side,
    amount: (!kind.max && strength) || level,
    turns: status.turns,
    detail: detail.filter(Boolean).join('，'),
  };
}

const statusesOf = ({ setup }, { statuses }) => statuses.map((status) => viewStatus(setup.statuses, status));

/* ---------- 敌人 ---------- */

function viewCondition(condition, tally) {
  const done = Math.min(condition.need, amountOf(tally));
  return {
    text: describeNeed(condition),
    ratio: done / condition.need,
    progress: `${formatValue(condition, done)} / ${formatValue(condition, condition.need)}`,
    isMet: done >= condition.need,
  };
}

/** 现在的预兆：要做什么、做到哪了、不解会怎样。 */
function viewOmen(fight, index) {
  const { omen } = fight.state.foes[index];
  if (!omen) return null;
  const spec = fight.setup.foes[index];
  const move = spec.moves[omen.move];
  const conditions = conditionsOf(spec, omen);
  const turnsLeft = omen.until === null ? 1 : omen.until - fight.state.turn + 1;
  return {
    name: move.name,
    original: move.original,
    level: move.level ?? null,
    why: move.why,
    isCancelled: omen.cancelled,
    isCancellable: conditions.length > 0,
    conditions: conditions.map((condition, i) => viewCondition(condition, omen.progress[i])),
    /** 1 是这回合就要解掉。 */
    turnsLeft,
    outcome: describeOutcome(move, fight.setup.statuses),
    unknown: move.unknown,
  };
}

/** 计数里值得显示的：有名字的形态，和不是 0 的。 */
const viewMarks = ({ setup }, index, { levels }) =>
  setup.foes[index].marks.flatMap((mark) => {
    const level = levels[mark.name];
    if (level === 0 && !mark.labels) return [];
    return { name: mark.name, text: levelText(mark, level), on: mark.on, detail: describeMark(mark, setup.statuses) };
  });

/** HP 条上的刻度：降到这里会出预兆、换打法。 */
export function thresholdsOf({ moves, phases, locks }) {
  const at = new Map();
  const add = (percent, text) => at.set(percent, [...new Set([...(at.get(percent) ?? []), text])]);
  for (const { name, when } of moves) for (const { type, percents } of when) if (type === 'hp') for (const percent of percents) add(percent, name);
  for (const { below } of phases) add(below, '换打法');
  for (const { at: percent, moves: until } of locks) add(percent, `「${until.map((index) => moves[index].name).join('」「')}」结束之前降不下去`);
  return [...at].filter(([percent]) => percent > 0 && percent < 100).sort(([a], [b]) => b - a).map(([percent, texts]) => ({ percent, text: `HP ${percent}%：${texts.join('、')}` }));
}

function viewFoe(fight, index) {
  const [spec, body] = [fight.setup.foes[index], fight.state.foes[index]];
  return {
    index,
    id: spec.id,
    name: spec.name,
    original: spec.original,
    element: spec.element,
    image: spec.image,
    hp: body.hp,
    hpMax: spec.hp,
    percent: hpPercentOf(fight, foe(index)),
    ct: body.ct,
    ctMax: ctMaxOf(fight, index),
    statuses: statusesOf(fight, body),
    marks: viewMarks(fight, index, body),
    omen: viewOmen(fight, index),
    isDown: body.hp <= 0,
    isTarget: fight.state.target === index,
    forced: body.forced === null ? null : spec.moves[body.forced].name,
  };
}

/* ---------- 我方 ---------- */

const flat = (effects) => effects.flatMap((effect) => (effect.effects ? flat(effect.effects) : effect));

/** 要先选一名队员的，能选前排的哪几个；不用选就是 null。 */
function targetsFor(fight, effects) {
  const { state } = fight;
  const picked = flat(effects).filter(({ target }) => target === 'ally');
  if (picked.length === 0) return null;
  return state.front.filter((index) => index !== null && state.units[index].hp > 0 && picked.some(({ among }) => isAmong(fight, ally(index), among)));
}

function viewSkill(fight, unit, index) {
  const { setup, state } = fight;
  const skill = setup.units[unit].skills[index];
  const { recasts, used } = state.units[unit];
  const command = { type: 'skill', unit, skill: index };
  const content = contentOf(fight, unit, index, null);
  const { name, effects, text } = content;
  return {
    command,
    name,
    type: skill.type,
    image: skill.image,
    recast: recasts[index],
    recastMax: skill.recast,
    usesLeft: skill.uses === undefined ? null : skill.uses - used[index],
    usage: usageNotes(content, setup.statuses),
    reason: refusal(setup, state, command),
    targets: targetsFor(fight, effects),
    ...viewEffects(effects, setup.statuses),
    /** 按下去之后要从几种效果里选一种。 */
    choices: (skill.choices ?? []).map((choice, i) => ({
      command: { ...command, choice: i },
      name: choice.name,
      reason: refusal(setup, state, { ...command, choice: i }),
      targets: targetsFor(fight, [...effects, ...choice.effects]),
      ...viewEffects(choice.effects, setup.statuses),
    })),
    original: text ?? skill.text ?? '',
  };
}

/** 武器盘给的防御、弱体耐性这些，和被动写在一起。 */
const withGrid = (fight, index, spec) => ({ ...spec, traits: [...spec.traits, { name: GRID_NAME, target: 'self', mods: changesIn(gridOn(fight, ally(index)).others) }] });

function viewUnit(fight, index) {
  const { setup, state } = fight;
  const [spec, body] = [setup.units[index], state.units[index]];
  const hpMax = hpMaxOf(fight, ally(index));
  return {
    index,
    id: spec.id,
    name: spec.name,
    element: spec.element,
    leader: spec.leader,
    image: spec.image,
    hp: body.hp,
    hpMax,
    percent: (body.hp / hpMax) * 100,
    charge: body.charge,
    chargeMax: spec.chargeMax,
    isFront: state.front.includes(index),
    isDown: body.hp <= 0,
    isGuarding: body.guarding,
    guardReason: refusal(setup, state, { type: 'guard', unit: index, on: true }),
    statuses: statusesOf(fight, body),
    skills: spec.skills.map((_, skill) => viewSkill(fight, index, skill)),
    ca: { ...viewCa(spec.ca, setup.statuses), note: chargeNote(spec, setup.statuses) },
    passives: viewPassives(withGrid(fight, index, spec), setup.statuses),
  };
}

function viewSummon(fight, index) {
  const { setup, state } = fight;
  const { name, element, image, id, call } = setup.summons[index];
  const { recast, isSpent } = state.summons[index];
  return {
    command: { type: 'summon', index },
    id,
    name,
    element,
    image,
    recast,
    isSpent,
    reason: refusal(setup, state, { type: 'summon', index }),
    targets: targetsFor(fight, call.effects),
    ...viewEffects(call.effects, setup.statuses),
    original: call.text ?? '',
  };
}

/**
 * 整个战斗画面。
 * @param {import('./setup.js').Setup} setup
 * @param {object} state 见 battle/index.js
 */
export function viewBattle(setup, state) {
  const fight = lookAt(setup, state);
  const units = setup.units.map((_, index) => viewUnit(fight, index));
  return {
    turn: state.turn,
    phase: state.phase,
    foes: setup.foes.map((_, index) => viewFoe(fight, index)),
    /** 前排四个位置，空着的是 null。 */
    front: state.front.map((index) => (index === null ? null : units[index])),
    back: units.filter(({ isFront }) => !isFront),
    summons: setup.summons.map((_, index) => viewSummon(fight, index)),
    chainGauge: state.chainGauge,
    chainGaugeMax: chainGaugeMax(fight),
    fatalChainReason: refusal(setup, state, { type: 'fatalChain' }),
    attackReason: refusal(setup, state, { type: 'attack' }),
    caOn: state.caOn,
    potions: ['green', 'blue'].map((kind) => ({ kind, left: state.potions[kind], reason: refusal(setup, state, { type: 'potion', kind }) })),
  };
}

/* ---------- Boss 的全部资料 ---------- */

/** 照现在的 HP，CT 满、到回合数这类时机会不会出它。 */
const isPossible = ({ when }, percent) => when.some((trigger) => ['ct', 'every', 'past'].includes(trigger.type) && inRange(trigger, percent));

/** 预兆一览：什么时候来、怎么解、不解会怎样。 @param {import('./foes.js').Foe} spec */
export function viewMoves(spec, statuses, body = null) {
  const percent = body ? Math.ceil((body.hp / spec.hp) * 100) : 100;
  return spec.moves.map((move, index) => ({
    index,
    name: move.key,
    original: move.original,
    level: move.level ?? null,
    why: move.why,
    when: move.when.map((trigger) => describeMoment(trigger, spec, statuses)),
    cancel: describeCancel(move),
    outcome: describeOutcome(move, statuses),
    unknown: move.unknown,
    /** 出现过几次。 */
    seen: body?.fired[index] ?? 0,
    isPossible: body !== null && isPossible(move, percent),
  }));
}

/** 除了预兆以外的机制和说明。 */
export function viewTraits(spec, statuses) {
  const { marks, rules, tips, notes, assumed } = spec;
  return {
    marks: marks.map((mark) => ({ name: mark.name, lines: describeMark(mark, statuses) })).filter(({ lines }) => lines.length > 0),
    rules: rules.map((rule) => describeRule(rule, spec, statuses)),
    tips,
    notes,
    assumed,
  };
}
