/**
 * 编队页：游戏打开编队页时，服务器会返回整支队伍的数据，这里取出计算伤害用得到的部分。
 * 另外记下见过的角色和他们的技能，配队时可以直接选。
 */
import { elementLabel } from './elements.js';
import { AWAKENINGS, readGear } from './gear.js';
import { isOn, toNumber } from './pages/read.js';
import { findNumbers, normalizeText } from './text.js';

const MAX_PARTIES = 12;
const MAX_CHARACTERS = 80;
/** 主角带过的技能组合记几种。 */
const MAX_SETS = 12;
/** 前排除了主角还有三个人，后面的是后备。 */
export const FRONT_PARTNERS = 3;

/** 主角没有角色编号，用这个代替。 */
export const LEADER = 'leader';
export const LEADER_NAME = '主角';

/**
 * @typedef {{id: string, name: string}} PartyMember
 * @typedef {PartyMember & {own: string, image: string, element: string, awakening: string, hasRing: boolean, stars?: number|null, level?: number|null}} Partner
 *   own 见 pages/characters.js；stars 是突破到几星，6 是超越
 *
 * @typedef {object} Party
 * @property {string} id
 * @property {string} name
 * @property {string} place   第几组第几队，伤害试算和选召唤石的页面用它指明是哪支队伍
 * @property {number} at      什么时候读到的
 * @property {{strong: number, even: number}} estimate 预测伤害：对有利属性、对普通属性
 * @property {{icon: string, value: number, text: string, isMax: boolean}[]} effects 武器技能的合计，游戏只给了图标和数值；text 是带单位的写法
 * @property {{normal: number, magna: number}} aura   加护合计，300 表示 +300%
 * @property {(PartyMember|Partner)[]} members 前排，第一个是主角
 * @property {Partner[]} bench                 后备
 * @property {import('./gear.js').Gear} gear
 * @property {{id: string, image: string}|null} support 伤害试算里选的好友召唤石
 * @property {Party|null} [before] 上一次改动之前的样子
 * @property {boolean} [isPartial] 从战斗数据里拼出来的：武器只有主手那把，没有武器技能的合计，见 battle-party.js
 *
 * @typedef {object} Character 见过的角色
 * @property {string} name
 * @property {string} [element] 「火」这样的写法
 * @property {string|null} pid 学习记录里用的编号，没一起进过战斗时是 null
 * @property {string} [image]  立绘的编号
 * @property {string} [motion] 战斗里的动画是哪个文件
 * @property {string} [hit]    普攻打中时的特效是哪个文件
 * @property {number} [hp]     最近一场战斗的最大 HP
 * @property {Skill[]} skills
 * @property {Skill[][]} [sets] 主角每支队伍带的技能可以不同，带过的组合都记着，最近的在前
 * @property {Skill[]} [pages] 主角的：编队页、职业页上看过的技能，没带进过战斗的也在里面，见 pages/abilities.js
 * @property {number} at
 *
 * @typedef {{id: string, name: string, text: string, iconType: number, recastMax: number, icon?: string}} Skill
 */

const number = (value) => findNumbers(normalizeText(value))[0]?.value ?? 0;

/** 改过武器还没保存时，新的数值在 after_damage_info 里，平时是空的。 */
function readDamageInfo({ damage_info: saved, after_damage_info: edited }) {
  return Object.keys(edited ?? {}).length > 0 ? edited : saved;
}

/** @returns {Party|null} 不是编队页的数据，或者格式和预想的不一样 */
export function readParty(response, at) {
  const deck = response?.deck;
  const info = deck?.pc && readDamageInfo(deck.pc);
  if (!info) return null;
  const { weapon_skill_enhance: normal, weapon_skill_enhance_magna: magna } = info.weapon_skill_enhance_param ?? {};
  const partners = Object.values(deck.npc ?? {}).map((npc) => readPartner(npc ?? {}));
  return {
    id: [deck.combination_group_id, deck.combination_id, deck.priority].join('-'),
    name: normalizeText(deck.name) || '未命名队伍',
    place: String(deck.priority ?? ''),
    at,
    estimate: { strong: number(info.assumed_advantage_damage), even: number(info.assumed_normal_damage) },
    effects: (info.effect_value_info ?? []).map(({ icon_img: icon, value, is_max: isMax }) => ({ icon: String(icon), value: number(value), text: normalizeText(value), isMax: isOn(isMax) })),
    aura: { normal: number(normal), magna: number(magna) },
    members: [{ id: LEADER, name: LEADER_NAME }, ...partners.slice(0, FRONT_PARTNERS).filter(Boolean)],
    bench: partners.slice(FRONT_PARTNERS).filter(Boolean),
    gear: readGear(deck.pc),
    support: null,
  };
}

const readPartner = ({ master, param }) =>
  master?.id
    ? {
        id: String(master.id),
        name: normalizeText(master.name),
        own: String(param?.id ?? ''),
        image: String(param?.image_id_3 ?? ''),
        element: elementLabel(master.attribute),
        awakening: AWAKENINGS[param?.npc_arousal_form] ?? '',
        hasRing: isOn(param?.has_npcaugment_constant),
        stars: toNumber(param?.evolution),
        level: toNumber(param?.level),
      }
    : null;

/** 战斗里的编号后面带着立绘，例如 `3040036000_02`。 */
export const characterId = ({ index, pid }) => (index === 0 ? LEADER : pid.split('_')[0]);

/** 前排的三个同伴，不管顺序。 @param {string[]} ids 角色编号，第一个是主角 */
export const partnersOf = (ids) => ids.slice(1, FRONT_PARTNERS + 1).sort().join();
const frontOf = ({ members }) => partnersOf(members.map(({ id }) => id));

/** 前排同伴一样的里面，排在最前面的那支。 @param {Party[]} parties @param {string[]} ids 角色编号，第一个是主角 */
export const findPartyOf = (parties, ids) => parties.find((party) => frontOf(party) === partnersOf(ids)) ?? null;

/** 这场战斗带的是哪支队伍。 */
export const findParty = (parties, { members }) => findPartyOf(parties, members.map(characterId));

/** 武器盘有没有变过，看这一串就知道。 @param {Party} party */
export const fingerprint = ({ estimate, effects }) => [estimate.strong, estimate.even, ...effects.map(({ value }) => value)].join();

/** 队员、武器、召唤石都一样的，算同一套。 @param {Party} party */
export const lineupOf = ({ members, bench, gear, support }) =>
  [...members, ...bench, ...gear.weapons, ...gear.summons, ...gear.subSummons, support].map((item) => item?.id ?? '').join();

/** 主角的奥义倍率、攻击力随主手武器变，所以每支队伍分开记；其他角色在哪支队伍里都一样。 */
export const traitsKey = (memberId, party) => (memberId === LEADER ? `${LEADER}:${party.id}` : memberId);

/** 最近看过的排在前面。 @param {Party[]} parties */
export const rememberParty = (parties, party) => [party, ...parties.filter(({ id }) => id !== party.id)].slice(0, MAX_PARTIES);

/** 后备和倒下的人，游戏不给技能，这时不写，免得冲掉以前记下的。 */
function skillsOf(skills, index) {
  const own = skills.filter((skill) => skill.member === index).map(({ id, name, text, iconType, recastMax, icon }) => ({ id, name, text, iconType, recastMax, icon }));
  return own.length > 0 ? { skills: own } : {};
}

/** 这场战斗里的角色，连同技能。 */
export const charactersIn = ({ members, skills }) =>
  members.map((member) => ({
    id: characterId(member),
    name: member.index === 0 ? LEADER_NAME : member.name,
    ...(elementLabel(member.element) && { element: elementLabel(member.element) }),
    pid: member.pid,
    image: member.image,
    ...(member.motion && { motion: member.motion, hit: member.hit }),
    hp: member.hpMax,
    ...skillsOf(skills, member.index),
  }));

const namesOf = (skills) => skills.map(({ name }) => name).join();
const rememberSet = (sets = [], skills = []) => (skills.length > 0 ? [skills, ...sets.filter((other) => namesOf(other) !== namesOf(skills))].slice(0, MAX_SETS) : sets);

/**
 * 主角在这支队伍里带的技能。编队页上写着名字，说明从带过的组合里找；没带进过战斗的，用编队页、职业页上看到的。
 * @param {Character|undefined} leader
 * @param {Party} party
 * @returns {{skills: Skill[], missing: string[]}} missing 是没见过说明的；一个都没见过时，先用最近一场带的
 */
export function leaderSkills(leader, party) {
  const { jobSkill, skills: chosen = [] } = party.gear?.leader ?? {};
  const wanted = [jobSkill, ...chosen.map(({ name }) => name)].filter(Boolean);
  const { skills: latest = [], sets = [], pages = [] } = leader ?? {};
  const worn = [latest, ...sets].find((skills) => wanted.every((name) => skills.some((skill) => skill.name === name)));
  if (worn) return { skills: worn, missing: [] };
  const seen = [latest, ...sets, pages].flat();
  const found = wanted.map((name) => seen.find((skill) => skill.name === name));
  const skills = found.filter(Boolean);
  return { skills: skills.length > 0 ? skills : latest, missing: wanted.filter((_, i) => !found[i]) };
}

/**
 * 记下见过的角色（原地修改）。编队页上只有名字，技能要进过战斗才知道，所以和以前记的合并。
 * @param {Record<string, Character>} roster
 */
export function rememberCharacters(roster, characters, at) {
  for (const { id, ...character } of characters) {
    roster[id] = { pid: null, skills: [], ...roster[id], ...character, at };
    if (id === LEADER) roster[id].sets = rememberSet(roster[id].sets, character.skills);
  }
  const oldestFirst = Object.keys(roster).sort((a, b) => roster[a].at - roster[b].at);
  for (const id of oldestFirst.slice(0, -MAX_CHARACTERS)) delete roster[id];
}
