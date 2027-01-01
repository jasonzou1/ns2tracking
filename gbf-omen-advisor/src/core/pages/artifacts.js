/**
 * 神器：看哪些值得留，哪些可以清理。
 * 只告诉玩家在第几页第几行，要锁定还是分解，由玩家自己在游戏里点。
 */
import { ARTIFACT_SKILLS } from '../../data/artifact-skills.js';
import { elementLabel } from '../elements.js';
import { characterPicture, iconPicture } from '../pictures.js';
import { dig, isOn, listOf, nameOf, toNumber } from './read.js';

/** 游戏里的神器列表一行 5 个。 */
const PER_ROW = 5;
const SKILL_FIELDS = ['skill1_info', 'skill2_info', 'skill3_info', 'skill4_info'];
/** 前三格的品质最高 5，第四格没有品质。 */
const MAX_QUALITY = 5;
export const WEAPON_KINDS = ['剑', '短剑', '枪', '斧', '杖', '铳', '格斗', '弓', '琴', '刀'];

/** 每种技能的评价。 */
export const VERDICTS = { good: '有用', bad: '没用', keep: '必留' };

/**
 * @typedef {object} ArtifactSkill
 * @property {number} group  见 data/artifact-skills.js
 * @property {string} name   游戏里的名字
 * @property {number} level
 * @property {number|null} quality 1～5，第四格是 null
 * @property {string} value  效果的数值
 * @property {string} [icon] 图标
 *
 * @typedef {object} Artifact
 * @property {string} id
 * @property {string} name
 * @property {string} image   是哪张图
 * @property {string} element
 * @property {string} weapon 武器种类
 * @property {boolean} isLocked
 * @property {boolean} isUnneeded 在游戏里标过「不要」
 * @property {string} owner   装备在谁身上
 * @property {string} ownerImage
 * @property {ArtifactSkill[]} skills
 */

const known = new Map(ARTIFACT_SKILLS.map((skill) => [skill.group, skill]));

function readSkill(raw, index) {
  const id = toNumber(raw?.skill_id);
  if (id === null) return null;
  const group = Math.floor(id / 10);
  const quality = index === SKILL_FIELDS.length - 1 ? null : isOn(raw.is_max_quality) ? MAX_QUALITY : (toNumber(raw.skill_quality) ?? 0);
  return { group, name: nameOf(raw.name) || known.get(group)?.ja || `技能 ${id}`, level: toNumber(raw.level) ?? 0, quality, value: String(raw.effect_value ?? ''), ...(raw.icon_image && { icon: String(raw.icon_image) }) };
}

const readArtifact = (raw) => ({
  id: String(raw.id),
  name: nameOf(raw.name) || '神器',
  image: String(raw.artifact_id ?? ''),
  element: elementLabel(raw.attribute),
  weapon: WEAPON_KINDS[toNumber(raw.kind) - 1] ?? '',
  isLocked: isOn(raw.is_locked),
  isUnneeded: isOn(raw.is_unnecessary),
  owner: nameOf(dig(raw, 'equip_npc_info', 'name')),
  ownerImage: String(dig(raw, 'equip_npc_info', 'image') ?? ''),
  // 还没鉴定的「怪异神器」看不到技能。
  skills: isOn(raw.is_quirk) ? [] : SKILL_FIELDS.map((field, i) => readSkill(raw[field], i)).filter(Boolean),
});

export const artifacts = {
  initial: {
    /** @type {number|null} */
    at: null,
    /** 正在看第几页。 */
    page: 1,
    /** 这一页的神器，按游戏里的顺序。 @type {Artifact[]} */
    list: [],
    /** 这个角色，别的玩家常用哪些技能。 @type {number[]|null} */
    popular: null,
    /** 技能 → 评价。 @type {Record<string, keyof typeof VERDICTS>} */
    rules: {},
    /** 没用的技能有几个以上，就算可以清理。 */
    limit: 3,
  },
  on: {
    artifacts(state, { path, response }, { now, miss }) {
      if (!response?.list) {
        miss('神器列表');
        return state;
      }
      return { ...state, at: now, page: toNumber(/\/list\/(\d+)/.exec(path)?.[1]) ?? 1, list: listOf(response.list).map(readArtifact) };
    },
    artifactMark(state, { request }) {
      const id = String(request?.user_artifact_id);
      const change = {
        ...(request?.is_locked !== undefined && { isLocked: isOn(request.is_locked) }),
        ...(request?.is_unnecessary !== undefined && { isUnneeded: isOn(request.is_unnecessary) }),
      };
      return { ...state, list: state.list.map((artifact) => (artifact.id === id ? { ...artifact, ...change } : artifact)) };
    },
    artifactUsage(state, { response }, { miss }) {
      const filters = listOf(response?.filter_group_list).flatMap(listOf).map((item) => toNumber(item?.filter_id));
      const popular = filters.map((filter) => ARTIFACT_SKILLS.find((skill) => skill.filter === filter)?.group).filter(Boolean);
      if (popular.length === 0) miss('常用的神器技能');
      return { ...state, popular: popular.length > 0 ? [...new Set(popular)] : state.popular };
    },
  },
  actions: {
    /** 评价为空表示取消。 */
    setRule(state, { group, verdict }) {
      const { [group]: _, ...rules } = state.rules;
      return { ...state, rules: verdict ? { ...rules, [group]: verdict } : rules };
    },
    setLimit: (state, limit) => ({ ...state, limit: Math.min(SKILL_FIELDS.length, Math.max(1, Math.round(Number(limit)) || 1)) }),
    load: (state, { rules, limit }) => ({ ...state, rules, limit }),
    forgetPopular: (state) => ({ ...state, popular: null }),
  },
};

/** 按规则看要不要留。 @returns {'keep'|'bad'|null} */
function judge({ skills }, { rules, limit }) {
  const verdicts = skills.map(({ group }) => rules[group]);
  if (verdicts.includes('keep')) return 'keep';
  return verdicts.filter((verdict) => verdict === 'bad').length >= limit ? 'bad' : null;
}

/**
 * @param {typeof artifacts.initial} state
 * @param {{groups?: number[], isAll?: boolean, isBadOnly?: boolean}} [filter]
 *   groups 是想找的技能；isAll 要全部都有，否则有一个就行；isBadOnly 只看可以清理的
 */
export function viewArtifacts(state, { groups = [], isAll = false, isBadOnly = false } = {}) {
  if (state.at === null) return null;
  const items = state.list.map((artifact, i) => ({
    ...artifact,
    row: Math.floor(i / PER_ROW) + 1,
    column: (i % PER_ROW) + 1,
    verdict: judge(artifact, state),
    picture: iconPicture('artifact', artifact.image),
    ownerPicture: characterPicture({ image: artifact.ownerImage }),
    skills: artifact.skills.map((skill) => ({ ...skill, picture: iconPicture('bonus', skill.icon), zh: known.get(skill.group)?.zh ?? '', verdict: state.rules[skill.group] ?? null, isPopular: state.popular?.includes(skill.group) ?? false })),
  }));
  const has = ({ skills }, group) => skills.some((skill) => skill.group === group);
  const isWanted = (artifact) => groups.length === 0 || (isAll ? groups.every((group) => has(artifact, group)) : groups.some((group) => has(artifact, group)));
  return {
    at: state.at,
    page: state.page,
    total: items.length,
    bad: items.filter(({ verdict }) => verdict === 'bad').length,
    items: items.filter((artifact) => isWanted(artifact) && (!isBadOnly || artifact.verdict === 'bad')),
  };
}

/* ---------- 规则的导入导出 ---------- */

/** 别的插件用数字：0 没用、1 有用、2 必留；`limit` 是「多于几个」。 */
const FROM_NUMBER = { 0: 'bad', 1: 'good', 2: 'keep' };

export const rulesAsText = ({ rules, limit }) => JSON.stringify({ ...rules, limit });

/** @returns {{rules: Record<string, keyof typeof VERDICTS>, limit: number}|null} 看不懂时是 null */
export function readRules(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object') return null;
  const entries = Object.entries(raw).filter(([group]) => known.has(Number(group)));
  const isNumeric = entries.some(([, verdict]) => typeof verdict === 'number');
  const rules = Object.fromEntries(entries.map(([group, verdict]) => [group, FROM_NUMBER[verdict] ?? verdict]).filter(([, verdict]) => Object.hasOwn(VERDICTS, verdict)));
  if (Object.keys(rules).length === 0) return null;
  const limit = (toNumber(raw.limit) ?? 3) + (isNumeric ? 1 : 0);
  return { rules, limit: Math.min(SKILL_FIELDS.length, Math.max(1, limit)) };
}
