/**
 * 练习场测试共用的场地：数值简单的队员和 Boss，结果能用手算核对。
 */
import { act, refusal, startBattle } from '../src/core/practice/battle/index.js';
import { packFoe } from '../src/core/practice/foes.js';
import { FORMAT, readPack } from '../src/core/practice/pack.js';
import { createSetup } from '../src/core/practice/setup.js';

export const packOf = (parts) => ({ format: FORMAT, version: 1, ...parts });

/** 资料包里有问题就直接报出来。 */
export function load(parts) {
  const { pack, problems } = readPack(packOf(parts));
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return pack;
}

export const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]));

/** 不连击、没有技能的队员。 */
export const plainUnit = (id, rest) => ({ id, name: id, element: 'water', attack: 10_000, hp: 10_000, da: 0, ta: 0, ...rest });
/** 每回合只会轻轻打一下的 Boss，没有预兆。 */
export const plainBoss = (rest) => ({ id: 'boss', name: '木桩', element: 'fire', hp: 100_000_000, attack: 1_000, defense: 10, resist: 0, ct: null, ...rest });
/** 只站着不动的 Boss：挨打会涨奥义槽，核对奥义槽时用它。 */
export const STILL = { normal: null };
/** @param {object} rest cancel、hurt 等，见 pack.js */
export const omen = (name, when, rest) => ({ name, when, cancel: null, ...rest });

/**
 * @param {{units?: object[], boss?: object, bosses?: object[], weapons?: object[], summons?: object[], statuses?: object, options?: object, seed?: number}} parts
 */
export function arena({ units = [plainUnit('甲'), plainUnit('乙'), plainUnit('丙'), plainUnit('丁')], boss = {}, bosses, weapons = [], summons = [], statuses, options, seed = 1 } = {}) {
  const pack = load({ characters: units, bosses: bosses ?? [plainBoss(boss)], weapons, summons, ...(statuses && { statuses }) });
  const team = {
    members: units.map(({ id }) => id),
    weapons: weapons.map(({ id }) => id),
    summons: summons.map(({ id }) => id),
    grid: weapons.length > 0 ? 'weapons' : 'totals',
    totals: { element: 'water', attack: 10_000, hp: 10_000, bonuses: {} },
    typed: {},
  };
  const setup = createSetup({
    team,
    catalog: { characters: byId(pack.characters), weapons: byId(pack.weapons), summons: byId(pack.summons) },
    foes: pack.bosses.map(packFoe),
    statuses: pack.statuses,
    options,
  });
  return new Arena(setup, seed);
}

/** 一局战斗：每个操作都直接作用在当前战况上。 */
export class Arena {
  constructor(setup, seed) {
    this.setup = setup;
    const { state, frames } = startBattle(setup, seed);
    Object.assign(this, { state, frames });
  }

  do(command) {
    const reason = refusal(this.setup, this.state, command);
    if (reason) throw new Error(`${JSON.stringify(command)}：${reason}`);
    Object.assign(this, act(this.setup, this.state, command));
    return this;
  }

  why(command) {
    return refusal(this.setup, this.state, command);
  }

  skill(unit, skill = 0, to = undefined) {
    return this.do({ type: 'skill', unit, skill, to });
  }

  attack(times = 1) {
    for (let i = 0; i < times; i += 1) this.do({ type: 'attack' });
    return this;
  }

  get foe() {
    return this.state.foes[0];
  }

  /** 现在的预兆叫什么，没有就是 null。 */
  get omen() {
    return this.foe.omen && this.setup.foes[0].moves[this.foe.omen.move].name;
  }

  hp(unit) {
    return this.state.units[unit].hp;
  }

  statuses(unit) {
    return this.state.units[unit].statuses.map(({ id }) => id);
  }

  /** 这一步里冒出来的数字和文字。 @param {'ally'|'foe'} side */
  pops(side, index = 0, kind = 'damage') {
    return this.frames.flatMap(({ pops }) => pops).filter((pop) => pop.on?.side === side && pop.on.index === index && pop.kind === kind);
  }

  kinds() {
    return this.frames.map(({ kind }) => kind);
  }
}
