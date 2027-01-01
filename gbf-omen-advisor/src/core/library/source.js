/**
 * 游戏里见到的角色 → 资料库里的倍率、上限和连击率。认不准的由玩家选，选过的记着。
 */
import { helpOf } from './help.js';
import { outlineOf } from './library.js';
import { fitOf } from './match.js';
import { potencyIn, skillPotency } from './potencies.js';

/** 玩家选了「不用资料」。 */
export const NO_MATCH = '';

/** 奥义的版本叫什么：「5★」「超越 5 段」，有几种形态的再写上形态。 */
export function versionLabel({ stage, form }) {
  const uncap = stage === 0 ? '初始' : stage <= 5 ? `${stage}★` : `超越 ${stage - 5} 段`;
  return form ? `${uncap} · ${form}` : uncap;
}

/**
 * @typedef {object} Source
 * @property {string|null} id     用的是资料库里的哪个角色，没认出来是 null
 * @property {string} name
 * @property {string} [gameId]    游戏里的编号
 * @property {boolean} isChosen   是玩家选的
 * @property {{id: string, name: string}[]} choices 可能的几个
 * @property {object|null} ca     见 potencies.js；不打伤害是 null
 * @property {{id: string, label: string}[]} versions 奥义有几个版本时可以选；只有一个就是空的
 * @property {string} version     用的是哪个版本
 * @property {number} form        技能最像第几种形态
 * @property {ListedSkill[]} skills 按顺序
 * @property {{da?: number, ta?: number}} traits
 *
 * @typedef {ReturnType<typeof helpOf> & {name: string, potency: object|null, recastMax: number}} ListedSkill
 */

/** 一场只能用一次的技能，当作间隔很长。 */
const ONCE = 99;

/** @param {ReturnType<typeof import('./library.js').createLibrary>} library */
export function createSource(library) {
  const memo = new Map();
  /**
   * @param {string} id 游戏里的角色编号
   * @param {import('./match.js').Seen} seen
   * @param {{entry?: string, version?: string}} [chosen] 玩家选的角色和奥义版本；entry 是 NO_MATCH 就不用资料
   * @returns {Source}
   */
  return (id, seen, chosen = {}) => {
    const key = JSON.stringify([id, seen, chosen]);
    if (!memo.has(key)) memo.set(key, look(library, id, seen, chosen));
    return memo.get(key);
  };
}

function look(library, id, seen, chosen) {
  const { best, ranked } = library.match({ ...seen, id });
  const pick = chosen.entry === undefined ? best : chosen.entry || null;
  const entry = pick && library.find('characters', pick);
  const found = {
    id: entry?.id ?? null,
    name: entry?.name ?? '',
    gameId: entry?.gameId,
    isChosen: chosen.entry !== undefined,
    choices: ranked.map((each) => ({ id: each.id, name: library.find('characters', each.id).name })),
    ca: null,
    versions: [],
    version: '',
    form: 0,
    skills: [],
    traits: {},
  };
  if (!entry) return found;
  const { ca, forms } = library.read('characters', entry.id);
  // 现在是哪种形态，看技能最像哪一套。
  const fits = forms.map(({ skills }) => fitOf(seen.skills ?? [], skills.map(outlineOf)));
  const form = fits.indexOf(Math.max(...fits));
  const { skills } = forms[form];
  const versions = ca.versions.map((version, i) => ({ id: String(i), label: versionLabel(version), version }));
  const used = versions.find((each) => each.id === chosen.version) ?? versions.find(({ version }) => version === ca.best);
  return {
    ...found,
    ca: used ? potencyIn(used.version.effects, 'cas') : null,
    versions: versions.length > 1 ? versions.map(({ id: key, label }) => ({ id: key, label })) : [],
    version: used?.id ?? '',
    form,
    skills: skills.map((skill) => ({ name: skill.name, potency: skillPotency(skill), recastMax: skill.marks.has('once') ? ONCE : (skill.cooldown.recast ?? 1), ...helpOf(skill.effects) })),
    traits: { ...(entry.da !== null && { da: entry.da }), ...(entry.ta !== null && { ta: entry.ta }) },
  };
}
