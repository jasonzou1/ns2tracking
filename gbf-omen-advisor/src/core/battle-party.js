/**
 * 从进入战斗时的数据里拼出这场带的队伍，不用先打开编队页。
 *
 * 战斗数据里有全部队员、主手武器和六个召唤石，缺的是其他武器和武器技能的合计。
 * 所以和看过的编队对得上时，用看过的那份；对不上的标着 isPartial，要打开一次编队页才补得齐。
 */
import { readMembers, readSkills, readSummons } from './battle-state.js';
import { elementLabel } from './elements.js';
import { bareWeapon, SUB_SUMMON_SLOTS, SUMMON_SLOTS, WEAPON_SLOTS } from './gear.js';
import { isOn } from './pages/read.js';
import { characterId, FRONT_PARTNERS, LEADER, LEADER_NAME, partnersOf } from './party.js';

const SUPPORT = 'supporter';

const toPartner = (member) => ({ id: characterId(member), name: member.name, own: '', image: member.image, element: elementLabel(member.element), awakening: '', hasRing: false });

/** 召唤石的格子，空着的是 null。 */
function readStones(response) {
  const stones = readSummons(response);
  const quick = new Set(Object.values(response.summon ?? {}).flatMap((raw) => (isOn(raw?.is_quick_summon) ? [String(raw.id)] : [])));
  const at = (key) => stones.find((stone) => stone.key === key);
  const own = Array.from({ length: SUMMON_SLOTS }, (_, i) => at(String(i + 1))).map((stone) => (stone ? { id: stone.id, image: stone.image || stone.id, name: stone.name, isQuick: quick.has(stone.id) } : null));
  const support = at(SUPPORT);
  return { own, support: support ? { id: support.id, image: support.image || support.id, name: support.name } : null };
}

/**
 * @param {object} response 进入战斗时的数据
 * @param {string} [place] 进副本时选的是第几组第几队，不知道是空的
 * @returns {import('./party.js').Party|null}
 */
export function readLineup(response, at, place = '') {
  const [leader, ...partners] = response?.player ? readMembers(response) : [];
  if (!leader) return null;
  const weapon = String(response.weapon?.weapon ?? '');
  const { own, support } = readStones(response);
  const party = {
    name: '当前编队',
    place,
    at,
    estimate: { strong: 0, even: 0 },
    effects: [],
    aura: { normal: 0, magna: 0 },
    members: [{ id: LEADER, name: LEADER_NAME }, ...partners.slice(0, FRONT_PARTNERS).map(toPartner)],
    bench: partners.slice(FRONT_PARTNERS).map(toPartner),
    gear: {
      weapons: Array.from({ length: WEAPON_SLOTS }, (_, i) => (i === 0 && weapon ? bareWeapon(weapon, elementLabel(leader.element)) : null)),
      summons: own,
      subSummons: Array(SUB_SUMMON_SLOTS).fill(null),
      leader: {
        job: '',
        image: leader.image,
        skills: readSkills(response.ability)
          .filter(({ member }) => member === leader.index)
          .map(({ abilityId, name }) => ({ id: abilityId, name })),
      },
    },
    support,
    isPartial: true,
  };
  return { id: `battle:${weapon}:${partnersOf(party.members.map(({ id }) => id))}`, ...party };
}
