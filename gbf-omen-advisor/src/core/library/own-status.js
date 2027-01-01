/**
 * 角色自己的状态：只有英文名，作用写在括号里，例如
 * 「Jewel Glitz (ATK is boosted / Double attack rate is boosted, Strength: 50% ATK Up / 80% DA Up)」。
 *
 * 写了数值、引擎里又有对应作用的，在练习场里真的起作用；其余的翻译出来，注明没有模拟，不拿常见的数值去猜。
 */
import { modKind } from '../practice/mods.js';
import { STATUS_BOOK } from '../practice/status-book.js';
import { readBrackets } from './brackets.js';
import { compact, knownStatus, readName } from './names.js';
import { lookUp, NAMED_MODS, OCCASIONS, PHRASES, STATS } from './status-words.js';

/** @typedef {import('../practice/status-book.js').StatusKind} StatusKind */

/** 有什么前提，中文怎么说。 */
const occasionOf = (when) => lookUp(OCCASIONS, when)?.zh ?? when;

/* ---------- 一句作用 ---------- */

/** 说的是数值变多变少，而不是另外做一件事。 */
const IS_CHANGE = /\b(?:boosted|raised|lowered|reduced|amplified|supplemented)\b|^(?:sharp |big |small )?(?:boost|hit) to\b|^deals bonus\b/i;
/** 普攻、奥义、技能都只是在说哪一种攻击，不算限制。 */
const EVERY_ATTACK = / (?:upon|for|on) (?:one-foe )?(?:one-ally )?(?:normal )?attacks\b/gi;
/** 只在某种情况下有用的：前面一半是作用，后面一半是限制。 */
const LIMITED = /^(.+?),? ((?:against|while|when|if|upon|for each|each time|based on(?! how (?:high|low))) .+)$/i;
/** 说的是别人。 */
const IS_OTHERS = /\ballies'|^[A-Z][\w-]+'s /i;

/** 「ATK, DEF, and multiattack rate are greatly boosted」「Boost to DMG cap」：改变哪些数值，变多还是变少。 */
function readChange(phrase) {
  // 「ATK is boosted by Atar Bite」说的就是这个状态自己。
  const words = phrase.replace(/ (?:by|from) [A-Z][\w' ]+$| from awakening$/, '');
  const [, plain, size = '', verb] = /^(.+?) (?:is|are) ((?:greatly|sharply|slightly) )?(boosted|raised|lowered)$/i.exec(words) ?? [];
  const [, large, kind, named] = /^(sharp |big )?(boost|hit) to (.+)$/i.exec(words) ?? [];
  const keys = (plain ?? named)?.split(/,\s*(?:and )?|\s+and\s+/).map((stat) => STATS[stat.toLowerCase()]);
  if (!keys?.every(Boolean)) return {};
  const mods = [...new Set(keys.flat())];
  const isUp = /boost|raise/i.test(verb ?? kind);
  const isLarge = large || /greatly|sharply/i.test(size);
  return { zh: `${mods.map((key) => modKind(key).label).join('、')}${isLarge ? '大幅' : ''}${isUp ? '提升' : '下降'}`, mods, sign: isUp ? 1 : -1 };
}

/**
 * @typedef {object} Phrase 一句作用
 * @property {string} [zh]        没有的不用显示
 * @property {string[]} [mods]    改变哪些数值，多少另外写
 * @property {1|-1} [sign]
 * @property {string[]} [flags]   不需要数值的作用
 * @property {StatusKind['perTurn']} [perTurn]
 * @property {object} [given]     数值就写在这句话里，不用再找强度
 * @property {boolean} [isIdle]   和战斗无关，或者只是解释
 * @property {string[]} [covers]  这些数值只在某种情况下改变，后面写的强度可能说的是它
 * @property {boolean} [isVague]  改变了什么看不懂，后面写的强度可能说的是它
 * @property {string} [when]      有前提的都不起作用
 */

/** @returns {Phrase} */
function readPhrase(phrase) {
  const known = lookUp(PHRASES, phrase);
  if (known) return known;
  const change = readChange(phrase);
  if (change.mods) return change;
  const [, core, limit] = LIMITED.exec(phrase.replace(EVERY_ATTACK, '')) ?? [];
  const limited = core && (lookUp(PHRASES, core) ?? readChange(core));
  if (limited?.mods) return { zh: `${limited.zh}（${occasionOf(limit)}）`, covers: limited.mods };
  return { zh: phrase, ...((IS_CHANGE.test(phrase) || IS_OTHERS.test(phrase)) && { isVague: true }) };
}

/** 「At end of turn: HP is restored」和「HP is restored every turn」是一回事。 */
const TURN_END = /^at end of turn$/i;
function readPart({ text, when }) {
  const each = when && TURN_END.test(when) ? readPhrase(`${text} at end of turn`) : {};
  if (each.perTurn || each.given?.perTurn) return each;
  return { ...readPhrase(text), ...(when && { when }) };
}

/* ---------- 一个强度 ---------- */

/** 每回合的增减：对敌人是固定的数值，对自己人可以是最大 HP 的百分比。 */
function perTurnOf(kind, { value, isPercent, cap, healCap }, side) {
  if (kind === 'charge') return isPercent ? { perTurn: 'charge', value, unit: '%' } : null;
  if (kind === 'heal') {
    const most = healCap ?? (isPercent ? undefined : value);
    return most ? { perTurn: 'heal', value: most, unit: '', ...(isPercent && { percent: value }) } : null;
  }
  const fixed = isPercent ? cap : value;
  if (side === 'bad') return fixed > 100 ? { perTurn: 'damage', value: fixed, unit: '' } : null;
  return isPercent ? { perTurn: 'damage', value, unit: '%' } : { perTurn: 'loss', value, unit: '' };
}

/** 随 HP 或者别的变化的「5%-30%」不知道现在是多少。 */
const IS_RANGE = /^\S+ ?[-–~] ?\d/;
/** 数值和项目的单位要一样：写「1000」的不能当成 1000%。 */
const fits = (keys, isPercent) => keys.every((key) => (modKind(key).unit === '%') === isPercent);
/** 「受到的伤害 +10%，最多 30000」加的是有上限的固定值，不是增幅。 */
const isCapped = (keys, cap) => keys.includes('taken') && cap !== undefined;
const capIn = (text, name) => Number(new RegExp(`${name} cap: ?~?(\\d+)`, 'i').exec(text)?.[1]) || undefined;
function numbersIn({ text, notes }) {
  const [, value, isPercent] = /^[~+-]?(\d+(?:\.\d+)?)(%?)/.exec(text) ?? [];
  if (value === undefined || IS_RANGE.test(text)) return null;
  const all = [text, ...notes].join('; ');
  return { value: Number(value), isPercent: isPercent !== '', cap: capIn(all, 'DMG'), healCap: capIn(all, '(?:Healing|Recovery)'), isOfFoe: /foe's max HP/i.test(text) };
}

/** 没写名字的强度，是哪一句的由顺序决定。 */
function strengthOf({ mods, sign = 1, perTurn }, strength, side) {
  const numbers = numbersIn(strength);
  if (!numbers) return null;
  if (perTurn) return perTurnOf(perTurn, numbers, side);
  if (!mods) return null;
  const { value, isPercent, cap, isOfFoe } = numbers;
  // 「敌人最大 HP 的 1%，最多 30000」：Boss 的 HP 都很高，总是打满。
  const keys = isOfFoe && mods[0] === 'taken' ? ['takenSupplement'] : mods;
  const amount = isOfFoe ? cap : value;
  return amount && fits(keys, isPercent && !isOfFoe) && !isCapped(keys, cap) ? { flat: Object.fromEntries(keys.map((key) => [key, sign * amount])) } : null;
}

/** 武器盘的暴击多打这么多；「30% 的几率多打 50%」可以和它合在一起算。 */
const CRIT_MORE = 50;
/** 写了名字的强度：「30% ATK Up」「10% boost to charge bar at end of turn」。「100% / 30% Armored」是每次都减 30%。 */
function namedStrength(text, side) {
  const [, charge] = /^(\d+)% boost to charge bars?(?: (?:at end of|every|each) turn)?$/i.exec(text) ?? [];
  if (charge) return { perTurn: 'charge', value: Number(charge), unit: '%' };
  const [, drain] = /^(\d+) (?:turn-based DMG|DMG (?:per|every|each) turn)$/i.exec(text) ?? [];
  if (drain) return perTurnOf('damage', { value: Number(drain) }, side);
  const known = lookUp(PHRASES, text);
  if (known) return known.given ?? (known.flags && { flags: known.flags });
  const { name, value, count, amount } = readName(text);
  const number = value ?? count;
  if (number === undefined || IS_RANGE.test(text)) return null;
  const { status, element } = knownStatus(name) ?? {};
  // 只对一种属性有用的，不能算成对所有属性都有用。
  if (element && status !== 'echo' && status !== 'elementAtkUp') return null;
  if (amount !== undefined) return status === 'armored' && value === 100 ? { flat: { taken: -amount } } : status === 'critUp' && amount === CRIT_MORE ? { flat: { crit: value } } : null;
  const mods = NAMED_MODS[name.toLowerCase()] ?? STATUS_BOOK[status]?.mods;
  return mods && fits(Object.keys(mods), value !== undefined) ? { flat: Object.fromEntries(Object.entries(mods).map(([key, each]) => [key, each * number])) } : null;
}

/** 「20% DA / 20% TA Down」「50% ATK Up / 80% DA」：省掉的 Up、Down 照后面的，后面没有的照前面的。 */
const completed = (strengths) =>
  strengths.map((strength, i) => {
    if (!/^\d+% (?:DA|TA|ATK|DEF)$/.test(strength.text)) return strength;
    const changes = [...strengths.slice(i), ...strengths.slice(0, i).reverse()];
    const [change = ''] = changes.flatMap(({ text }) => /\b(?:Up|Down)$/.exec(text) ?? []);
    return { ...strength, text: `${strength.text} ${change}`.trim() };
  });

/** 攻击 UP 写明了是独立乘区或者 EX 乘区的。 */
const FRAMES = { Perpetuity: 'others', Unique: 'others', Assassin: 'others', EX: 'ex' };
const inFrame = (changes, multiplier) => Object.fromEntries(Object.entries(changes).map(([key, value]) => [(key === 'attack' && FRAMES[multiplier]) || key, value]));

/**
 * 各个强度分别是什么；说不准是哪一句的、只在某种情况下有用的留在 left。
 * @param {Phrase[]} parts
 * @returns {{flat?: object, perTurn?: string, value?: number, percent?: number, unit?: string, flags: string[], left: string[]}}
 */
function readStrengths(strengths, parts, { multiplier, cap }, side) {
  const open = parts.filter(({ flags, isIdle, given }) => !flags && !isIdle && !given);
  const acting = open.filter(({ when }) => !when);
  const drains = acting.filter(({ perTurn }) => perTurn);
  const sure = new Set(acting.flatMap(({ mods = [] }) => mods));
  const unsure = new Set(open.flatMap(({ when, mods = [], covers = [] }) => [...(when ? mods : []), ...covers]).filter((key) => !sure.has(key)));
  const isMurky = open.some(({ when, covers, isVague }) => when || covers || isVague);
  const isOurs = ({ flat = {} }) => Object.keys(flat).every((key) => sure.has(key) || (!unsure.has(key) && !isMurky));

  const found = { flags: [], left: [] };
  completed(strengths).forEach((strength, i) => {
    const { text, notes, when } = strength;
    const owner = strengths.length === open.length ? open[i] : /\bmax HP\b/i.test(text) && drains.length === 1 ? drains[0] : null;
    const named = namedStrength(text, side);
    const read = when ? null : named ? isOurs(named) && named : owner && !owner.when && strengthOf(owner, strength, side);
    if (!read || (read.value !== undefined && found.value !== undefined) || (read.flat?.taken > 0 && isCapped(['taken'], cap))) {
      found.left.push(`${when ? `${occasionOf(when)} ` : ''}${[text, ...notes.map((note) => `(${note})`)].join(' ')}`);
      return;
    }
    const { flat, flags = [], ...rest } = read;
    const own = /Multiplier: ([A-Za-z]+)/.exec(notes.join('; '))?.[1];
    // 同一项写了两次的，后面是练到更高之后的。
    if (flat) found.flat = { ...found.flat, ...inFrame(flat, own ?? multiplier) };
    found.flags.push(...flags);
    Object.assign(found, rest);
  });
  return found;
}

/* ---------- 一个状态 ---------- */

/** 有了这些作用，就不用再说那些数值提升了多少。 */
const COVERS = { sureTa: ['da', 'ta'], sureDa: ['da'], others: ['attack'], ex: ['attack'], takenSupplement: ['taken'] };

const listed = (words) => [...new Set(words.filter(Boolean))].join('、');

/**
 * 只写了一种作用、一个数值的：数值记在 value 里，各处附加时可以不一样，叠了几级就是几倍。
 * @param {Phrase} only
 * @param {{text: string}[]} written 写出来的强度，最多一个；写在名字前面的没有
 */
function single(only, [written], { value, perDebuff, cap, ofFoeHp, multiplier }) {
  const strength = ofFoeHp ? cap : (perDebuff ?? value);
  // 「每个弱体多少」的要写了最多多少才算得出来。
  if (!only.mods || strength === undefined || (perDebuff && !cap) || (!ofFoeHp && isCapped(only.mods, cap))) return null;
  if (written && (IS_RANGE.test(written.text) || !fits(only.mods, /^\S+%/.test(written.text) && !ofFoeHp))) return null;
  const mods = inFrame(Object.fromEntries(only.mods.map((key) => [key, only.sign ?? 1])), multiplier);
  return { mods, value: strength, known: true, unit: modKind(Object.keys(mods)[0]).unit, ...(perDebuff && { byDebuffs: cap }) };
}
/** 唯一的强度要么没写名字，要么写的就是这一种。 */
function isAbout({ mods = [] }, [strength], side) {
  if (!strength || /^[~+-]?\d+(?:\.\d+)?%?$/.test(strength.text) || !IS_NAMED.test(strength.text)) return true;
  const { flat = {} } = namedStrength(strength.text, side) ?? {};
  return Object.keys(flat).length === mods.length && mods.every((key) => flat[key] !== undefined);
}
const IS_NAMED = /^[~+-]?\d+(?:\.\d+)?% [A-Z]/;

/** 没有模拟的，按前提归在一起。 */
function unknownOf(parts, left) {
  const byWhen = new Map();
  for (const { when, zh } of parts) byWhen.set(when, [...(byWhen.get(when) ?? []), zh]);
  const groups = [...byWhen].filter(([, words]) => listed(words)).map(([when, words]) => (when ? `${occasionOf(when)}：${listed(words)}` : listed(words)));
  return [...groups, ...(left.length > 0 ? [`数值 ${listed(left)}`] : [])].join('；') || undefined;
}

/**
 * @param {string} name
 * @param {string[]} notes 名字后面的几个括号
 * @param {ReturnType<typeof import('./read-status.js').readDetails>} details
 * @param {'good'|'bad'} side
 * @returns {StatusKind}
 */
export function ownStatus(name, notes, details, side) {
  const { phrases, strengths: written } = readBrackets(notes);
  // 「50% DEF Up」没写在「Strength」后面，也是强度。
  const isNumber = ({ text, when }) => !when && /^\d(?!\S*-(?:hit|turn)\b)/.test(text) && !/\bDMG to\b/.test(text) && !lookUp(PHRASES, text);
  const strengths = [...written, ...phrases.filter(isNumber).map(({ text }) => ({ text, notes: [] }))];
  const parts = phrases.filter((phrase) => !isNumber(phrase)).map(readPart);
  const open = parts.filter(({ flags, isIdle, given }) => !flags && !isIdle && !given);
  const isSingle = open.length === 1 && !open[0].when && strengths.length <= 1 && !strengths[0]?.when && isAbout(open[0], strengths, side);
  const alone = isSingle ? single(open[0], strengths, details) : null;
  const { flat, flags = [], left = [], percent: _, ...turn } = alone ? {} : readStrengths(strengths, parts, details, side);

  // 数值写在句子里的。每回合的变化、带数值的作用，一个状态只记得下一种。
  const given = { flags: [...flags], ...(alone ?? turn), flat };
  const missed = new Set();
  for (const part of parts) {
    if (!part.given || part.when) continue;
    const { flat: more, flags: marks = [], ...rest } = part.given;
    if (rest.value !== undefined && given.value !== undefined) {
      missed.add(part);
      continue;
    }
    Object.assign(given, rest, more && { flat: { ...given.flat, ...more } });
    given.flags.push(...marks);
  }
  const all = [...new Set([...parts.flatMap((part) => (part.when ? [] : (part.flags ?? []))), ...given.flags])];
  const acting = new Set(Object.keys({ ...given.mods, ...given.flat }));
  for (const key of [...acting, ...all]) for (const covered of COVERS[key] ?? []) acting.add(covered);

  const isDone = (part) => !part.when && !missed.has(part) && (part.flags || part.isIdle || part.given || (part.perTurn ? given.perTurn : part.mods?.every((key) => acting.has(key))));
  return compact({
    label: name,
    side,
    turns: null,
    text: listed(parts.filter((part) => isDone(part) && !(part.mods && given.flat) && !part.given?.flat).map(({ zh }) => zh)) || undefined,
    unknown: unknownOf(parts.filter((part) => !isDone(part)), left),
    ...given,
    ...(given.perTurn && { known: true }),
    flags: all.length > 0 ? all : undefined,
  });
}

const richness = ({ mods, flat, flags, perTurn, text = '', unknown = '' }) => [mods, flat, flags, perTurn].filter(Boolean).length * 1000 + text.length + unknown.length;
/** 同一个状态在几处都有说明时，留下写得最详细的。 @param {StatusKind|undefined} known @param {StatusKind} kind */
export const richer = (known, kind) => (known && richness(known) >= richness(kind) ? known : kind);
