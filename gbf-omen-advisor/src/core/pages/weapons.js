/**
 * 禁祸武器：正在看的这一页里哪些是，带着什么技能，在第几行第几个。
 *
 * 游戏的武器列表只给编号和图标的文件名。武器的名字在别的页面见过就认得（见 names.js），
 * 技能的名字由玩家自己起。
 */
import { iconPicture, weaponPicture } from '../pictures.js';
import { dig, isOn, listOf, nameOf } from './read.js';

/** 游戏里的武器列表一行 4 个。 */
const PER_ROW = 4;

/**
 * @typedef {object} OdiantWeapon
 * @property {string} id     哪一种武器
 * @property {string} name   大多数时候没有
 * @property {string} skill  技能图标的文件名
 * @property {number} depth  技能的深度
 * @property {string} value  效果的数值，不一定有
 * @property {number} row
 * @property {number} column
 */

function readWeapon(raw, index) {
  if (!isOn(dig(raw, 'param', 'odiant', 'is_odiant_weapon'))) return [];
  const [skill] = listOf(dig(raw, 'param', 'augment_skill_info')).flatMap(listOf).flat();
  const icon = listOf(dig(raw, 'param', 'augment_image'))[0] ?? listOf(dig(raw, 'param', 'augment_skill_icon_image'))[0] ?? '';
  return [
    {
      id: String(dig(raw, 'master', 'id') ?? ''),
      name: nameOf(dig(raw, 'master', 'name')),
      skill: String(icon).split('/').at(-1).replace(/\.\w+$/, '') || String(skill?.skill_id ?? ''),
      depth: Number(skill?.depth) || 0,
      value: String(skill?.show_value ?? ''),
      row: Math.floor(index / PER_ROW) + 1,
      column: (index % PER_ROW) + 1,
    },
  ];
}

export const weapons = {
  initial: {
    /** @type {number|null} */
    at: null,
    /** 这一页一共几把武器。 */
    total: 0,
    /** @type {OdiantWeapon[]} */
    list: [],
    /** 玩家给技能起的名字：图标 → 名字。 */
    skills: {},
  },
  on: {
    weapons(state, { response }, { now, miss }) {
      if (!response?.list) {
        miss('武器列表');
        return state;
      }
      const all = listOf(response.list);
      return { ...state, at: now, total: all.length, list: all.flatMap(readWeapon) };
    },
  },
  actions: {
    /** 空的名字表示删掉。 */
    nameSkill(state, { skill, name }) {
      const { [skill]: _, ...skills } = state.skills;
      return { ...state, skills: name ? { ...skills, [skill]: name } : skills };
    },
  },
};

/** @param {typeof weapons.initial} state @param {import('./names.js').names['initial']} names @param {{id?: string|null, skill?: string|null}} [filter] */
export function viewWeapons(state, names, { id = null, skill = null } = {}) {
  if (state.at === null) return null;
  const items = state.list.map((weapon) => ({
    ...weapon,
    name: names.weapon[weapon.id] || weapon.name || `武器 ${weapon.id}`,
    label: state.skills[weapon.skill] || weapon.value || weapon.skill || '没有技能',
    picture: weaponPicture(weapon),
    icon: iconPicture('augment', weapon.skill),
  }));
  const choices = (list, key, label, picture) => [...new Map(list.map((weapon) => [weapon[key], weapon])).entries()].map(([value, weapon]) => ({ value, text: weapon[label], picture: weapon[picture] }));
  const ofKind = items.filter((weapon) => !id || weapon.id === id);
  return {
    at: state.at,
    total: state.total,
    count: items.length,
    kinds: choices(items, 'id', 'name', 'picture'),
    /** 选了武器之后，只列这种武器有的技能。 */
    skills: choices(ofKind, 'skill', 'label', 'icon'),
    items: ofKind.filter((weapon) => !skill || weapon.skill === skill),
  };
}
