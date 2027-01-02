/**
 * 游戏里的武器、召唤石 → 编队里用的编号：是资料库里的哪一件、每格技能选了哪种、实际练到什么程度。
 * 编号的写法见 ../library/listed.js；资料库里没有的见 ../library/unlisted.js。
 */
import { elementOf } from '../elements.js';
import { listedId, measuredId } from '../library/listed.js';
import { matchWeapon } from '../library/match-weapon.js';
import { stageAt } from '../library/read-summons.js';
import { unlistedId } from '../library/unlisted.js';
import { slotsOf } from '../library/weapon-slots.js';

const OWN = 'own:';
/** 照游戏里读到的样子写成的角色、召唤石怎么编号。 @param {string} gameId 游戏里的编号 */
export const ownId = (gameId) => OWN + gameId;
export const isOwnId = (id) => id.startsWith(OWN);

/** @typedef {ReturnType<typeof import('../library/library.js').createLibrary>} Library */

/**
 * @param {import('../gear.js').DeckWeapon} weapon
 * @param {Library|null} library
 * @returns {{id: string, isListed: boolean, unsure: number[], weaker: number[]}} unsure、weaker 见 ../library/match-weapon.js
 */
export function weaponId(weapon, library) {
  const entry = library?.byGameId('weapons', weapon.id);
  if (!entry) return { id: measuredId('weapons', unlistedId({ id: weapon.id, name: weapon.name || `武器 ${weapon.id}`, element: elementOf(weapon.element) }), weapon), isListed: false, unsure: [], weaker: [] };
  const { options, unsure, weaker } = matchWeapon(weapon, slotsOf(library.read('weapons', entry.id).skills));
  return { id: measuredId('weapons', listedId(entry.id, options), weapon), isListed: true, unsure, weaker };
}

/**
 * @param {Partial<import('../gear.js').DeckSummon> & {id: string}} stone 好友的只知道编号
 * @param {Library|null} library
 * @param {Record<string, import('../pages/encounters.js').SeenSummon>} [seen] 战斗里见过的，资料库里没有时用它的召唤效果
 * @returns {{id: string, isListed: boolean}}
 */
export function summonId({ id, name, element = '', stars, level, attack, hp }, library, seen = {}) {
  const entry = library?.byGameId('summons', id);
  const bare = entry ? listedId(entry.id) : seen[id] ? ownId(id) : unlistedId({ id, name: name || `召唤石 ${id}`, element: elementOf(element) });
  return { id: measuredId('summons', bare, { stage: Number.isFinite(stars) ? stageAt(stars, level) : null, attack, hp }), isListed: Boolean(entry) };
}
