/**
 * 技能间隔的写法很多：「7 turns (Lvl 55: 6 turns)」「Ready in 5 turns / 16 turns」「-」……
 */

/**
 * @param {string} text
 * @returns {{all: number[], recast: number|null, opening: number}} all 是各个等级的间隔，recast 是练到最高时的；
 *   没有间隔、只能用一次或者看不懂的，recast 是 null。opening 是开场要等几回合
 */
export function readCooldown(text = '') {
  const [, opening] = /Ready in (\d+) turns?/i.exec(text) ?? [];
  const rest = text.replace(/Ready in \d+ turns?/gi, '').replace(/\(\d+-turn cooldown at start of battle\)/gi, '');
  const all = [...rest.matchAll(/(\d+) turns?/gi)].map(([, turns]) => Number(turns));
  return { all, recast: all.at(-1) ?? null, opening: Number(opening ?? 0) };
}
