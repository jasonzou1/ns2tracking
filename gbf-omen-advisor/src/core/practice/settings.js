/**
 * 练习场记着的东西：排好的编队、选的 Boss、改过的数值、指定的图片。存在本机，备份时也在里面。
 */
import { AUTO_LEVEL } from './grid.js';
import { DEFAULT_OPTIONS, MEMBER_SLOTS, SUMMON_SLOTS, WEAPON_SLOTS } from './setup.js';

/**
 * @typedef {object} Settings
 * @property {string} boss 空的就跟着最近打过的
 * @property {import('./setup.js').Team|null} team 自己排的；null 是跟着游戏里现在用的队伍，还没读到时照 Boss 的属性用示例队伍
 * @property {{name: string, team: import('./setup.js').Team}[]} teams 存下来的编队
 * @property {Record<string, object>} tune   Boss → 改过的数值，见 tune.js
 * @property {import('./setup.js').Options} options
 * @property {Record<string, string>} faces  指定的图片，见 faces.js
 * @property {'slow'|'fast'|'none'} speed    画面播放得多快
 * @property {boolean} hidesOffer 缺素材的时候不再提示下载
 */

/** @returns {Settings} */
export const emptyPractice = () => ({ boss: '', team: null, teams: [], tune: {}, options: structuredClone(DEFAULT_OPTIONS), faces: {}, speed: 'fast', hidesOffer: false });

const SLOTS = { members: MEMBER_SLOTS, weapons: WEAPON_SLOTS, summons: SUMMON_SLOTS, mainHand: 1 };
const TOTALS = { element: 'fire', attack: 50_000, hp: 20_000, bonuses: {} };

/** 缺的补上，这样旧版本存的、别人给的编队也能用。召唤石以前只有 6 格。 @returns {import('./setup.js').Team} */
export const completeTeam = (team = {}) => ({
  ...Object.fromEntries(Object.entries(SLOTS).map(([key, length]) => [key, Array.from({ length }, (_, i) => team[key]?.[i] ?? null)])),
  grid: team.grid === 'totals' ? 'totals' : 'weapons',
  totals: { ...TOTALS, ...team.totals },
  skillLevel: team.skillLevel ?? AUTO_LEVEL,
  typed: team.typed ?? {},
  leader: team.leader ?? null,
});

/** @param {Partial<Settings>} [saved] @returns {Settings} */
export function completePractice(saved = {}) {
  const blank = emptyPractice();
  return {
    ...blank,
    ...saved,
    team: saved.team ? completeTeam(saved.team) : null,
    teams: (saved.teams ?? []).map(({ name, team }) => ({ name, team: completeTeam(team) })),
    options: { ...blank.options, ...saved.options, potions: { ...blank.options.potions, ...saved.options?.potions } },
  };
}
