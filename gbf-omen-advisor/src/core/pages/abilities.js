/**
 * 角色和主角有哪些技能，连同游戏数据里写着的倍率。点开角色的详细页、看编队、换主角技能时读到。
 * 有了它倍率就不用猜，没带进过战斗的角色也能算。
 */
import { skillIdentity } from '../battle-state.js';
import { copyFields, readPotency } from '../damage/ability-fields.js';
import { elementLabel } from '../elements.js';
import { LEADER, LEADER_NAME } from '../party.js';
import { nameOf, toNumber } from './read.js';

const SLOTS = [1, 2, 3, 4];
const MAX_CHARACTERS = 150;
/** 主角能换的技能很多，见过的都留着。 */
const MAX_LEADER_SKILLS = 100;

/**
 * @typedef {import('../party.js').Skill & {fields: Record<string, string>}} PageSkill fields 见 ability-fields.js
 * @typedef {{name: string, element: string, skills: PageSkill[], at: number}} AbilityOwner
 */

/** 角色的直接写着，主角的写在图标名字里，例如 `ico_3`。 */
const iconTypeOf = ({ icon_type: type, action_icon: icon }) => toNumber(type) ?? toNumber(String(icon ?? '').split('_')[1]) ?? 0;

/** @returns {PageSkill[]} */
const readSkills = (ability) =>
  SLOTS.map((slot) => ability?.[slot])
    .filter((skill) => skill?.action_id)
    .map((skill) => {
      const name = nameOf(skill.name);
      return {
        id: skillIdentity(skill.action_id, name),
        name,
        text: String(skill.comment ?? ''),
        iconType: iconTypeOf(skill),
        recastMax: toNumber(skill.recast) ?? 0,
        icon: String(skill.class_name ?? '').replace(/^ico-ability/, ''),
        fields: copyFields(skill),
      };
    });

/** 看过的角色越来越多时，丢掉最久没看的。 */
function put(state, id, owner) {
  const { [LEADER]: leader, ...characters } = { ...state, [id]: owner };
  const kept = Object.entries(characters).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_CHARACTERS);
  return { ...Object.fromEntries(kept), ...(leader && { [LEADER]: leader }) };
}

/** 打开一次编队页就会来一次，和记着的一样就不用再存。 */
function putLeader(state, ability, now) {
  const skills = readSkills(ability);
  const known = state[LEADER]?.skills ?? [];
  const others = known.filter(({ name }) => !skills.some((skill) => skill.name === name));
  const next = [...skills, ...others].slice(0, MAX_LEADER_SKILLS);
  return JSON.stringify(next) === JSON.stringify(known) ? state : put(state, LEADER, { name: LEADER_NAME, element: '', skills: next, at: now });
}

export const abilities = {
  /** 角色编号 → 技能，主角是 `leader`。 @type {Record<string, AbilityOwner>} */
  initial: {},
  on: {
    character(state, { response }, { now, miss }) {
      const id = response?.master?.id;
      if (!id || !response.ability) return state;
      const skills = readSkills(response.ability);
      if (!skills.some(({ fields }) => fields.type)) miss('技能的倍率');
      return skills.length > 0 ? put(state, String(id), { name: nameOf(response.master.name), element: elementLabel(response.master.attribute), skills, at: now }) : state;
    },
    deck: (state, { response }, { now }) => putLeader(state, response?.deck?.pc?.job?.ability, now),
    job: (state, { response }, { now }) => putLeader(state, response?.job?.ability, now),
  },
};

/** 战斗里主角后三个技能的编号只是第几格。 */
const SLOT_NUMBERS = ['8000', '8001', '8002'];

/**
 * 游戏里写着的倍率。
 * @param {typeof abilities.initial} state
 * @returns {(skillId: string) => ReturnType<typeof readPotency>} 没看过的、看不懂的是 null
 */
export function writtenPotencies(state) {
  const splitId = (id) => [id.split(':', 1)[0], id.slice(id.indexOf(':') + 1)];
  const byNumber = new Map(Object.values(state).flatMap(({ skills }) => skills.map(({ id, fields }) => [splitId(id)[0], fields])));
  const byName = new Map((state[LEADER]?.skills ?? []).map(({ name, fields }) => [name, fields]));
  return (skillId) => {
    const [number, name] = splitId(skillId);
    const fields = SLOT_NUMBERS.includes(number) ? byName.get(name) : byNumber.get(number);
    return fields ? readPotency(fields) : null;
  };
}

const plain = (skills) => skills.map(({ fields: _, ...skill }) => skill);

/**
 * 补上没带进过战斗的角色，技能照详细页上的。主角带哪几个看是哪支队伍，所以看过的技能都放在 pages 里，见 party.js 的 leaderSkills。
 * @param {Record<string, import('../party.js').Character>} roster
 * @param {typeof abilities.initial} state
 */
export function completeRoster(roster, state) {
  const { [LEADER]: leader, ...characters } = state;
  const isNew = ([id, { skills }]) => !(roster[id]?.skills.length > 0) && skills.every(({ text }) => text !== '');
  const added = Object.entries(characters).filter(isNew).map(([id, { skills, ...character }]) => [id, { pid: null, ...character, ...roster[id], skills: plain(skills) }]);
  const dressed = leader && { [LEADER]: { pid: null, name: leader.name, skills: [], at: leader.at, ...roster[LEADER], pages: plain(leader.skills) } };
  return { ...roster, ...Object.fromEntries(added), ...dressed };
}

/** 附在诊断文件里，好核对字段的意思有没有弄错。只有技能的编号和数值。 */
export const describeAbilities = (state) =>
  Object.entries(state)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, 12)
    .map(([owner, { skills }]) => ({ owner, skills: skills.slice(0, 12).map(({ id, fields }) => ({ id, ...fields })) }));
