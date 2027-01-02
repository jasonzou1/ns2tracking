/**
 * 练习场里能选的东西：资料包写的，和资料库里的全部角色、武器、召唤石。
 * 资料库有几千条，用到哪条才转换哪条。
 */
import { entryIn, optionsIn } from '../library/listed.js';
import { itemFrom, mergeStatuses, optionsOf } from './from-library.js';

export const KINDS = /** @type {const} */ (['characters', 'weapons', 'summons']);

/**
 * @param {object} parts
 * @param {import('./pack.js').Pack[]} parts.packs 编号重复时用后面的
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} [parts.library]
 */
export function createCatalog({ packs, library = null }) {
  const written = Object.fromEntries(KINDS.map((kind) => [kind, new Map(packs.flatMap((pack) => pack[kind] ?? []).map((item) => [item.id, item]))]));
  const memo = new Map();

  function convert(kind, id) {
    const entry = entryIn(id);
    return (library && entry && itemFrom(kind, library, entry, id, optionsIn(id))) ?? null;
  }

  /** @param {typeof KINDS[number]} kind @param {string|null} id @returns {object|null} 找不到是 null */
  function find(kind, id) {
    if (!id) return null;
    const own = written[kind].get(id);
    if (own) return own;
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
      const entry = id && !written[kind].has(id) ? entryIn(id) : null;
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
