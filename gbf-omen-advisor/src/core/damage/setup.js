/**
 * 把编队页读到的队伍、见过的角色、玩家自己填的数值，拼成计算器要的输入。
 */
import { measure } from '../contribution.js';
import { average } from '../learner.js';
import { LEADER } from '../party.js';
import { parseSkill } from '../skill-parser.js';
import { solveEstimate } from './calculator.js';

const DAMAGE = { kind: 'damage', source: 'any' };

/** 不知道的先按常见的 SSR 角色算，玩家可以改。 */
export const TYPICAL_TRAITS = { power: 100, da: 7, ta: 3, caMultiplier: 450, caCurve: 'ca', charge: 0 };

/** 图标被指定为「和伤害无关」。 */
export const IRRELEVANT = 'none';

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
 * @property {import('../learner.js').Learned} learned
 */

const fingerprint = ({ estimate, effects }) => [estimate.strong, estimate.even, ...effects.map(({ value }) => value)].join();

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

/** 主角的奥义倍率、攻击力随主手武器变，所以每支队伍分开记；其他角色在哪支队伍里都一样。 */
export const traitsKey = (memberId, party) => (memberId === LEADER ? `${LEADER}:${party.id}` : memberId);

/** 认得的图标归到对应的加成；没指定过含义的列出来问玩家。 */
function readEffects(effects, icons) {
  const weapons = {};
  const unknown = [];
  for (const { icon, value } of effects) {
    const key = icons[icon];
    if (!key) unknown.push({ icon, value });
    else if (key !== IRRELEVANT) weapons[key] = (weapons[key] ?? 0) + value;
  }
  return { weapons, unknown };
}

/** 技能的伤害用实战平均；还没用过的先当作 0，是伤害技能的话记下来提醒玩家。 */
function toTeamSkill({ id, name, text, iconType, recastMax }, learned) {
  const samples = learned.skills[id]?.samples ?? [];
  const { charge, ta, instantCa, hits } = parseSkill(text, iconType);
  const damage = samples.length > 0 ? average(samples, (sample) => measure(DAMAGE, sample)) : 0;
  return { name, recastMax, charge, ta, instantCa, damage, isUnknown: samples.length === 0 && hits > 0 };
}

function toMember(original, replacement, party, { roster, traits, learned }) {
  const id = replacement && roster[replacement] ? replacement : original.id;
  const known = roster[id];
  return {
    ...TYPICAL_TRAITS,
    ...traits[traitsKey(id, party)],
    id,
    name: id === original.id ? original.name : known.name,
    pid: known?.pid ?? null,
    skills: (known?.skills ?? []).map((skill) => toTeamSkill(skill, learned)),
  };
}

/**
 * @param {import('../party.js').Party} party
 * @param {Edits} edits
 * @param {Known} known
 */
export function composeSetups(party, edits, known) {
  const { weapons: read, unknown } = readEffects(party.effects, known.icons);
  const filled = { ...read, ...edits.now.weapons };
  const solved = solveEstimate(party.estimate, filled, edits.now.weapons.element);
  const weapons = { ...filled, element: solved.element ?? filled.element ?? 0 };
  const attack = edits.now.attack ?? solved.attack;
  const members = party.members.map((member, slot) => toMember(member, edits.lineup[slot], party, known));
  const next = { attack: edits.next.attack ?? attack, weapons: { ...weapons, ...edits.next.weapons }, members };
  return {
    /** 现在的队伍和武器盘。 */
    now: { attack, weapons, members },
    /** 改动之后的；没有改动时和 now 一样。 */
    next,
    isChanged: next.attack !== attack || Object.keys(next.weapons).some((key) => next.weapons[key] !== (weapons[key] ?? 0)),
    /** 攻击力是反推出来的，不是玩家填的。 */
    isSolved: edits.now.attack === undefined && solved.attack !== null,
    unknown,
  };
}
