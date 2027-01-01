/**
 * 一样东西该用游戏里的哪张图：只说种类和可能的编号。
 * 有没有导入过这张图、怎么显示由界面管，见 panel/game-image.js。
 */

/**
 * @typedef {object} Picture
 * @property {string} kind    种类，见 cache/image-key.js
 * @property {string[]} names 可能的编号，前面的优先
 * @property {Picture} [or]   都没有时换成这一张
 *
 * @typedef {{name: string, picture: Picture|null}} Person
 */

/** 皮肤的编号写成 `skin/3710178000_01_s1`，文件名里没有前面那截。 */
const clean = (name) => String(name ?? '').replace(/^skin\//, '');

/** 一个编号都没有时是 null。 @returns {Picture|null} */
function pictureOf(kind, names, or = null) {
  const known = [...new Set(names.map(clean).filter((name) => /^\d/.test(name)))];
  if (known.length === 0) return or;
  return { kind, names: known, ...(or && { or }) };
}

/**
 * 角色。换了皮肤时图片的编号和角色的不一样，有图片编号就先用它；主角的图是另一种，按职业分。
 * @param {{id?: string, pid?: string|null, image?: string}} character
 */
export const characterPicture = ({ id, pid, image }, isLeader = false) => pictureOf(isLeader ? 'leader' : 'npc', [image, pid, id]);

/** 战斗里的角色，第一个是主角。 @param {{index: number, name: string, pid: string, image: string}} member @returns {Person} */
export const personOf = (member) => ({ name: member.name, picture: characterPicture(member, member.index === 0) });

/** @param {{id: string, image?: string}} item */
export const weaponPicture = ({ id, image }) => pictureOf('weapon', [image, id]);
/** @param {{id: string, image?: string}} item */
export const summonPicture = ({ id, image }) => pictureOf('summon', [image, id]);

/** @param {string} id 副本的编号 */
export const questPicture = (id) => pictureOf('quest', [id]);
/** 立绘不一定进过缓存，没有时用副本列表里的那张。 @param {{images?: string[], image?: string, questId?: string}} boss */
export const bossPicture = ({ images = [], image, questId }) => pictureOf('enemy', [image, ...images], questPicture(questId));

/** @param {string} [icon] 图标的编号，例如 `2516_3` */
export const skillPicture = (icon) => pictureOf('ability', [icon]);
/** 编号后面的数字是层数或级别。没有这一级的图时用不分级的，不拿别的级别代替。编号里的横线在文件名里没有。 @param {string} id */
export const statusPicture = (id) => pictureOf('status', [id, id.replaceAll('-', ''), id.split(/[_-]/)[0]]);
/** 职业图标。 @param {string|number|null} id */
export const jobPicture = (id) => pictureOf('job', [id]);

/** 直接写着文件名的：武器技能的合计、神器和它的技能、禁祸技能。 @param {'total'|'artifact'|'bonus'|'augment'|'skill'} kind */
export function iconPicture(kind, file) {
  const name = String(file ?? '').split('/').at(-1).replace(/\.\w+$/, '');
  return name ? { kind, names: [name] } : null;
}

/** 掉落的东西，写成「种类/编号」，例如 `item/article/215`；也可能是 `weapon/1040019000` 这样的。 @param {string} [path] */
export function itemPicture(path) {
  const [, kind, name] = /^(item|weapon|summon|npc)\/(.+)$/.exec(path ?? '') ?? [];
  if (!kind) return null;
  return kind === 'item' ? { kind, names: [name] } : pictureOf(kind, [name]);
}
