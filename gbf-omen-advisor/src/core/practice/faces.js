/**
 * 每样东西用哪张图：玩家指定的优先，其次是资料包里写的、在战斗里见过的编号，最后是资料库里写着的游戏编号。
 * 都没有就是 null，界面上用名字代替。战斗动画也按同样的编号找。
 */
import { BOSS_IMAGES } from '../../data/boss-images.js';
import { splitKey } from '../cache/image-key.js';
import { entryIn, plainId } from '../library/listed.js';
import { iconKey } from './status-icons.js';

/** 编队里的四种东西，图片分别是哪一种。 */
export const IMAGE_KINDS = { characters: 'npc', weapons: 'weapon', summons: 'summon', bosses: 'enemy' };
/** 大张的立绘是这几种尺寸；背景是不是透明的，要看了图才知道。 */
const LARGE = ['sd', 'zoom', 'b'];
/** 玩家自己的图片文件。 */
export const CUSTOM = 'custom';

/** 同一件东西不管选了哪种形态、练到几级，都用同一张图。 @param {keyof typeof IMAGE_KINDS} kind @param {string} id */
export const faceKey = (kind, id) => `${kind} ${entryIn(id) ?? plainId(id)}`;

/**
 * @param {object} parts
 * @param {import('../cache/image-index.js').Finder} parts.index
 * @param {Record<string, string>} parts.chosen 玩家指定的：faceKey → 图片的键
 * @param {ReturnType<typeof import('./own.js').belongingsOf>|null} [parts.own]
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} [parts.library]
 * @param {Record<string, import('../pages/encounters.js').SeenBoss>} [parts.bosses] 打过的 Boss
 * @param {(kind: keyof typeof IMAGE_KINDS, id: string) => {image?: string, skills?: {image?: string}[]}|null|undefined} [parts.written] 资料包里的这件东西
 * @param {Map<string, string[]>} [parts.statusIcons] 见 status-icons.js
 * @param {import('../motion/catalog.js').Catalog|null} [parts.catalog] 服务器上有哪些动画，有的话能补上照编号找不到的
 */
export function createFaces({ index, chosen, own = null, library = null, bosses = {}, written = () => null, statusIcons = new Map(), catalog = null }) {
  const seen = new Map();
  for (const kind of ['characters', 'weapons', 'summons']) {
    // 同一个资料库角色对上好几个自己的（不同立绘）时，用最近见过的。
    for (const item of own?.[kind] ?? []) if (!seen.has(faceKey(kind, item.id))) seen.set(faceKey(kind, item.id), item);
  }

  /** 可能用的编号，前面的优先。 */
  const namesOf = (kind, id) => {
    const entry = entryIn(id);
    const met = kind === 'bosses' ? bosses[id] : seen.get(faceKey(kind, id));
    const number = kind === 'bosses' ? BOSS_IMAGES[id] : entry && library?.find(kind, entry)?.gameId;
    // 没见过的角色不知道是第几张立绘，用最新的；头像和动画要是同一张。
    const newest = kind === 'characters' && number && catalog?.artsOf(number).at(-1);
    return [written(kind, id)?.image, ...(met?.images ?? []), newest || number].filter(Boolean);
  };
  /** 玩家从游戏的图片里指定了哪个编号；没指定、用的是自己的图片文件，都是空的。 */
  const pickedName = (kind, id) => {
    const picked = splitKey(chosen[faceKey(kind, id)] ?? '');
    return picked.kind === IMAGE_KINDS[kind] || (kind === 'characters' && picked.kind === 'leader') ? picked.name : '';
  };
  /** 站在战斗画面里的样子，指定过的先用。 */
  const looksOf = (kind, id) => [...new Set([pickedName(kind, id), ...namesOf(kind, id)].filter(Boolean))];

  /** 技能图标、背景的编号，不知道是空的。 */
  const iconOf = (id, skill) => written('characters', id)?.skills?.[skill]?.image ?? seen.get(faceKey('characters', id))?.icons[skill] ?? '';
  const backgroundOf = (boss) => bosses[boss]?.background ?? '';

  /** 主角的图是另一种；Boss 的立绘很少进缓存，用副本列表里的那张。 */
  function standIn(kind, id, names, sizes) {
    if (kind === 'characters') return index.find('leader', names, sizes);
    const quest = kind === 'bosses' && bosses[id]?.quest;
    return quest ? index.find('quest', [quest]) : null;
  }

  return {
    /**
     * 动画文件的名字里有编号，主角的要看实战里用的是哪个。
     * @param {keyof typeof IMAGE_KINDS} kind @param {string} id
     * @param {string} [weapon] 主角现在拿着哪把武器，没写就是见到的时候拿的
     * @returns {import('../motion/files.js').Clues}
     */
    clues(kind, id, weapon) {
      const met = (kind !== 'bosses' && seen.get(faceKey(kind, id))) || {};
      // 换了一张立绘，实战里见过的就不是这个样子的了。
      const picked = pickedName(kind, id);
      const isOther = picked !== '' && !met.motion?.includes(picked.split('_')[0]);
      const only = (name) => (name && !isOther ? [name] : []);
      const clues = { images: looksOf(kind, id), looks: only(met.motion), hits: only(met.hit), weapon: weapon || met.weapon };
      return kind === 'characters' && catalog ? catalog.complete(clues) : clues;
    },
    /** @param {keyof typeof IMAGE_KINDS} kind @param {string} id @param {string[]} [sizes] 先找这几种尺寸 */
    of(kind, id, sizes = []) {
      const [picture, , picked] = (chosen[faceKey(kind, id)] ?? '').split('/');
      // 指定的那张后来被清空了，就照没指定过的找。
      const found = picked && index.find(picture, [picked], sizes);
      if (found) return found;
      const names = namesOf(kind, id);
      return index.find(IMAGE_KINDS[kind], names, sizes) ?? standIn(kind, id, names, sizes);
    },
    /** 角色的立绘，可能有好几张。 @param {string} id @returns {string[]} */
    standing(id) {
      const names = looksOf('characters', id);
      const large = LARGE.map((size) => index.find(IMAGE_KINDS.characters, names, [size])).filter((key, i) => key && splitKey(key).size === LARGE[i]);
      return [index.find('body', names), ...large].filter(Boolean);
    },
    iconOf,
    /** 技能图标。 @param {string} id 角色 @param {number} skill 第几个技能 */
    skill(id, skill) {
      const icon = iconOf(id, skill);
      return icon ? index.find('ability', [icon]) : null;
    },
    /** 状态图标。 @param {string} status @param {string} [element] */
    status(status, element) {
      for (const name of statusIcons.get(iconKey(status, element)) ?? []) {
        const key = index.exact('status', name);
        if (key) return key;
      }
      return null;
    },
    /** 全部认得的状态图标，同一种状态的几个编号放在一起。 @returns {string[][]} */
    statusNames: () => [...statusIcons.values()],
    backgroundOf,
    /** 打这个 Boss 时的背景。 */
    background(boss) {
      const name = backgroundOf(boss);
      return name ? index.exact('background', name) : null;
    },
  };
}
