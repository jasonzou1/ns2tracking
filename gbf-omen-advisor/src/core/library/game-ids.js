/**
 * 资料库里的东西在游戏里是几号。图片、战斗动画都按这个编号起名，战斗里见到的角色也靠它认。
 */

/**
 * @template {{id: string, gameId?: string}} T
 * @param {Record<string, T[]>} data 种类 → 条目
 * @param {Record<string, Record<string, string>>} table 种类 → 资料库的编号 → 游戏的编号；一页写着好几件的，用空格隔开
 * @returns {Record<string, T[]>} 条目写上了 gameId；一页有好几件的是第一件，其余的在 gameIds 里
 */
export function withGameIds(data, table) {
  const number = (kind) => (entry) => {
    const ids = table[kind]?.[entry.id]?.split(' ') ?? [];
    return ids.length === 0 ? entry : { ...entry, gameId: entry.gameId ?? ids[0], ...(ids.length > 1 && { gameIds: ids }) };
  };
  return Object.fromEntries(Object.entries(data).map(([kind, entries]) => [kind, entries.map(number(kind))]));
}
