/**
 * 把自己的东西搬进练习场：打过的战斗里见过的角色、主角现在的技能、带过的召唤石，和读到的编队。
 *
 * 资料库认得的角色用资料库里的倍率；不认得的（包括主角）按游戏里的日文说明写，
 * 倍率用计算页填过的、游戏数据里写着的或者实战反推的，再没有就按常见的算。
 */
import { seenAs } from '../damage/setup.js';
import { elementOf } from '../elements.js';
import { formatCount, formatDamage } from '../labels.js';
import { listedId } from '../library/listed.js';
import { LEADER, leaderSkills } from '../party.js';
import { optionsFrom } from './from-library.js';
import { completeCharacter, completeSummon, SKILL_TYPES } from './pack.js';
import { MEMBER_SLOTS, SUMMON_SLOTS, WEAPON_SLOTS } from './setup.js';

const OWN = 'own:';
/** 自己的角色、召唤石怎么编号。 @param {string} gameId 游戏里的编号 */
export const ownId = (gameId) => OWN + gameId;

/** 一场只能用一次的技能，间隔写得特别长。 */
const ONCE = 999;
/** 没有资料时按常见的 SSR 算。 */
const TYPICAL = { attack: 10_000, hp: 1_900 };
const TYPICAL_LEADER = { attack: 9_000, hp: 2_200 };

/**
 * @typedef {object} OwnItem
 * @property {string} id       编队里用的编号
 * @property {string} gameId
 * @property {string} name     游戏里显示的名字
 * @property {string} element
 * @property {string[]} images 立绘可能用的编号
 * @property {string} [motion] 战斗里的动画是哪个文件
 * @property {string} [hit]    普攻打中时的特效是哪个文件
 * @property {string} [weapon] 主角的主手武器，奥义的动画跟着它走
 * @property {string[]} icons  技能图标的编号，和技能一一对应
 * @property {boolean} isListed 用的是资料库
 * @property {number} at
 *
 * @typedef {(book: 'cas'|'skills', key: string) => {multiplier: number, cap: number, hits?: number}|null} Known 填过的、游戏数据里写着的或者反推的倍率；写着打几下的才有 hits
 *
 * @typedef {object} LeaderKit 主角每支队伍带的技能、主手武器都不一样，所以跟着编队存
 * @property {import('../party.js').Skill[]} skills
 * @property {{multiplier: number, cap: number}|null} ca 填过的或者反推的奥义倍率，不知道是 null
 * @property {string} [weapon] 主手武器的编号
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

/** 按日文说明写成的角色。 @param {Known} known @param {{multiplier: number, cap: number}|null} ca 奥义的倍率 */
function writeCharacter(id, { name, element = '', skills }, known, ca) {
  const isLeader = id === LEADER;
  const written = completeCharacter({
    id: ownId(id),
    name,
    leader: isLeader,
    element: isLeader ? 'any' : elementOf(element) || 'any',
    ...(isLeader ? TYPICAL_LEADER : TYPICAL),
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
    // 自己的召唤石只在直接填合计时用得准：加护和数值都已经算在合计里了。
    attack: 0,
    hp: 0,
    aura: [],
    subAura: [],
    call: { name, text, recast, opening },
    unread: [{ name: '加护', lines: ['只读到召唤效果，加护没有计入'] }],
  });

const iconsOf = (skills) => skills.map(({ icon = '' }) => icon);
const latestFirst = (items) => items.sort((a, b) => b.at - a.at);

/**
 * @param {object} seen
 * @param {Record<string, import('../party.js').Character>} seen.roster
 * @param {Record<string, import('../pages/encounters.js').SeenSummon>} seen.summons
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} seen.library
 * @param {ReturnType<typeof import('../library/source.js').createSource>|null} seen.source
 * @param {Record<string, {entry?: string, version?: string}>} [seen.matches] 玩家在计算页选过的
 * @param {Known} [seen.known]
 * @returns {{characters: OwnItem[], summons: OwnItem[], pack: {characters: object[], summons: object[]}}} pack 给 catalog.js
 */
export function belongingsOf({ roster, summons, library, source, matches = {}, known = () => null }) {
  const pack = { characters: [], summons: [] };
  const characters = Object.entries(roster).map(([id, character]) => {
    const found = source && id !== LEADER ? source(id, seenAs(character), matches[id]) : null;
    if (!found?.id) pack.characters.push(writeCharacter(id, character, known, id === LEADER ? null : known('cas', id)));
    return {
      id: found?.id ? listedId(found.id, optionsFrom(library.read('characters', found.id), found)) : ownId(id),
      gameId: id,
      name: character.name,
      element: elementOf(character.element ?? ''),
      images: [character.image, character.pid, id].filter((image) => image && image !== LEADER),
      ...(character.motion && { motion: character.motion, hit: character.hit }),
      icons: iconsOf(character.skills),
      isListed: Boolean(found?.id),
      hp: character.hp,
      at: character.at,
    };
  });
  const stones = Object.entries(summons).map(([id, summon]) => {
    pack.summons.push(writeSummon(id, summon));
    return { id: ownId(id), gameId: id, name: summon.name, element: summon.element, images: [summon.image, id], icons: [], isListed: false, at: summon.at };
  });
  return { characters: latestFirst(characters), summons: latestFirst(stones), pack };
}

/** 主角换成某支队伍里的样子。 @param {ReturnType<typeof belongingsOf>} own @param {LeaderKit|null|undefined} kit @param {Known} [known] */
export function dressLeader(own, kit, known = () => null) {
  const id = ownId(LEADER);
  const leader = own.characters.find((item) => item.id === id);
  if (!kit || !leader) return own;
  const swap = (items, dressed) => items.map((item) => (item.id === id ? dressed : item));
  return {
    ...own,
    characters: swap(own.characters, { ...leader, icons: iconsOf(kit.skills), weapon: kit.weapon }),
    pack: { ...own.pack, characters: swap(own.pack.characters, writeCharacter(LEADER, { ...leader, element: '', skills: kit.skills }, known, kit.ca)) },
  };
}

/** 资料里没有、但是填过或者反推出来的奥义倍率。 */
const caOf = ({ ca } = {}) => (ca?.potency && ['typed', 'inferred'].includes(ca.basis) ? { multiplier: ca.potency.multiplier, cap: ca.potency.cap } : null);

/**
 * 读到的编队 → 练习场的编队。武器盘用编队页的合计，所以不用一把一把地排。
 * @param {import('../party.js').Party} party
 * @param {{attack: number|null, weapons: object, members: {power: number, ca?: object}[]}} now 计算页整理好的，见 damage/setup.js
 * @param {ReturnType<typeof belongingsOf>} own
 * @param {import('./setup.js').Team} base 读不到的部分照它的
 * @param {import('../party.js').Character} [leaderSeen] 见过的主角，里面有带过的技能
 * @returns {import('./setup.js').Team}
 */
export function teamFrom(party, now, own, base, leaderSeen) {
  const find = (list, id) => list.find(({ gameId }) => gameId === id) ?? null;
  const people = [...party.members, ...party.bench].slice(0, MEMBER_SLOTS).map(({ id }) => find(own.characters, id));
  const leader = people[0] ?? null;
  const attack = now.attack ?? base.totals.attack;
  const known = people.flatMap((person) => person?.hp ?? []);
  const slots = (length, pick) => Array.from({ length }, (_, i) => pick(i) ?? null);
  return {
    ...base,
    members: slots(MEMBER_SLOTS, (i) => (i === 0 ? (leader?.id ?? base.members[0]) : people[i]?.id)),
    summons: slots(SUMMON_SLOTS, (i) => find(own.summons, [...party.gear.summons, party.support][i]?.id)?.id),
    leader: leaderSeen ? { skills: leaderSkills(leaderSeen, party).skills, ca: caOf(now.members[0]), weapon: party.gear.weapons[0]?.id ?? '' } : null,
    // 游戏里的武器在资料库里找不到对应的，以前排的又不是这支队伍的。
    weapons: slots(WEAPON_SLOTS, () => null),
    mainHand: [null],
    grid: 'totals',
    totals: {
      element: elementOf(party.gear.weapons[0]?.element ?? '') || base.totals.element,
      attack,
      hp: known.length > 0 ? Math.round(known.reduce((sum, hp) => sum + hp, 0) / known.length) : base.totals.hp,
      bonuses: { ...now.weapons },
    },
    typed: Object.fromEntries(
      people.flatMap((person, slot) => {
        const typed = { ...(person?.hp && { hp: person.hp }), ...(now.attack && now.members[slot] && now.members[slot].power !== 100 && { attack: Math.round((attack * now.members[slot].power) / 100) }) };
        return Object.keys(typed).length > 0 ? [[slot, typed]] : [];
      }),
    ),
  };
}

const OPEN_PAGE = '在游戏里打开一次这支队伍的编队页，就会换成真正的数值。';

/**
 * 带进来的编队里，哪些是估计的、哪些没带进来，写成几句话。
 * @param {import('../pages/current.js').CurrentParty|{party: import('../party.js').Party}} found
 * @param {ReturnType<typeof import('../damage/setup.js').composeSetups>} setups
 * @param {ReturnType<typeof belongingsOf>} own
 * @param {import('./setup.js').Team} team teamFrom 的结果
 * @param {import('../party.js').Character} [leaderSeen]
 * @returns {string[]}
 */
export function importNotes({ party, isStale = false }, { now, guessed, unknown }, own, team, leaderSeen) {
  const typical = `攻击力先按 ${formatCount(team.totals.attack)} 算`;
  const isSeen = (list) => (item) => list.some(({ gameId }) => gameId === item.id);
  const namesOf = (items) => items.map(({ name, id }) => name || id).join('、');
  const people = [...party.members, ...party.bench].filter(({ id }) => id !== LEADER && !isSeen(own.characters)({ id }));
  const stones = [...party.gear.summons, party.support].filter((stone) => stone && !isSeen(own.summons)(stone));
  return [
    guessed && `武器盘还没读到，攻击力和上限是按最近一场实战估计的：看了 ${guessed.count} 轮普攻，一下约 ${formatDamage(guessed.hit)}，当时的增益也算在里面。${OPEN_PAGE}`,
    !guessed && party.isPartial && `武器盘还没读到，${typical}。${OPEN_PAGE}打过一轮普攻的话，也能按实战估计。`,
    !party.isPartial && !now.attack && `反推不出攻击力，${typical}，可以在「武器盘」里改。`,
    !party.isPartial && unknown.length > 0 && `武器技能的合计有 ${unknown.length} 项不认得，没有算进去。到面板的「计算」页指定之后就会算。`,
    isStale && '后备或者召唤石和看编队页的时候不一样了，武器盘可能也换过。再打开一次编队页就会更新。',
    !leaderSeen && '主角没见过，打过一场战斗才知道带了哪些技能，先用示例的。',
    leaderSeen && !leaderSkills(leaderSeen, party).isKnown && '主角在这支队伍里带的技能没见过说明，先用最近一场带的；用这支队伍打过一场就会换成真正的。',
    people.length > 0 && `没带进来的队员：${namesOf(people)}。一起打过一场才知道技能。`,
    stones.length > 0 && `没带进来的召唤石：${namesOf(stones)}。带进战斗一次才知道召唤效果。`,
  ].filter(Boolean);
}
