/**
 * 把编队页读到的队伍、见过的角色、玩家自己填的数值，拼成计算器要的输入。
 */
import { measure } from '../contribution.js';
import { elementOf } from '../elements.js';
import { average } from '../learner.js';
import { fingerprint, LEADER, leaderSkills, traitsKey } from '../party.js';
import { entryIn } from '../library/listed.js';
import { characterPicture } from '../pictures.js';
import { parseSkill } from '../skill-parser.js';
import { solveEstimate } from './calculator.js';
import { estimateFromHits } from './from-hits.js';
import { readEffects } from './icons.js';
import { typicalPotency } from './infer.js';

const DAMAGE = { kind: 'damage', source: 'any' };
/** 资料里写着不打伤害的奥义。 */
const NO_DAMAGE = { ...typicalPotency('cas', 1), multiplier: 0, hits: 1 };

/** 不知道的先按常见的 SSR 角色算，玩家可以改。 */
export const TYPICAL_TRAITS = { power: 100, da: 7, ta: 3, charge: 0 };

/** 没读过编队页时，全部手动填写。 */
const BLANK_PARTY = {
  id: 'manual',
  name: '手动填写',
  estimate: { strong: 0, even: 0 },
  effects: [],
  aura: { normal: 0, magna: 0 },
  members: [
    { id: LEADER, name: '主角' },
    { id: 'slot-2', name: '角色 2' },
    { id: 'slot-3', name: '角色 3' },
    { id: 'slot-4', name: '角色 4' },
  ],
};

/** 可以选的队伍，手动填写排在最后。 @param {import('../party.js').Party[]} parties */
export const choicesOf = (parties) => [...parties, BLANK_PARTY];

/**
 * @typedef {object} Edits 玩家对一支队伍做的改动
 * @property {string} basis 改的时候编队页是什么样
 * @property {{attack?: number, weapons: import('./bonuses.js').Totals}} now  更正读到的数值
 * @property {{attack?: number, weapons: import('./bonuses.js').Totals}} next 想试试看的改动
 * @property {Record<string, string>} lineup 换上的角色：前排第几个 → 角色 id
 *
 * @typedef {object} Known 已经知道的东西
 * @property {Record<string, string>} icons 图标 → 它是哪一项加成，见 bonuses.js
 * @property {Record<string, import('../party.js').Character>} roster
 * @property {Record<string, Partial<typeof TYPICAL_TRAITS>>} traits 玩家填过的角色数值，键见 traitsKey
 * @property {Record<'cas'|'skills', Record<string, Partial<Potency>>>} potencies 玩家填过的倍率和上限，键同反推的线索
 * @property {ReturnType<ReturnType<typeof import('./potency.js').createInference>>} inferred 实战反推的倍率
 * @property {ReturnType<typeof import('../pages/abilities.js').writtenPotencies>} [written] 游戏数据里写着的技能倍率
 * @property {import('../learner.js').Learned} learned
 * @property {ReturnType<typeof import('../library/source.js').createSource>|null} [library] 资料库；还没读进来是 null
 * @property {Record<string, {entry?: string, version?: string}>} [matches] 玩家选过的：角色 id → 资料库里的编号和奥义版本，见 source.js
 * @property {import('./observe.js').Battle|null} [battle] 最近一场打出的数字；武器盘没读到的队伍靠它估计
 *
 * @typedef {import('./strikes.js').Potency} Potency
 *
 * @typedef {'typed'|'written'|'library'|'inferred'|'measured'|'typical'|'none'} Basis 倍率是怎么知道的：
 *   玩家填的、游戏数据里写着的、资料库里查到的、实战反推的、反推不了所以用实战平均、还没用过所以按常见的猜、不打伤害
 */

/** 武器盘变了之后，以前填的合计就不适用了；换上的角色照旧。 @returns {Edits} */
export function editsFor(party, saved) {
  const basis = fingerprint(party);
  const isCurrent = saved?.basis === basis;
  return {
    basis,
    now: isCurrent ? saved.now : { weapons: {} },
    next: isCurrent ? saved.next : { weapons: {} },
    lineup: saved?.lineup ?? {},
  };
}

/**
 * 奥义或技能有多强：玩家填的优先，其次是游戏数据里写着的、资料库里的、反推的，再没有就按常见的猜。填了一半的，另一半照旧。
 * @param {object|null} [listed] 资料库里查到的
 */
function potencyOf(book, key, hits, { potencies, inferred, written = () => null }, listed) {
  const [typed, exact, found] = [potencies[book][key], book === 'skills' ? written(key) : null, inferred(book, key)];
  const basis = (typed && 'typed') || (exact && 'written') || (listed && 'library') || (found && 'inferred') || 'typical';
  // 固定伤害不在那几个字段里，照资料库的。
  const base = (exact && { ...exact, flat: listed?.flat }) ?? listed ?? { ...typicalPotency(book, hits), hits, ...found };
  const { multiplier, cap, hits: times, more, flat, curve } = { ...base, ...typed };
  const isOwnCap = typed?.cap !== undefined;
  return { potency: { multiplier, cap, hits: times, ...(curve && !isOwnCap && { curve }), ...(more && { more }), ...(flat && { flat }) }, basis, found };
}

function toTeamSkill({ id, name, text, iconType, recastMax }, listed, known) {
  const { charge, ta, instantCa, caRepeat, multiAttack, hits } = parseSkill(text, iconType);
  const skill = { id, name, recastMax, charge, ta, instantCa, caRepeat, multiAttack, damage: 0 };
  const strength = potencyOf('skills', id, Math.max(1, hits), known, listed?.potency);
  if (strength.basis !== 'typical') return { ...skill, ...strength };
  const samples = known.learned.skills[id]?.samples ?? [];
  // 资料里写着不打伤害，也没有实战记录：不用猜。
  if (samples.length === 0 && listed && listed.potency === null) return { ...skill, potency: null, basis: 'none', found: null };
  if (samples.length === 0) return hits > 0 ? { ...skill, ...strength } : { ...skill, potency: null, basis: 'none', found: null };
  const damage = average(samples, (sample) => measure(DAMAGE, sample));
  return { ...skill, damage, potency: null, basis: damage > 0 ? 'measured' : 'none', found: null };
}

/** 拿去和资料库对号的摘要，见 library/match.js 的 Seen。 @param {{name: string, element?: string, skills?: object[]}} character */
export const seenAs = ({ name, element = '', skills = [] }) => ({
  name,
  element: elementOf(element),
  skills: skills.map(({ text, iconType, recastMax }) => ({ recastMax, hits: parseSkill(text, iconType).hits })),
});

/** 资料库里的这个角色。主角和手动填写的位置没有。 */
function listedAs(id, character, { library, matches = {} }) {
  if (!library || id === LEADER || character.name === undefined) return null;
  return library(id, seenAs(character), matches[id]);
}

/** 资料库里的技能，没带进过战斗的角色用它。 */
function toListedSkill({ name, potency, recastMax, charge, ta, instantCa, caRepeat, multiAttack }, id, known) {
  const skill = { id, name, recastMax, charge, ta, instantCa, caRepeat, multiAttack, damage: 0 };
  return potency ? { ...skill, ...potencyOf('skills', id, potency.hits, known, potency) } : { ...skill, potency: null, basis: 'none', found: null };
}

function toMember(original, replacement, party, known) {
  const isKnown = replacement && (known.roster[replacement] || (known.library && entryIn(replacement)));
  const id = isKnown ? replacement : original.id;
  const character = known.roster[id];
  const key = traitsKey(id, party);
  const isBlank = party === BLANK_PARTY && id === original.id;
  const entry = entryIn(id);
  const listed = entry
    ? known.library(id, { name: '' }, { ...known.matches?.[id], entry })
    : isBlank
      ? null
      : listedAs(id, { ...original, ...character }, known);
  const skills = id === LEADER ? leaderSkills(character, party).skills : (character?.skills ?? []);
  const image = character?.image || (id === LEADER ? party.gear?.leader.image : id === original.id ? original.image : '') || character?.pid;
  return {
    ...TYPICAL_TRAITS,
    ...listed?.traits,
    ...known.traits[key],
    id,
    name: id === original.id ? original.name : (character?.name ?? listed.name),
    pid: character?.pid ?? null,
    picture: characterPicture({ image, pid: listed?.gameId, id }, id === LEADER),
    listed,
    ca: potencyOf('cas', key, 1, known, listed?.id ? (listed.ca ?? NO_DAMAGE) : null),
    skills:
      skills.length > 0
        ? skills.map((skill, i) => toTeamSkill(skill, listed?.skills[i], known))
        : (listed?.skills ?? []).map((skill, i) => toListedSkill(skill, `${id}:${i + 1}`, known)),
  };
}

/** 不知道武器盘时，打过的奥义和技能直接用实战里的平均伤害，玩家自己填了倍率的除外。 @param {import('./from-hits.js').Guess} seen */
function withSeen(member, { cas, skills }) {
  const measured = (own, damage) => (damage && own.basis !== 'typed' ? { ...own, potency: null, basis: 'measured', damage } : own);
  return { ...member, ca: measured(member.ca, cas[member.id]), skills: member.skills.map((skill) => measured(skill, skills[skill.id])) };
}

/**
 * @param {import('../party.js').Party} party
 * @param {Edits} edits
 * @param {Known} known
 */
export function composeSetups(party, edits, known) {
  const { weapons: read, unknown } = readEffects(party.effects, known.icons);
  const members = party.members.map((member, slot) => toMember(member, edits.lineup[slot], party, known));
  const guessed = party.isPartial && known.battle?.party === party.id ? estimateFromHits(known.battle, members) : null;
  const filled = { ...read, ...guessed?.weapons, ...edits.now.weapons };
  const solved = solveEstimate(party.estimate, filled, edits.now.weapons.element);
  const weapons = { ...filled, element: solved.element ?? filled.element ?? 0 };
  const attack = edits.now.attack ?? solved.attack ?? guessed?.attack ?? null;
  const team = guessed ? members.map((member) => withSeen(member, guessed)) : members;
  const next = { attack: edits.next.attack ?? attack, weapons: { ...weapons, ...edits.next.weapons }, members: team };
  return {
    /** 现在的队伍和武器盘。 */
    now: { attack, weapons, members: team },
    /** 改动之后的；没有改动时和 now 一样。 */
    next,
    isChanged: next.attack !== attack || Object.keys(next.weapons).some((key) => next.weapons[key] !== (weapons[key] ?? 0)),
    /** 攻击力是反推出来的，不是玩家填的。 */
    isSolved: edits.now.attack === undefined && solved.attack !== null,
    /** 攻击力和上限是按实战估计的，当时的增益也算在里面；不是的话是 null。 @type {{count: number, hit: number}|null} */
    guessed: guessed && { count: guessed.count, hit: guessed.hit },
    unknown,
  };
}
