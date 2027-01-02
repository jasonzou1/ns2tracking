/**
 * 每样东西用哪张图：玩家指定的优先，其次是资料包里写的、在战斗里见过的编号，最后是资料库里写着的游戏编号。
 * 都没有就是 null，界面上用名字代替。
 */
import { splitKey } from '../cache/image-key.js';
import { entryIn } from '../library/listed.js';
import { iconKey } from './status-icons.js';

/** 编队里的四种东西，图片分别是哪一种。 */
export const IMAGE_KINDS = { characters: 'npc', weapons: 'weapon', summons: 'summon', bosses: 'enemy' };
/** 大张的立绘是这几种尺寸；背景是不是透明的，要看了图才知道。 */
const LARGE = ['sd', 'zoom', 'b'];
/** 玩家自己的图片文件。 */
export const CUSTOM = 'custom';

/** 同一件东西不管选了哪种形态，都用同一张图。 @param {keyof typeof IMAGE_KINDS} kind @param {string} id */
export const faceKey = (kind, id) => `${kind} ${entryIn(id) ?? id}`;

/**
 * @param {object} parts
 * @param {import('../cache/image-index.js').Finder} parts.index
 * @param {Record<string, string>} parts.chosen 玩家指定的：faceKey → 图片的键
 * @param {ReturnType<typeof import('./own.js').belongingsOf>|null} [parts.own]
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>|null} [parts.library]
 * @param {Record<string, import('../pages/encounters.js').SeenBoss>} [parts.bosses] 打过的 Boss
 * @param {(kind: keyof typeof IMAGE_KINDS, id: string) => {image?: string, skills?: {image?: string}[]}|null|undefined} [parts.written] 资料包里的这件东西
 * @param {Map<string, string[]>} [parts.statusIcons] 见 status-icons.js
 */
export function createFaces({ index, chosen, own = null, library = null, bosses = {}, written = () => null, statusIcons = new Map() }) {
  const seen = new Map();
  for (const kind of ['characters', 'summons']) {
    // 同一个资料库角色对上好几个自己的（不同立绘）时，用最近见过的。
    for (const item of own?.[kind] ?? []) if (!seen.has(faceKey(kind, item.id))) seen.set(faceKey(kind, item.id), item);
  }

  /** 可能用的编号，前面的优先。 */
  const namesOf = (kind, id) => {
    const entry = entryIn(id);
    const met = kind === 'bosses' ? bosses[id] : seen.get(faceKey(kind, id));
    return [written(kind, id)?.image, ...(met?.images ?? []), entry && library?.find(kind, entry)?.gameId].filter(Boolean);
  };

  /** 主角的图是另一种；Boss 的立绘很少进缓存，用副本列表里的那张。 */
  function standIn(kind, id, names, sizes) {
    if (kind === 'characters') return index.find('leader', names, sizes);
    const quest = kind === 'bosses' && bosses[id]?.quest;
    return quest ? index.find('quest', [quest]) : null;
  }

  return {
    /** 动画文件的名字里有编号，主角的要看实战里用的是哪个。 @returns {import('../motion/files.js').Clues} */
    clues(kind, id) {
      const { motion, hit, weapon } = (kind !== 'bosses' && seen.get(faceKey(kind, id))) || {};
      return { images: namesOf(kind, id), motion, hit, weapon };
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
      const names = namesOf('characters', id);
      const large = LARGE.map((size) => index.find(IMAGE_KINDS.characters, names, [size])).filter((key, i) => key && splitKey(key).size === LARGE[i]);
      return [index.find('body', names), ...large].filter(Boolean);
    },
    /** 技能图标。 @param {string} id 角色 @param {number} skill 第几个技能 */
    skill(id, skill) {
      const icon = written('characters', id)?.skills?.[skill]?.image ?? seen.get(faceKey('characters', id))?.icons[skill];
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
    /** 打这个 Boss 时的背景。 */
    background(boss) {
      const name = bosses[boss]?.background;
      return name ? index.exact('background', name) : null;
    },
  };
}
