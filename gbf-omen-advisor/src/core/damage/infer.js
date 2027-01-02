/**
 * 倍率反推：由实战里打出的数字，推测奥义和技能的倍率、上限。
 *
 * 普攻一下的倍率是 100%，所以先由普攻算出衰减之前的伤害，再把各种倍率和上限代进伤害公式，
 * 看哪一组算出来的最像实际打出的数字。数字说明不了的部分按常见的情况猜，并给出说得通的范围。
 */
import { measuredCaps } from './curves.js';
import { critFactor, RANDOM_RANGE, rawOf, strikeDamage } from './formula.js';
import { chargeStrike, normalStrike, reachOf, skillStrike } from './strikes.js';

/** 随机浮动在 ±5% 里均匀分布，标准差是范围的 1/√3。 */
const ROLL_ERROR = RANDOM_RANGE / Math.sqrt(3);
/** 打满上限之后随机浮动几乎看不出来，但数字之间仍然会差一点。 */
const STEADY = 0.01;
/** 战斗里总有些读不到的小增益，和公式差这么多算正常。 */
const NOISE = 0.02;
/** 普攻和技能出手时，增减益每差一个，衰减之前的伤害再多差这么多。 */
const GAP_ERROR = 0.06;
/** 陡度是衰减之前的伤害涨 1% 时，打出来的涨百分之几。低于这个数就算打满了上限。 */
const FLAT = 0.25;
/** 相邻两个数字差到 1.15 倍，就分成没暴击和暴击两堆。只有随机浮动的话最多差 1.11 倍。 */
const CRIT_STEP = Math.log(1.15);
/** 不知道武器盘时，先当作有这么大的机会暴击（%）。 */
const UNKNOWN_CRIT = 30;
/** 不知道暴击率时，看普攻里实际暴击了几下。打得少说明不了什么，所以上面猜的数也抵得上这么多下普攻。 */
const GUESS_WEIGHT = 4;
/** 读不到的增益会让线索偏向同一边，所以条数再多也只当作这么多条。 */
const MOST_INDEPENDENT = 4;
/** 没实测过的上限，要数字明显支持才采用。 */
const UNMEASURED = 2;
/** 倍率再高也打不出这么多，说明上限没这么低。扣分但不完全否定，免得被一条怪线索带偏。 */
const OUT_OF_REACH = { margin: 0.2, score: -4 };
/** 数字之间的差距再不对劲也只扣这么多，免得一条怪线索盖过其他的。 */
const MOST_MISFIT = 8;

/** 倍率和攻击力都一格一格地试，每格约 4%，10 格正好是一次暴击。 */
const CRIT_CELLS = 10;
const CELL = Math.log(critFactor('strong')) / CRIT_CELLS;
/** 试哪些倍率：30%～3000%。 */
const MULTIPLIERS = Array.from({ length: 115 }, (_, i) => 30 * Math.exp(i * CELL));
/** 相差几格以内的倍率算同一处。 */
const PEAK_CELLS = 3;
/** 普攻衰减之前的伤害，除了按公式算出来的那个数，再往上往下各猜 6 档，每档 1.5 倍。 */
const GUESS_CELLS = CRIT_CELLS;
const GUESSES = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((step) => step * GUESS_CELLS);

/** 资料库里每种上限的奥义有几个，倍率一般是多少。两样几乎是绑定的。 */
const CAS = [
  { cap: 1_685_000, count: 560, multiplier: 450 },
  { cap: 2_020_000, count: 20, multiplier: 500 },
  { cap: 2_305_000, count: 15, multiplier: 550 },
  { cap: 2_420_000, count: 21, multiplier: 1_250 },
  /** 主手武器的。 */
  { cap: 2_527_500, count: 37, multiplier: 1_250 },
  { cap: 2_900_000, count: 44, multiplier: 1_250 },
  { cap: 3_370_000, count: 14, multiplier: 1_350 },
];
/** 资料里有几个奥义的上限和这些都不一样。 */
const ODD_CAS = 10;
const nearestCa = (cap) => CAS.reduce((best, each) => (Math.abs(Math.log(cap / each.cap)) < Math.abs(Math.log(cap / best.cap)) ? each : best));
/** 打的次数越多，每一下的上限越低。 */
const usualSkillCap = (times) => Number((700_000 / times ** 0.9).toPrecision(2));

/** 常见的上限和倍率是多少。`capScore` 是这个上限有多常见（取对数），`spread` 越大，偏离常见值越不稀奇。 */
const KINDS = {
  cas: {
    strikeOf: chargeStrike,
    caps: measuredCaps('ca'),
    typicalCap: () => CAS[0].cap,
    capScore: (cap) => Math.log(CAS.find((each) => each.cap === cap)?.count ?? ODD_CAS),
    typicalMultiplier: (cap) => nearestCa(cap).multiplier,
    multiplierSpread: 0.15,
  },
  skills: {
    strikeOf: skillStrike,
    caps: measuredCaps('skill'),
    typicalCap: usualSkillCap,
    capScore: (cap, times) => rarity(cap, usualSkillCap(times), 0.5),
    /** 实测过的技能里，倍率和上限大致成比例。 */
    typicalMultiplier: (cap) => cap / 1300,
    multiplierSpread: 0.4,
  },
};

/**
 * 什么都不知道时，先当作这么强。
 * @param {keyof KINDS} book
 * @param {number} hits 用一次打几下
 * @returns {import('./strikes.js').Potency}
 */
export function typicalPotency(book, hits = 1) {
  const cap = KINDS[book].typicalCap(hits);
  return { multiplier: Number(KINDS[book].typicalMultiplier(cap).toPrecision(2)), cap };
}

/**
 * @typedef {object} Inferred
 * @property {number} multiplier 最可能的倍率，450 表示 450%
 * @property {number} low        说得通的范围
 * @property {number} high
 * @property {number} cap        最可能的上限
 * @property {boolean} isCapped  真的打满过上限，而不是按常见的猜的
 * @property {number} hits       用一次打几下
 * @property {number} count      有几条线索
 */

const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => sum(values) / values.length;
const factor = (percent) => 1 + percent / 100;
const heaviest = (options) => options.reduce((a, b) => (b.weight > a.weight ? b : a));
/** 去掉几乎不可能的，剩下的权重加起来是 1。 */
function likely(options) {
  const most = heaviest(options).weight;
  const kept = options.filter(({ weight }) => weight > most * 0.01);
  const total = sum(kept.map(({ weight }) => weight));
  return kept.map((option) => ({ ...option, weight: option.weight / total }));
}

/** 差了 `offset`，而正常会差 `error` 左右，这有多说得通（取对数）。偶尔差得很远也不至于完全否定。 */
const fit = (offset, error) => -2 * Math.log(1 + (offset / error) ** 2 / 3);
const rarity = (value, typical, spread) => fit(Math.log(value / typical), spread);

/* ---------- 读数字 ---------- */

/**
 * 把一堆数字概括成几个数，都取对数。有的暴击有的没暴击、分得开的话，只看没暴击的，`gain` 是暴击的高出多少。
 * 分不开时说不准，`critical` 是它们其实全都暴击了的可能性。
 * @param {number[]} values
 * @param {number} crit 暴击率，30 表示 30%
 */
function readHits(values, crit) {
  const sorted = values.map(Math.log).sort((a, b) => a - b);
  let [end, widest] = [sorted.length, CRIT_STEP];
  for (let i = 1; i < sorted.length; i += 1) {
    const step = sorted[i] - sorted[i - 1];
    if (step > widest) [end, widest] = [i, step];
  }
  const logs = sorted.slice(0, end);
  const level = mean(logs);
  const isSplit = end < sorted.length;
  const chance = Math.min(1, crit / 100);
  const [all, none] = [chance, 1 - chance].map((each) => each ** logs.length);
  return {
    count: logs.length,
    level,
    variance: logs.length > 1 ? sum(logs.map((value) => (value - level) ** 2)) / (logs.length - 1) : 0,
    gain: isSplit ? mean(sorted.slice(end)) - level : null,
    crit: chance,
    critical: isSplit ? 0 : all / (all + none),
    /** 估计暴击了几下。 */
    crits: isSplit ? sorted.length - end : (sorted.length * all) / (all + none),
  };
}

/** 数字之间的差距，和这么大的浮动合不合（取对数）。 */
function spreadFit({ count, variance }, roll) {
  const misfit = (size) => (count - 1) * (Math.log(size) + variance / size ** 2 / 2);
  return -Math.min(MOST_MISFIT, misfit(roll) - misfit(Math.max(STEADY, Math.sqrt(variance))));
}

/** 衰减之前的伤害从 `raw` 的 `from` 格起，每一格各打出多少（取对数）。前后各多算一段，暴击和陡度要用。 */
function ladder(strike, from, length) {
  return Array.from({ length: length + CRIT_CELLS + 2 }, (_, i) => Math.log(strikeDamage({ ...strike, raw: strike.raw * Math.exp((from + i - 1) * CELL) })));
}

/**
 * 没暴击时落在第 `cell` 格的话，这一堆数字平均该是多少，像不像。
 * @returns {{level: number, roll: number, steep: number, weight: number}[]} 可能的几种情形
 */
function explain(levels, cell, hits) {
  const at = cell + 1;
  const gain = levels[at + CRIT_CELLS] - levels[at];
  const view = (place, chance, level = levels[place], mixed = 0) => {
    const steep = (levels[place + 1] - levels[place - 1]) / (2 * CELL);
    const roll = Math.hypot(steep * ROLL_ERROR, STEADY, mixed);
    return { level, roll, steep, weight: chance * Math.exp(spreadFit(hits, roll)) };
  };
  if (hits.gain !== null) return [view(at, Math.exp(fit(hits.gain - gain, 2 * ROLL_ERROR)))];
  // 快到上限时，暴击多不了多少，两种数字混在一起。
  if (gain < CRIT_STEP) return [view(at, 1, levels[at] + hits.crit * gain, Math.sqrt(hits.crit * (1 - hits.crit)) * gain)];
  return [view(at, 1 - hits.critical), view(at + CRIT_CELLS, hits.critical)].filter(({ weight }) => weight > 0);
}

/**
 * 普攻衰减之前可能是多少。没到上限时算得出来；打满之后数字几乎不变，只能列出几种可能，看各有多说得通。
 * `hidden` 是和公式差出来的部分，当作读不到的增伤，奥义和技能也会受它影响。
 */
function readNormals(values, bonuses) {
  const hits = readHits(values, bonuses.crit ?? UNKNOWN_CRIT);
  const strike = normalStrike(0, bonuses);
  strike.raw = rawOf(Math.exp(hits.level), strike);
  const levels = ladder(strike, GUESSES[0], GUESSES.at(-1) - GUESSES[0] + 1);
  const options = GUESSES.flatMap((cells) => {
    const reach = Math.max(1, reachOf({ ...strike, raw: strike.raw * Math.exp(cells * CELL) }));
    return explain(levels, cells - GUESSES[0], hits).map(({ level, steep, weight }) => {
      const hidden = hits.level - level;
      const usual = 10 * Math.exp(-((hidden / NOISE) ** 2) / 2) + Math.exp(-Math.abs(hidden) / 0.1);
      const error = Math.hypot(ROLL_ERROR / Math.sqrt(hits.count), ((1 - steep) * GUESS_CELLS * CELL) / 4);
      return { cells, hidden, error, weight: (weight * usual) / Math.sqrt(reach) };
    });
  });
  const seenCrit = (UNKNOWN_CRIT * GUESS_WEIGHT + 100 * hits.crits) / (GUESS_WEIGHT + values.length);
  return { raw: strike.raw, options: likely(options), crit: bonuses.crit ?? seenCrit };
}

/* ---------- 试倍率和上限 ---------- */

/** 上限是 `cap` 时，每一种倍率有多说得通（取对数）。 */
function fitsOf({ bonuses, gap, normals, hits }, cap, strikeOf) {
  const { options } = normals;
  const [lowest, highest] = [options[0].cells, options.at(-1).cells];
  const length = highest - lowest + MULTIPLIERS.length;
  const strike = strikeOf(normals.raw, { multiplier: MULTIPLIERS[0], cap }, bonuses);
  const most = Math.log(strikeDamage({ ...strike, raw: strike.raw * Math.exp((lowest + length + CRIT_CELLS) * CELL) }));
  if (hits.level > most + OUT_OF_REACH.margin) return MULTIPLIERS.map(() => OUT_OF_REACH.score);
  const levels = ladder(strike, lowest, length);
  const explained = Array.from({ length }, (_, cell) => explain(levels, cell, hits));
  /** 这个倍率的伤害，衰减之前是普攻一下的几倍。「技能伤害 UP」加在倍率上，所以倍率高一格，伤害不一定正好也高一格。 */
  const powerOf = (multiplier) => strikeOf(1, { multiplier, cap }, bonuses).raw;
  return MULTIPLIERS.map((multiplier) => {
    const step = Math.round(Math.log(powerOf(multiplier) / powerOf(MULTIPLIERS[0])) / CELL);
    let total = 0;
    for (const { cells, hidden, error, weight } of options) {
      for (const { level, roll, steep, weight: chance } of explained[cells - lowest + step]) {
        const spread = Math.hypot(NOISE, steep * error, steep * GAP_ERROR * gap, roll / Math.sqrt(hits.count));
        total += (weight * chance * Math.exp(fit(hits.level - level - hidden, spread))) / spread;
      }
    }
    return Math.log(total);
  });
}

/** 要试的上限：实测过的，加上实际数字正好停在上限附近时的那个数。 */
function capsToTry(readings, { caps, strikeOf }) {
  const implied = readings
    .map(({ bonuses, normals, hits }) => {
      const { capUp, amplify, supplement } = strikeOf(0, { multiplier: 100, cap: caps[0] }, bonuses);
      return (Math.exp(hits.level - heaviest(normals.options).hidden) / factor(amplify) - supplement) / factor(capUp);
    })
    .sort((a, b) => a - b);
  const middle = implied[Math.floor(implied.length / 2)];
  const isNew = (cap) => cap > 0 && caps.every((other) => Math.abs(cap / other - 1) > 0.03);
  return [...caps, ...[middle, middle * 0.93].filter(isNew)];
}

/** 倍率大多是整的：3 倍以上一般 50% 一档，往下 25%、10% 一档。范围里只有一个整档时就是它。 */
function tidy(value, low, high) {
  const step = value >= 300 ? 50 : value >= 100 ? 25 : 10;
  const only = Math.ceil(low / step) * step;
  return only <= high && only + step > high ? only : Number(value.toPrecision(2));
}

/** 最可能的倍率：找到最集中的一处，取那附近的平均。分成两处时不能取中间，中间反而最不可能。 */
function peakOf(weights) {
  const nearby = MULTIPLIERS.map((_, i) => sum(weights.slice(Math.max(0, i - PEAK_CELLS), i + PEAK_CELLS + 1)));
  const from = Math.max(0, nearby.indexOf(Math.max(...nearby)) - PEAK_CELLS);
  const peak = weights.slice(from, from + 2 * PEAK_CELLS + 1);
  return Math.exp(sum(peak.map((weight, i) => weight * Math.log(MULTIPLIERS[from + i]))) / sum(peak));
}

/** 从小到大累计到总数的几分之几，是第几个。 */
function quantile(weights, share) {
  let left = sum(weights) * share;
  return weights.findIndex((weight) => (left -= weight) <= 0);
}

/**
 * @param {import('./observe.js').Clue[]} clues 至少一条
 * @param {'cas'|'skills'} book
 * @param {(grid: string|null) => import('./bonuses.js').Totals} totalsOf 当时武器技能的合计，不知道就是空的
 * @returns {Inferred}
 */
export function infer(clues, book, totalsOf) {
  const { strikeOf, caps, capScore, typicalMultiplier, multiplierSpread } = KINDS[book];
  const times = mean(clues.map((clue) => clue.times));
  const readings = clues.map(({ grid, normal, hits, gap }) => {
    const bonuses = totalsOf(grid);
    const normals = readNormals(normal, bonuses);
    return { bonuses, gap, normals, hits: readHits(hits, normals.crit) };
  });
  const trust = Math.min(1, MOST_INDEPENDENT / clues.length);
  const isMeasured = (cap) => caps.includes(cap);
  const trials = capsToTry(readings, KINDS[book]).map((cap) => {
    const fits = readings.map((reading) => fitsOf(reading, cap, strikeOf));
    const usual = capScore(cap, times) - (isMeasured(cap) ? 0 : UNMEASURED);
    const scoreOf = (multiplier, i) => usual + rarity(multiplier, typicalMultiplier(cap), multiplierSpread) + trust * sum(fits.map((each) => each[i]));
    return { cap, scores: MULTIPLIERS.map(scoreOf) };
  });
  const top = Math.max(...trials.flatMap(({ scores }) => scores));
  const options = trials.map(({ cap, scores }) => {
    const weights = scores.map((score) => Math.exp(score - top));
    return { cap, weights, weight: sum(weights) };
  });

  const { cap, weights } = heaviest(options);
  const overall = MULTIPLIERS.map((_, i) => sum(options.map((option) => option.weights[i])));
  const [low, high] = [0.05, 0.95].map((share) => MULTIPLIERS[quantile(overall, share)]);
  const multiplier = tidy(peakOf(weights), low, high);
  /** 当时已经打满了上限：衰减之前的伤害再高，打出来的也几乎不变。 */
  const isFlat = ({ bonuses, normals }) => {
    const raw = normals.raw * Math.exp(heaviest(normals.options).cells * CELL);
    const [less, more] = [0.95, 1.05].map((share) => strikeDamage(strikeOf(raw * share, { multiplier, cap }, bonuses)));
    return Math.log(more / less) / Math.log(1.05 / 0.95) < FLAT;
  };
  return { multiplier, low, high, cap: isMeasured(cap) ? cap : Number(cap.toPrecision(3)), isCapped: readings.some(isFlat), hits: times, count: clues.length };
}
