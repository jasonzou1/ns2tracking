/**
 * 没读到武器盘时，从实战打出的数字倒推：普攻大约有多强、上限提升了多少、多容易连击。
 *
 * 普攻每一下有 ±5% 的浮动，衰减得越厉害，浮动就越看不出来。所以看几下之间差多少，就知道离上限有多远；
 * 再和没有任何提升时同一个位置的伤害比，就是上限提升了多少。当时的增益、与伤全混在里面，分不开。
 */
import { DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { typicalHits } from './calculator.js';
import { attenuate, CURVES, unattenuate } from './curves.js';
import { MATCHUPS, MAX_DEFENSE_DOWN, RANDOM_RANGE } from './formula.js';

/** 倒推时当作打的是有利属性、防御 DOWN 叠满的敌人，高难战斗里多半是这样。 */
const CONDITIONS = { matchup: 'strong', defense: DEFAULT_DEFENSE, defenseDown: MAX_DEFENSE_DOWN, buffs: {} };
/** ±5% 之内哪个数都一样常见，这样的标准差是范围的 1/√3。 */
const ROLL_SPREAD = RANDOM_RANGE / Math.sqrt(3);
/** 衰减线每一段中间的位置；最后一段没有头，取刚过上限不远的地方。 */
const PLACES = [250_000, 350_000, 450_000, 550_000, 800_000];
const DEEPEST = PLACES.at(-1);
const TINY = 0.01;
const TRIPLE = 3;

const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => sum(values) / values.length;
const tenth = (value) => Math.round(value * 10) / 10;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** 在这个位置，原来的浮动还剩几成。 */
const sensitivity = (raw) => (attenuate(raw * (1 + TINY), CURVES.attack) - attenuate(raw * (1 - TINY), CURVES.attack)) / (2 * TINY * attenuate(raw, CURVES.attack));

/** 同一轮里几下之间差多少，和平均的比。只打了一下的看不出来；全是一下时是 null。 */
function spreadOf(normals) {
  const rounds = normals.map(({ values }) => values).filter(({ length }) => length > 1);
  if (rounds.length === 0) return null;
  const squares = rounds.flatMap((values) => values.map((value) => (value / mean(values) - 1) ** 2));
  return Math.sqrt(sum(squares) / sum(rounds.map(({ length }) => length - 1)));
}

/** 普攻在衰减线的什么位置。看不出浮动时当作远远超过上限，高难的队伍大多是这样。 */
function placeOf(normals) {
  const spread = spreadOf(normals);
  if (spread === null) return DEEPEST;
  const kept = spread / ROLL_SPREAD;
  return PLACES.reduce((best, place) => (Math.abs(sensitivity(place) - kept) < Math.abs(sensitivity(best) - kept) ? place : best));
}

/** 连击率提升多少，才有实战里那么常连击。 */
function combosOf(normals, members) {
  const swings = normals.map(({ values }) => values.length);
  const share = (isWanted, among) => (among.length > 0 ? (100 * among.filter(isWanted).length) / among.length : 0);
  const rest = swings.filter((count) => count < TRIPLE);
  const own = (key) => mean(members.map((member) => member[key]));
  return {
    da: Math.max(0, Math.round(share((count) => count === 2, rest) - own('da'))),
    ta: Math.max(0, Math.round(share((count) => count >= TRIPLE, swings) - own('ta'))),
  };
}

/**
 * @typedef {object} Guess 按实战估计的队伍
 * @property {number} attack 攻击力，把武器技能和增益都折算进去了
 * @property {import('./bonuses.js').Totals} weapons 上限、与伤、连击率各提升多少
 * @property {Record<string, number>} cas    打过的奥义：角色 id → 平均打多少
 * @property {Record<string, number>} skills 用过的技能：技能 id → 平均打多少
 * @property {number} count 看了几轮普攻
 * @property {number} hit   普攻一下的伤害
 */

/**
 * @param {import('./observe.js').Battle} battle 这支队伍打出的数字
 * @param {import('./calculator.js').Member[]} members
 * @returns {Guess|null} 一轮普攻都没有时是 null
 */
export function estimateFromHits({ normals, uses }, members) {
  const isOurs = ({ owner }) => members.some(({ id }) => id === owner);
  const rounds = normals.filter(isOurs);
  if (rounds.length === 0) return null;
  const owners = [...new Set(rounds.map(({ owner }) => owner))];
  const hit = mean(owners.map((id) => median(rounds.filter(({ owner }) => owner === id).flatMap(({ values }) => values))));

  const place = placeOf(rounds);
  const scale = Math.max(1, hit / attenuate(place, CURVES.attack));
  const raw = scale > 1 ? place * scale : unattenuate(hit, CURVES.attack);
  const actualDefense = CONDITIONS.defense * (1 - CONDITIONS.defenseDown / 100);
  const attack = Math.round((raw * actualDefense) / (1 + MATCHUPS[CONDITIONS.matchup] / 100));

  const averages = (wanted, keyOf) => {
    const found = new Map();
    for (const use of uses.filter(({ book, owner }) => book === wanted && isOurs({ owner }))) found.set(keyOf(use), [...(found.get(keyOf(use)) ?? []), sum(use.values)]);
    return Object.fromEntries([...found].map(([key, damages]) => [key, Math.round(mean(damages))]));
  };
  const [cas, skills] = [averages('cas', ({ owner }) => owner), averages('skills', ({ key }) => key)];
  /** 没打过的奥义和技能，照打过的那些比算出来的多几成；一次都没打过时，当作和普攻多得一样。 */
  const moreThan = (pairs) => {
    const ratios = pairs.filter(([seen, predicted]) => seen > 0 && predicted > 0).map(([seen, predicted]) => seen / predicted);
    return tenth((Math.max(1, ratios.length > 0 ? median(ratios) : scale) - 1) * 100);
  };
  const plain = typicalHits({ attack, weapons: {}, members }, CONDITIONS);
  return {
    attack,
    weapons: {
      attackCap: tenth((scale - 1) * 100),
      caAmplify: moreThan(members.map(({ id }, i) => [cas[id], plain[i].caHit])),
      skillAmplify: moreThan(members.flatMap((member, i) => member.skills.map(({ id, potency }, slot) => [potency && skills[id], plain[i].skillUses[slot].damage]))),
      ...combosOf(rounds, members),
    },
    cas,
    skills,
    count: rounds.length,
    hit,
  };
}
