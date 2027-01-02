/**
 * 资料库里没有的武器和召唤石，多半是出得太新：只知道编号、名字、属性和编队页上的数值，技能没有计入。
 * 是什么都写在编号里，「game:1040999000:fire:名字」，这样存下来的编队过后也看得懂。
 */
const UNLISTED = 'game:';

/** @param {{id: string, name: string, element?: string}} item id 是游戏里的编号，element 是 elements.js 的键 */
export const unlistedId = ({ id, name, element = '' }) => UNLISTED + [id, element, encodeURIComponent(name)].join(':');

/** @param {string} id 编队里用的编号，不带后面的数值 @returns {{gameId: string, element: string, name: string}|null} */
export function unlistedIn(id) {
  if (!id.startsWith(UNLISTED)) return null;
  const [gameId, element, name = ''] = id.slice(UNLISTED.length).split(':');
  return { gameId, element, name: decodeURIComponent(name) };
}

/** 武器编号的第五位是种类。 */
const KINDS = ['sword', 'dagger', 'spear', 'axe', 'staff', 'gun', 'melee', 'bow', 'harp', 'katana'];
/** @param {string} gameId */
export const weaponKind = (gameId) => KINDS[gameId[4]] ?? '';
