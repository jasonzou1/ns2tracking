/**
 * 接下来会出现哪些预兆：按策略库的出现时机、自己打过的记录和敌人掉血的速度推算。
 */
import { hpRatio } from './battle-state.js';
import { conditionsOf, findOmen, inRange } from './guide.js';
import { knownOmens } from './omen-book.js';
import { evaluateOmen, expectOmen } from './progress.js';
import { nameKey } from './text.js';

/** 还看不出掉血速度时，先当作每回合 5%。 */
const DEFAULT_LOSS = 5;
/** 队伍打得再慢也按这个速度推算，免得算出几百回合。 */
const MIN_LOSS = 0.5;

/**
 * @typedef {object} UpcomingOmen
 * @property {import('../data/library.js').GuideOmen|null} guide
 * @property {import('./omen-book.js').BookEntry|null} entry 自己打过的记录
 * @property {{mode: string, goals: object[], met: boolean}[]} variants
 *   可能的条件，出现时是其中一种；空数组表示不能解除
 *
 * @typedef {object} UpcomingGroup 同一时机的预兆，有好几个时会随机来一个
 * @property {number} pos       敌人的位置
 * @property {number} turns     大约几回合后出现
 * @property {object} trigger   出现时机，见 notation.js
 * @property {UpcomingOmen[]} omens
 */

/** 某个位置的敌人在这回合开始时的 HP 百分比。特殊技看的是这个，不是打到一半的 HP。 */
export const hpAtTurnStart = ({ trail }, pos) => trail.at(-1)?.hp[pos] ?? 100;

/** 敌人平均每回合掉多少 HP（百分点），队友打的也算在内。 */
function lossPerTurn({ turn, trail }, boss, ownLoss) {
  const [first] = trail;
  const turns = turn - (first?.turn ?? turn);
  const observed = turns > 0 ? (first.hp[boss.pos] - hpRatio(boss)) / turns : null;
  return Math.max(MIN_LOSS, ownLoss ?? 0, observed ?? (ownLoss === null ? DEFAULT_LOSS : 0));
}

/** 预兆已经出来了，说明那条线算过了，HP 显示还差一点也不再等它。 */
function settleHp(hp, shown) {
  const lines = [...shown].flatMap((guide) => guide?.when ?? []).flatMap(({ percents = [] }) => percents);
  return Math.min(hp, ...lines.filter((percent) => percent > hp - 1));
}

/** 推算一个敌人的各种触发时机。`shown` 是这回合出现过的预兆对应的策略库条目。 */
function createClock(state, boss, shown, ownLoss) {
  const hp = hpRatio(boss);
  const startHp = settleHp(hpAtTurnStart(state, boss.pos), shown);
  const loss = lossPerTurn(state, boss, ownLoss);
  const isCtShown = [...state.omens, ...state.clearedThisTurn].some(({ pos, isCtMax }) => pos === boss.pos && isCtMax);

  const untilHp = (percent) => Math.max(1, Math.ceil((hp - percent) / loss));
  /** 还要几回合才进入这段 HP；已经打过了就是 null。 */
  const untilRange = ({ from, to }) => {
    if (Math.ceil(startHp) < to) return null;
    return inRange({ from, to }, startHp) ? 1 : untilHp(from);
  };
  /** 等到那时 HP 还在这一段里才算数。 */
  const whileInRange = ({ to }, turns) => (Math.ceil(hp - loss * (turns - 1)) >= to ? turns : null);

  const turnsUntil = (trigger) => {
    switch (trigger.type) {
      case 'hp': {
        const next = Math.max(...trigger.percents.filter((percent) => percent < startHp));
        return Number.isFinite(next) ? { turns: untilHp(next), trigger: { type: 'hp', percents: [next] } } : null;
      }
      case 'ct': {
        const enter = untilRange(trigger);
        if (enter === null || boss.ctMax === null) return null;
        // 这回合放完就清空，下回合从 0 格重新攒。
        const untilFull = isCtShown ? boss.ctMax + 1 : Math.max(1, boss.ctMax - boss.ct);
        const turns = whileInRange(trigger, Math.max(enter, untilFull));
        return turns && { turns, trigger };
      }
      case 'every': {
        const enter = untilRange(trigger);
        if (enter === null) return null;
        const wait = (trigger.offset - (state.turn + enter)) % trigger.turns;
        const turns = whileInRange(trigger, enter + (wait < 0 ? wait + trigger.turns : wait));
        return turns && { turns, trigger };
      }
      case 'turn':
        return trigger.turn > state.turn ? { turns: trigger.turn - state.turn, trigger } : null;
      case 'after': {
        const prior = shown.has(trigger.prior) ? { turns: 0 } : soonest(trigger.prior.when);
        return prior && { turns: prior.turns + 1, trigger };
      }
      default:
        return null;
    }
  };
  const soonest = (triggers) =>
    triggers
      .map(turnsUntil)
      .filter(Boolean)
      .sort((a, b) => a.turns - b.turns)[0] ?? null;
  return soonest;
}

/** 图鉴只记了出现时的 HP。触发点几乎都是 5 的倍数，往上取整就是它。 */
const triggerOf = ({ isCtMax, hpPercent }) =>
  isCtMax ? { type: 'ct', from: 100, to: 0 } : { type: 'hp', percents: [Math.ceil(hpPercent / 5) * 5] };

function upcomingOf(context, boss, found, ownLoss) {
  const { state, book } = context;
  const guideOf = ({ name, isCtMax, shownAt }, evaluated, hpPercent) =>
    findOmen(found, { name, isCtMax, conditions: conditionsOf(evaluated), hpPercent, turn: shownAt })?.guide ?? null;
  const shown = [...state.omens, ...state.clearedThisTurn].filter(({ pos }) => pos === boss.pos);
  const shownGuides = new Set(shown.map((omen) => guideOf(omen, evaluateOmen(omen, context), hpAtTurnStart(state, boss.pos))));
  const soonest = createClock(state, boss, shownGuides, ownLoss);

  const seen = knownOmens(book, boss).map(({ entry, omen }) => {
    const evaluated = evaluateOmen(omen, context);
    return { entry, evaluated, guide: guideOf(entry, evaluated, entry.hpPercent) };
  });
  const known = found?.sameDifficulty ? found.guide.omens : [];
  const isDone = ({ once, keys }) => once && state.cleared.some((name) => keys.includes(nameKey(name)));

  const fromGuide = known.flatMap((guide) => {
    const next = isDone(guide) ? null : soonest(guide.when);
    if (!next) return [];
    const record = seen.find((item) => item.guide === guide);
    // 实际见过的条件比攻略可靠；但条件会随机换的，见过一种不代表下次还是它。
    const variants = record && guide.variants.length === 1 ? [record.evaluated] : guide.variants.map(expectOmen);
    return { ...next, omen: { guide, entry: record?.entry ?? null, variants } };
  });
  const fromBook = seen.flatMap(({ entry, evaluated, guide }) => {
    const next = known.includes(guide) ? null : soonest([triggerOf(entry)]);
    return next ? { ...next, omen: { guide, entry, variants: [evaluated] } } : [];
  });
  return [...fromGuide, ...fromBook].map((item) => ({ pos: boss.pos, ...item }));
}

/**
 * 打到哪些 HP 会出预兆，已经打过去的也算，从高到低。没有资料时是空的。
 * 有攻略就只看攻略：图鉴里记的是看到预兆时的 HP，队友打得快时会比真正的线低一截。
 */
export function omenLines({ book }, boss, found) {
  const known = found?.sameDifficulty ? found.guide.omens.flatMap(({ when }) => when) : [];
  const percentsIn = (triggers) => triggers.flatMap(({ type, percents }) => (type === 'hp' ? percents : []));
  const lines = percentsIn(known).length > 0 ? percentsIn(known) : percentsIn(knownOmens(book, boss).map(({ entry }) => triggerOf(entry)));
  return [...new Set(lines)].filter((line) => line > 0 && line < 100).sort((a, b) => b - a);
}

const sameMoment = (a, b) => a.pos === b.pos && a.turns === b.turns && JSON.stringify(a.trigger) === JSON.stringify(b.trigger);

/**
 * @param {{state: object, book: object, rules: object, anyModes: object}} context
 * @param {ReturnType<import('./guide.js').findBoss>[]} matches 每个位置的敌人对应的攻略
 * @param {number|null} ownLoss 自己这回合大约能打掉多少 HP（百分点），不知道就是 null
 * @returns {UpcomingGroup[]} 按出现的先后排列
 */
export function upcomingOmens(context, matches, ownLoss) {
  const groups = [];
  for (const boss of context.state.bosses) {
    if (!boss.alive) continue;
    for (const { omen, ...moment } of upcomingOf(context, boss, matches[boss.pos], ownLoss)) {
      const group = groups.find((candidate) => sameMoment(candidate, moment));
      if (group) group.omens.push(omen);
      else groups.push({ ...moment, omens: [omen] });
    }
  }
  return groups.sort((a, b) => a.turns - b.turns);
}
