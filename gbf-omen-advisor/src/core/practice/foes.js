/**
 * 把 Boss 的资料整理成战斗引擎用的样子。来源有两种：
 *   策略库（预兆、倍数、文字说明）+ boss-profiles.js（属性、CT、普攻、特殊机制）
 *   玩家导入的资料包，见 pack.js
 *
 * 资料里没有的数值一律在 `assumed` 里写明，界面上能看到哪些是假设的，也能改。
 */
import { BOSS_CEILING, DEFAULT_CEILING } from '../../data/boss-ceiling.js';
import { BOSS_DEFENSE, DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { BOSS_PROFILES } from '../../data/boss-profiles.js';
import { LIBRARY } from '../../data/library.js';
import { inRange } from '../guide.js';
import { ALL } from './effects.js';
import { interpretOmenText } from './omen-text.js';
import { profileRule } from './pack.js';
import { check } from './schema.js';

/** 高难 Boss 大多不吃这些让它不能行动的弱体。 */
const HARD_CONTROL = ['paralyze', 'petrify', 'stone', 'sleep', 'comatose', 'icePrison', 'charm', 'confusion', 'fear', 'gravity', 'stun'];

/** 攻略没写的数值先按这些算。 */
const DEFAULTS = { attack: 4_000, resist: 10, ct: 2 };
const NORMAL_ATTACK = { target: 'single', hits: 1, da: 0, ta: 0 };

const MARK = { on: 'foe', start: 0, startsRandom: false, min: 0, max: ALL, wraps: false, perLevel: {}, mods: {}, reach: [] };

/**
 * @typedef {object} Move 敌人的一个特殊技，大多会先出预兆
 * @property {string} key      同名的有好几条时带上编号，例如「净土#2」
 * @property {string} name     译名
 * @property {string} original 游戏里的名字
 * @property {object[]} when   出现时机；after 的 priors 是它前面那几条的序号
 * @property {import('../omen-parser.js').Condition[][]} variants 解除条件，空数组是解不掉
 * @property {object[]} hurt
 * @property {object[]} effects 见 effects.js
 * @property {object} strike    见 omen-text.js
 * @property {boolean} once
 * @property {object} [lasting]
 * @property {number} [harderEvery]
 * @property {string[]} unknown 没有模拟的部分
 * @property {string} [level]   取舍，见 levels.js
 * @property {string} why
 *
 * @typedef {object} Foe
 * @property {string} id
 * @property {string} name
 * @property {string} original
 * @property {keyof typeof import('../elements.js').ELEMENTS} element
 * @property {number} hp
 * @property {number} attack    普攻一下打在有利属性的角色身上是多少
 * @property {number} defense
 * @property {'low'|'high'|'none'} ceiling 单次伤害封顶
 * @property {number} resist
 * @property {string[]} immune
 * @property {number|null} ct
 * @property {boolean} keepsCt
 * @property {object|null} normal
 * @property {object[]} phases  从高 HP 到低 HP
 * @property {object[]} marks
 * @property {object[]} rules
 * @property {{at: number, moves: number[]}[]} locks
 * @property {Move[]} moves
 * @property {{condition: object, perTurn: boolean}[]} watches 要一直累计的东西，规则和时机用序号引用
 * @property {boolean} legacy   旧战斗系统：没有预兆，也不能防御
 * @property {string[]} tips
 * @property {string[]} notes
 * @property {string[]} assumed 哪些数值是假设的
 * @property {string} [image]
 */

/** 同名的预兆带上编号，这样资料里能指明是哪一条。 */
export function keysOf(names) {
  const seen = {};
  return names.map((name) => {
    seen[name] = (seen[name] ?? 0) + 1;
    return names.filter((other) => other === name).length > 1 ? `${name}#${seen[name]}` : name;
  });
}

const levelNamesIn = (node) => {
  if (Array.isArray(node)) return node.flatMap(levelNamesIn);
  if (typeof node !== 'object' || node === null) return [];
  return [...(node.type === 'level' && (node.amount !== undefined || node.set !== undefined || node.at === undefined) ? [node.name] : []), ...Object.values(node).flatMap(levelNamesIn)];
};

/** 效果里出现过、但没有单独说明的计数，也要能数。 */
function completeMarks(marks, sources) {
  const known = new Set(marks.map(({ name }) => name));
  const extra = [...new Set(levelNamesIn(sources))].filter((name) => !known.has(name)).map((name) => ({ name }));
  return [...marks, ...extra].map((mark) => ({ ...MARK, ...mark }));
}

/* ---------- 预兆 ---------- */

const withNeeds = (when, needs) => (needs ? when.map((trigger) => ({ ...trigger, needs: { ...trigger.needs, ...needs } })) : when);
const variantsOf = (cancel) => (cancel === null ? [] : Array.isArray(cancel) ? [cancel] : cancel.variants);

/** 策略库的一条预兆，加上练习场资料里的更正和补充。 */
function toMove(omen, key, patch = {}) {
  const guess = interpretOmenText(omen.effect ?? '');
  const written = patch.effects ?? omen.effects;
  return {
    key,
    name: omen.zh,
    original: omen.names[0],
    when: withNeeds(patch.when ? [patch.when].flat() : omen.when, patch.needs),
    variants: patch.cancel === undefined ? omen.variants : variantsOf(patch.cancel),
    hurt: patch.hurt ?? omen.hurt,
    effects: [...(written ?? guess.effects), ...(patch.extra ?? [])],
    strike: patch.strike ?? omen.strike ?? (written ? {} : guess.strike),
    unknown: patch.unknown ?? (written ? [] : guess.unknown),
    once: patch.once ?? omen.once ?? false,
    lasting: patch.lasting ?? omen.lasting,
    harderEvery: patch.harderEvery ?? omen.harderEvery,
    effect: omen.effect ?? '',
    level: omen.level,
    why: omen.why ?? '',
  };
}

/** 名字对应哪几条：写了编号就是那一条，没写就是所有同名的。 */
function indexesOf(name, moves) {
  const exact = moves.findIndex(({ key }) => key === name);
  return exact >= 0 ? [exact] : moves.flatMap((move, i) => (move.name === name ? [i] : []));
}

/** 时机里提到的其他预兆换成序号，要累计的东西登记进 watches。 */
function linkTriggers(moves, omens, watch) {
  const link = (trigger, at) => {
    if (trigger.type === 'after') {
      const { name, prior, ...rest } = trigger;
      const priors = prior ? [omens.indexOf(prior)] : indexesOf(name, moves).filter((i, _, all) => all.length === 1 || i < at);
      return { ...rest, priors };
    }
    if (trigger.type === 'dealt') return { ...trigger, watches: trigger.anyOf.map((condition) => watch(condition, false)) };
    return trigger;
  };
  return moves.map((move, at) => ({ ...move, when: move.when.map((trigger) => link(trigger, at)) }));
}

/* ---------- 整个 Boss ---------- */

/**
 * @param {import('../../data/library.js').GuideBoss} guide
 * @param {object} profile 见 pack.js 的 profileRule
 * @returns {Foe}
 */
export function toFoe(guide, profile) {
  const hp = profile.hp ?? guide.hp.at(-1);
  const keys = keysOf(guide.omens.map(({ zh }) => zh));
  const patches = profile.omens ?? {};
  const bare = guide.omens.map((omen, i) => toMove(omen, keys[i], patches[keys[i]] ?? patches[omen.zh]));

  const watches = [];
  const watch = (condition, perTurn) => watches.push({ condition, perTurn }) - 1;
  const moves = linkTriggers(bare, guide.omens, watch);
  const rules = profile.rules.map((rule) => ({
    ...rule,
    ...(rule.omens && { moves: rule.omens.flatMap((name) => indexesOf(name, moves)) }),
    ...(rule.each && { watch: watch(rule.each, false) }),
    ...(rule.when?.unless && { unless: watch(rule.when.unless, true) }),
  }));
  const required = moves.flatMap(({ variants }) => variants.flat().flatMap(({ statuses = [] }) => statuses));
  const defense = profile.defense ?? BOSS_DEFENSE[guide.id]?.value;
  const ceiling = profile.ceiling ?? BOSS_CEILING[guide.id];
  return {
    id: guide.id,
    name: guide.zh,
    original: guide.names[0],
    element: profile.element ?? 'none',
    hp,
    attack: profile.attack ?? DEFAULTS.attack,
    defense: defense ?? DEFAULT_DEFENSE,
    ceiling: ceiling ?? DEFAULT_CEILING,
    resist: profile.resist ?? DEFAULTS.resist,
    // 预兆要求附加的弱体，敌人肯定吃。
    immune: (profile.immune ?? HARD_CONTROL).filter((id) => !required.includes(id)),
    ct: profile.ct === undefined ? DEFAULTS.ct : profile.ct,
    keepsCt: profile.keepsCt ?? false,
    normal: profile.normal === null ? null : { ...NORMAL_ATTACK, ...profile.normal },
    phases: [...profile.phases].sort((a, b) => b.below - a.below).map((phase) => (phase.normal ? { ...phase, normal: { ...NORMAL_ATTACK, ...phase.normal } } : phase)),
    marks: completeMarks(profile.marks, [moves, rules]),
    rules,
    locks: profile.locks.map(({ at, until }) => ({ at, moves: indexesOf(until, moves) })),
    moves,
    watches,
    legacy: guide.legacy,
    tips: guide.tips ?? [],
    notes: profile.notes,
    assumed: [
      profile.element === undefined && '属性',
      profile.attack === undefined && '普攻伤害',
      defense === undefined && '防御值',
      ceiling === undefined && '单次伤害封顶',
      profile.ct === undefined && 'CT',
      profile.resist === undefined && '弱体耐性',
    ].filter(Boolean),
    ...(profile.image && { image: profile.image }),
  };
}

/** 策略库里的 Boss。资料是跟插件一起发布的，写错了测试会报，这里不用再处理问题。 */
export const libraryFoe = (guide) => toFoe(guide, check(profileRule, BOSS_PROFILES[guide.id] ?? {}, guide.zh).value);

/** 资料包里的 Boss：guide 是预兆，其余和策略库的练习场资料一样。 */
export const packFoe = ({ guide, ...boss }) => toFoe(guide, { ...boss, hp: boss.hp });

/** @returns {{id: string, name: string, build: () => Foe}[]} */
export const libraryFoes = () => LIBRARY.map((guide) => ({ id: guide.id, name: guide.zh, build: () => libraryFoe(guide) }));

/** 现在这个 HP 时的攻击、防御、普攻方式和 CT。 */
export function phaseAt(foe, hpPercent) {
  const { attack, defense, normal, ct } = foe;
  const passed = foe.phases.filter(({ below }) => inRange({ from: below, to: 0 }, hpPercent));
  return Object.assign({ attack, defense, normal, ct }, ...passed);
}
