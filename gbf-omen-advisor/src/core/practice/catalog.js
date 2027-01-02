/**
 * 练习场里能选的东西：资料包写的，和资料库里的全部角色、武器、召唤石。
 * 资料库有几千条，用到哪条才转换哪条。
 */
import { entryIn, measuresIn, optionsIn, plainId } from '../library/listed.js';
import { unlistedIn, weaponKind } from '../library/unlisted.js';
import { itemFrom, mergeStatuses, optionsOf } from './from-library.js';
import { completeSummon } from './pack.js';

export const KINDS = /** @type {const} */ (['characters', 'weapons', 'summons']);

const NO_READING = '资料库里还没有，多半是刚出的。攻击力和 HP 照编队页的算，别的没有计入';
/** 资料库里没有的，只有数值。 */
const BARE = {
  weapons: ({ gameId, ...item }) => ({ ...item, image: gameId, kind: weaponKind(gameId), skills: [{ name: '', text: '', parts: [], unread: [NO_READING] }] }),
  summons: ({ gameId, ...item }) => completeSummon({ ...item, image: gameId, aura: [], subAura: [], call: { name: item.name, effects: [{ type: 'note', text: '召唤效果不知道' }], recast: 9, opening: 0 }, unread: [{ name: '加护', lines: [NO_READING] }] }),
};

/** 资料库里的武器、召唤石只有英文名，自己有的显示游戏里的名字。 */
const namesIn = (own) =>
  new Map(['weapons', 'summons'].flatMap((kind) => (own?.[kind] ?? []).filter(({ isListed, name }) => isListed && name).map(({ id, name }) => [`${kind} ${entryIn(id)}`, name])));

/**
 * @param {object} parts
 * @param {import('./pack.js').Pack[]} parts.packs 编号重复时用后面的
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} [parts.library]
 * @param {Pick<ReturnType<typeof import('./own.js').belongingsOf>, 'weapons'|'summons'>} [parts.own] 自己的东西，见 own.js
 */
export function createCatalog({ packs, library = null, own }) {
  const names = namesIn(own);
  const written = Object.fromEntries(KINDS.map((kind) => [kind, new Map(packs.flatMap((pack) => pack[kind] ?? []).map((item) => [item.id, item]))]));
  const memo = new Map();

  function convert(kind, id) {
    const { level: _, stage: __, ...strength } = measuresIn(kind, id);
    const known = written[kind].get(plainId(id));
    if (known) return { ...known, ...strength, id };
    const bare = BARE[kind] && unlistedIn(plainId(id));
    if (bare) return BARE[kind]({ attack: 0, hp: 0, ...bare, ...strength, id });
    const entry = entryIn(id);
    return (library && entry && itemFrom(kind, library, entry, id, optionsIn(id), measuresIn(kind, id), names.get(`${kind} ${entry}`))) ?? null;
  }

  /** @param {typeof KINDS[number]} kind @param {string|null} id @returns {object|null} 找不到是 null */
  function find(kind, id) {
    if (!id) return null;
    const exact = written[kind].get(id);
    if (exact) return exact;
    const key = `${kind} ${id}`;
    if (!memo.has(key)) memo.set(key, convert(kind, id));
    return memo.get(key);
  }

  return {
    find,
    /** 资料包里写的。 @param {typeof KINDS[number]} kind */
    written: (kind) => [...written[kind].values()],
    /** 有几种样子可以选的，见 from-library.js；资料包里的只有一种。 */
    optionsOf(kind, id) {
      const entry = id && !written[kind].has(plainId(id)) ? entryIn(id) : null;
      return library && entry ? optionsOf(kind, library, entry, optionsIn(id)) : [];
    },
    /**
     * 一支队伍用到的，给 setup.js 用。
     * @param {import('./setup.js').Team} team
     */
    forTeam({ members, weapons, summons, mainHand = [] }) {
      const ids = { characters: members, weapons: [...weapons, ...mainHand], summons };
      const items = KINDS.map((kind) => [...new Set(ids[kind])].flatMap((id) => find(kind, id) ?? []));
      return {
        ...Object.fromEntries(KINDS.map((kind, i) => [kind, Object.fromEntries(items[i].map((item) => [item.id, item]))])),
        statuses: mergeStatuses([...packs.map(({ statuses }) => statuses ?? {}), ...items.flat().map(({ statuses }) => statuses ?? {})]),
      };
    },
  };
}
