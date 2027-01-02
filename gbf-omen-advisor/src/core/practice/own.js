/**
 * 自己的东西：战斗里、编队页和详细页上见过的角色、主角、召唤石、武器，变成练习场能用的样子。
 *
 * 资料库认得的用资料库里的倍率；不认得的（包括主角）按游戏里的日文说明写，
 * 倍率用计算页填过的、游戏数据里写着的或者实战反推的，再没有就按常见的算。
 * 知道实际练到什么程度的，攻击力和 HP 用实际的。
 */
import { seenAs } from '../damage/setup.js';
import { elementOf } from '../elements.js';
import { listedId, measuredId } from '../library/listed.js';
import { stageAt } from '../library/read-summons.js';
import { weaponKind } from '../library/unlisted.js';
import { LEADER } from '../party.js';
import { optionsFrom } from './from-library.js';
import { ownId, summonId, weaponId } from './gear-ids.js';
import { completeCharacter, completeSummon, SKILL_TYPES } from './pack.js';

/** 一场只能用一次的技能，间隔写得特别长。 */
const ONCE = 999;
/** 没有资料时按常见的 SSR 算。 */
const TYPICAL = { attack: 10_000, hp: 1_900 };
/** 主角自己的数值随等级、职业的强化变，哪里都没有写。 */
export const TYPICAL_LEADER = { attack: 9_000, hp: 2_200 };
/** 角色 100 级之后开始超越。 */
const TRANSCEND_FROM = 100;

/**
 * @typedef {object} OwnItem
 * @property {string} id       编队里用的编号
 * @property {string} gameId
 * @property {string} name     游戏里显示的名字
 * @property {string} element
 * @property {string} [kind]   武器的种类
 * @property {string} [note]   武器的等级、自己选的技能，写成几个字
 * @property {string[]} images 立绘可能用的编号
 * @property {string} [motion] 战斗里的动画是哪个文件
 * @property {string} [hit]    普攻打中时的特效是哪个文件
 * @property {string} [weapon] 主角的主手武器，奥义的动画跟着它走
 * @property {string[]} icons  技能图标的编号，和技能一一对应
 * @property {boolean} isListed 用的是资料库
 * @property {boolean} [hasSkills]  知道有哪些技能
 * @property {boolean} [isMeasured] 攻击力和 HP 是实际的
 * @property {number} at
 *
 * @typedef {(book: 'cas'|'skills', key: string) => {multiplier: number, cap: number, hits?: number}|null} Known 填过的、游戏数据里写着的或者反推的倍率；写着打几下的才有 hits
 *
 * @typedef {object} LeaderKit 主角每支队伍带的技能、主手武器都不一样，所以跟着编队存
 * @property {import('../party.js').Skill[]} skills
 * @property {{multiplier: number, cap: number}|null} ca 填过的或者反推的奥义倍率，不知道是 null
 * @property {string} [weapon] 主手武器的编号
 * @property {string} [image]  立绘的编号，里面有职业和武器种类
 * @property {number} [attack] 主角自己的攻击力，不含武器和召唤石
 */

const typeOf = (iconType) => Object.keys(SKILL_TYPES).find((type) => SKILL_TYPES[type] === iconType) ?? 'buff';

/** 知道倍率的，换掉说明里第一份伤害的倍率。 */
function withPotency(skill, potency) {
  const index = skill.effects.findIndex(({ type }) => type === 'damage');
  if (!potency || index < 0) return skill;
  const { multiplier, cap, hits } = potency;
  const exact = { multiplier, cap, ...(hits && { hits }) };
  return { ...skill, effects: skill.effects.map(({ isGuess: _, ...effect }, i) => (i === index ? { ...effect, ...exact } : { ...effect, ...(_ && { isGuess: _ }) })) };
}

/**
 * 按日文说明写成的角色。
 * @param {Known} known
 * @param {{ca?: {multiplier: number, cap: number}|null, attack?: number, hp?: number}} [actual] 奥义的倍率，实际的攻击力和 HP
 */
function writeCharacter(id, { name, element = '', skills }, known, { ca, attack, hp } = {}) {
  const isLeader = id === LEADER;
  const typical = isLeader ? TYPICAL_LEADER : TYPICAL;
  const written = completeCharacter({
    id: ownId(id),
    name,
    leader: isLeader,
    element: isLeader ? 'any' : elementOf(element) || 'any',
    attack: attack ?? typical.attack,
    hp: hp ?? typical.hp,
    skills: skills.map(({ name: title, text, iconType, recastMax }) => ({
      name: title,
      text,
      type: typeOf(iconType),
      opening: 0,
      ...(recastMax >= ONCE ? { recast: 0, uses: 1 } : { recast: recastMax }),
    })),
    ...(ca && { ca: { multiplier: ca.multiplier, cap: ca.cap } }),
  });
  return { ...written, skills: written.skills.map((skill, i) => withPotency(skill, known('skills', skills[i].id))) };
}

/** @param {import('../pages/encounters.js').SeenSummon} summon */
const writeSummon = (id, { name, element, text, recast, opening }) =>
  completeSummon({
    id: ownId(id),
    name,
    element: element || 'none',
    attack: 0,
    hp: 0,
    aura: [],
    subAura: [],
    call: { name, text, recast, opening },
    unread: [{ name: '加护', lines: ['只读到召唤效果，加护没有计入'] }],
  });

const iconsOf = (skills) => skills.map(({ icon = '' }) => icon);
const latestFirst = (items) => items.sort((a, b) => b.at - a.at);

/* ---------- 在哪里见过 ---------- */

const everyone = ({ members, bench }) => [...members, ...bench];

/** 编队页上见过的人也算，技能还不知道。 @returns {Record<string, import('../party.js').Character>} */
function peopleIn(roster, parties) {
  const met = parties.toReversed().flatMap((party) => everyone(party).map(({ id, name, element, image }) => [id, { name, element, image, pid: null, skills: [], at: party.at }]));
  return { ...Object.fromEntries(met), ...roster };
}

/** 每个角色实际练到了什么程度。攻击力和 HP 只有详细页上有，等级、星数编队页上也有。 @returns {Record<string, {level?: number, stars?: number, attack?: number, hp?: number}>} */
function strengthsIn(details, parties) {
  const seen = [...Object.values(details), ...parties.flatMap((party) => everyone(party).map((member) => ({ ...member, at: party.at })))].sort((a, b) => a.at - b.at);
  const strengths = {};
  for (const { id, level, stars, attack, hp } of seen) {
    const known = Object.entries({ level, stars, attack, hp }).filter(([, value]) => Number.isFinite(value));
    strengths[id] = { ...strengths[id], ...Object.fromEntries(known) };
  }
  return strengths;
}

/** 编队页上的武器或者召唤石，最近看过的在前。 @param {(gear: import('../gear.js').Gear) => object[]} pick */
const gearIn = (parties, pick) => parties.flatMap(({ gear, at }) => (gear ? pick(gear).filter(Boolean).map((item) => ({ ...item, at })) : []));

/* ---------- 合在一起 ---------- */

/** 资料库里的哪个角色、哪种形态；知道突破到几星的，奥义照实际的版本。 */
function listedCharacter(found, { stars, level, attack, hp }, library, isVersionChosen) {
  const stage = Number.isFinite(stars) && !isVersionChosen ? stageAt(stars, level, TRANSCEND_FROM) : undefined;
  return measuredId('characters', listedId(found.id, optionsFrom(library.read('characters', found.id), found, stage)), { level, attack, hp });
}

/**
 * @param {object} seen
 * @param {Record<string, import('../party.js').Character>} seen.roster
 * @param {Record<string, import('../pages/encounters.js').SeenSummon>} seen.summons
 * @param {import('../party.js').Party[]} [seen.parties] 看过的编队，最近的在前
 * @param {Record<string, import('../pages/characters.js').OwnCharacter>} [seen.details] 点开过详细页的角色
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} seen.library
 * @param {ReturnType<typeof import('../library/source.js').createSource>|null} seen.source
 * @param {Record<string, {entry?: string, version?: string}>} [seen.matches] 玩家在计算页选过的
 * @param {Known} [seen.known]
 * @returns {{characters: OwnItem[], weapons: OwnItem[], summons: OwnItem[], pack: {characters: object[], summons: object[]}}} pack 给 catalog.js
 */
export function belongingsOf({ roster, summons, parties = [], details = {}, library, source, matches = {}, known = () => null }) {
  const pack = { characters: [], summons: Object.entries(summons).map(([id, summon]) => writeSummon(id, summon)) };
  const strengths = strengthsIn(details, parties);
  const characters = Object.entries(peopleIn(roster, parties)).map(([id, character]) => {
    const found = source && id !== LEADER ? source(id, seenAs(character), matches[id]) : null;
    const strength = strengths[id] ?? {};
    if (!found?.id) pack.characters.push(writeCharacter(id, character, known, { ca: id === LEADER ? null : known('cas', id), ...strength }));
    return {
      id: found?.id ? listedCharacter(found, strength, library, matches[id]?.version !== undefined) : ownId(id),
      gameId: id,
      name: character.name,
      element: elementOf(character.element ?? ''),
      images: [character.image, character.pid, id].filter((image) => image && image !== LEADER),
      ...(character.motion && { motion: character.motion, hit: character.hit }),
      icons: iconsOf(character.skills),
      isListed: Boolean(found?.id),
      hasSkills: Boolean(found?.id) || character.skills.length > 0,
      isMeasured: strength.attack !== undefined,
      hp: character.hp,
      at: character.at,
    };
  });
  return { characters: latestFirst(characters), weapons: weaponsOf(parties, library), summons: stonesOf(parties, summons, library), pack };
}

/** 见过的召唤石：编队页上的知道突破到几星，战斗里的知道召唤效果。 */
function stonesOf(parties, summons, library) {
  const shown = gearIn(parties, ({ summons: own, subSummons }) => [...own, ...subSummons]);
  const stones = { ...Object.fromEntries(shown.toReversed().map((stone) => [stone.id, stone])) };
  for (const [id, summon] of Object.entries(summons)) stones[id] = { id, ...summon, ...stones[id], element: summon.element };
  return latestFirst(
    Object.values(stones).map((stone) => {
      const { id, isListed } = summonId(stone, library, summons);
      const element = library?.byGameId('summons', stone.id)?.element ?? (elementOf(stone.element) || stone.element || 'none');
      return { id, gameId: stone.id, name: stone.name, element, images: [stone.image, stone.id], icons: [], isListed, at: stone.at };
    }),
  );
}

/** 见过的武器，一样的只列一次。 */
function weaponsOf(parties, library) {
  const items = gearIn(parties, ({ weapons }) => weapons)
    .filter(({ name }) => name)
    .map((weapon) => {
      const { id, isListed } = weaponId(weapon, library);
      const note = [weapon.level && `Lv${weapon.level}`, weapon.key].filter(Boolean).join(' · ');
      return { id, gameId: weapon.id, name: weapon.name, element: elementOf(weapon.element) || 'none', kind: weaponKind(weapon.id), note, images: [weapon.image, weapon.id], icons: [], isListed, at: weapon.at };
    });
  return [...new Map(items.toReversed().map((item) => [item.id, item])).values()].reverse();
}

/** 主角换成某支队伍里的样子。 @param {ReturnType<typeof belongingsOf>} own @param {LeaderKit|null|undefined} kit @param {Known} [known] */
export function dressLeader(own, kit, known = () => null) {
  const id = ownId(LEADER);
  const leader = own.characters.find((item) => item.id === id);
  if (!kit || !leader) return own;
  const { skills, weapon, image = '', ca, attack } = kit;
  const swap = (items, dressed) => items.map((item) => (item.id === id ? dressed : item));
  // 换了职业或者武器的种类，最近一场战斗里的样子就不对了。
  const { motion: _, hit: __, ...plain } = leader;
  const look = !image || image === leader.images[0] ? leader : { ...plain, images: [image] };
  return {
    ...own,
    characters: swap(own.characters, { ...look, icons: iconsOf(skills), weapon }),
    pack: { ...own.pack, characters: swap(own.pack.characters, writeCharacter(LEADER, { ...leader, element: '', skills }, known, { ca, attack })) },
  };
}
