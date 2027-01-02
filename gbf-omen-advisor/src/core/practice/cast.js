/**
 * 一场战斗里有谁，各用哪些图和动画。战斗画面照这个找，下载也照这个要。
 */

/**
 * @typedef {import('../motion/files.js').Clues} Clues
 * @typedef {ReturnType<typeof import('./faces.js').createFaces>} Faces
 *
 * @typedef {object} Cast
 * @property {{clues: Clues, skills: number, icons: string[]}[]} people skills 是有几个技能，icons 是知道的技能图标
 * @property {{clues: Clues, background: string}[]} foes background 是空的表示不知道
 * @property {Clues[]} summons
 * @property {string[]} weapons    武器盘上每一把的编号，主手在最前面
 * @property {string[][]} statuses 状态图标，每种状态可能有几个编号
 */

/** 主角的动画和奥义要看手上拿什么，别人不用。 @param {Faces} faces @param {import('./setup.js').Setup} setup @param {number} index 第几个队员 @returns {string} */
export function weaponOf(faces, { units, mainHand }, index) {
  const { leader, id } = units[index];
  if (!leader) return '';
  return (mainHand && faces.clues('weapons', mainHand).images[0]) || faces.clues('characters', id).weapon || '';
}

/** @param {Faces} faces @param {import('./setup.js').Setup} setup @param {import('./setup.js').Team} team @returns {Cast} */
export function castOf(faces, setup, team) {
  const held = team.grid === 'totals' ? (team.mainHand ?? []) : team.weapons;
  const isKnown = (value) => Boolean(value);
  return {
    people: setup.units.map(({ id, skills }, i) => ({ clues: faces.clues('characters', id, weaponOf(faces, setup, i)), skills: skills.length, icons: skills.map((_, skill) => faces.iconOf(id, skill)).filter(isKnown) })),
    foes: setup.foes.map(({ id }) => ({ clues: faces.clues('bosses', id), background: faces.backgroundOf(id) })),
    summons: setup.summons.map(({ id }) => faces.clues('summons', id)),
    weapons: held.filter(isKnown).flatMap((id) => faces.clues('weapons', id).images.slice(0, 1)),
    statuses: faces.statusNames(),
  };
}
