/**
 * 预兆图鉴：记下每个敌人出现过的预兆、解除条件和没解掉时受到的伤害。
 * 之后用它来推算接下来会出现什么、要留哪些技能。
 */
import { hpRatio } from './battle-state.js';
import { createContribution } from './contribution.js';
import { omenKey } from './progress.js';

const MAX_ENEMIES = 60;
const MAX_TAKEN = 3;

/**
 * @typedef {object} BookEntry
 * @property {string} name
 * @property {string} type
 * @property {boolean} isCtMax    蓄力满时出现的；否则是 HP 等条件触发，随时可能来
 * @property {string[]} texts     解除条件原文，空的表示不能解除
 * @property {string} comment     效果说明原文
 * @property {number} hpPercent   最近一次出现时敌人的 HP
 * @property {number} cancelled   解除过几次
 * @property {number} fired       没解掉几次
 * @property {{average: number, max: number}[]} [taken] 没解掉时没防御的角色受到的伤害，最近几次
 * @property {number} at
 *
 * @typedef {Record<string, {at: number, omens: Record<string, BookEntry>}>} OmenBook 以敌人 id 为键
 */

/**
 * 敌人的 HP 百分比。向上取整：写着 50% 就是真的到了 50%，只要没打死就不会显示 0%。
 * @param {number} [digits] 留几位小数
 */
export function hpPercentOf(boss, digits = 0) {
  if (boss.hp <= 0) return 0;
  const scale = 10 ** digits;
  // hpRatio 有四位小数，先还原成整数再除，免得 16.1 × 10 多出一点零头，又往上取了一格。
  return Math.max(1, Math.ceil(Math.round(hpRatio(boss) * 1e4) / (1e4 / scale))) / scale;
}

/** 记录这次行动里新出现的预兆和预兆的结局（原地修改）。 */
export function recordOmens(book, { state, appeared, outcome }, at) {
  const update = (omen, change) => {
    const boss = state.bosses[omen.pos];
    if (!boss?.enemyId || !omen.name) return;
    if (!Object.hasOwn(book, boss.enemyId)) book[boss.enemyId] = { at, omens: {} };
    const page = book[boss.enemyId];
    page.at = at;
    const key = omenKey(omen);
    page.omens[key] = {
      cancelled: 0,
      fired: 0,
      ...page.omens[key],
      name: omen.name,
      type: omen.type,
      isCtMax: omen.isCtMax,
      comment: omen.comment,
      at,
      ...change(page.omens[key], boss),
    };
  };

  for (const omen of appeared) update(omen, (_, boss) => ({ texts: omen.texts, hpPercent: hpPercentOf(boss) }));
  for (const result of ['cancelled', 'fired']) {
    for (const omen of outcome?.[result] ?? []) {
      update(omen, (known) => ({
        texts: known?.texts ?? omen.firstTexts,
        [result]: (known?.[result] ?? 0) + 1,
        ...(omen.taken && { taken: [...(known?.taken ?? []), omen.taken].slice(-MAX_TAKEN) }),
      }));
    }
  }

  const enemies = Object.keys(book);
  if (enemies.length > MAX_ENEMIES) delete book[enemies.reduce((a, b) => (book[a].at <= book[b].at ? a : b))];
}

/** 图鉴里的预兆还原成「刚出现」的样子，好交给求解器估算。最近见过的排前面。 */
export function knownOmens(book, boss) {
  return Object.values(book[boss.enemyId]?.omens ?? {})
    .sort((a, b) => b.at - a.at)
    .map((entry) => ({
      entry,
      omen: {
        pos: boss.pos,
        name: entry.name,
        type: entry.type,
        texts: entry.texts,
        firstTexts: entry.texts,
        sinceShown: createContribution(),
        thisTurn: createContribution(),
      },
    }));
}
