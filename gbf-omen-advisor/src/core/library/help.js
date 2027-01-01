/**
 * 技能对攻击阶段的帮助：涨多少奥义槽、谁必定三连击、谁马上能放奥义、谁的奥义会再发动一次、谁多打几轮。
 * 格式和 ../skill-parser.js 从日文说明里读出来的一样，计算器两边都能用。
 */

/** 选一个队友的技能，不知道会给谁，不算。 */
const REACH = { self: 'self', party: 'party', everyone: 'party', others: 'others', leader: 'leader' };
/** 对越多人有效越优先。 */
const WIDTH = ['party', 'others', 'leader', 'self'];

/** 一定会有的效果；没有条件的 group 是「发动某某」。 */
const unconditional = (effects) => effects.flatMap((effect) => (effect.type !== 'group' ? effect : effect.when === undefined ? unconditional(effect.effects) : []));

/**
 * @param {object[]} effects 读好的效果
 * @returns {Pick<import('../skill-parser.js').SkillEffect, 'charge'|'ta'|'instantCa'|'caRepeat'|'multiAttack'>}
 */
export function helpOf(effects) {
  const sure = unconditional(effects);
  const reachOf = (status) => {
    const reaches = sure.filter((effect) => effect.type === 'status' && effect.status === status).map(({ target }) => REACH[target]);
    return WIDTH.find((reach) => reaches.includes(reach)) ?? null;
  };
  const charge = { self: 0, party: 0 };
  for (const { type, target, amount } of sure) {
    if (type !== 'charge' || amount <= 0) continue;
    const reach = REACH[target];
    if (reach === 'self') charge.self += amount;
    if (reach === 'party' || reach === 'others') charge.party += amount;
    // 「其他人」不包括自己，自己那份要减回来。
    if (reach === 'others') charge.self -= amount;
  }
  const [thrice, twice] = [reachOf('thrice'), reachOf('again')];
  return {
    charge,
    ta: reachOf('sureTa'),
    instantCa: reachOf('caReady'),
    caRepeat: reachOf('caAgain'),
    multiAttack: thrice ? { reach: thrice, count: 3 } : twice ? { reach: twice, count: 2 } : null,
  };
}
