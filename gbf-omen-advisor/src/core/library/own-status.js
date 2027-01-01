/**
 * 角色自己的状态：只有英文名，作用写在括号里，例如
 * 「Jewel Glitz (ATK is boosted / Double attack rate is boosted, Strength: 50% ATK Up / 80% DA Up)」。
 *
 * 写了数值、引擎里又有对应作用的，在练习场里真的起作用；其余的翻译出来，注明没有模拟，不拿常见的数值去猜。
 */
import { modKind } from '../practice/mods.js';
import { STATUS_BOOK } from '../practice/status-book.js';
import { compact, knownStatus, readName } from './names.js';
import { NAMED_MODS, PHRASES, STATS } from './status-words.js';

/** @typedef {import('../practice/status-book.js').StatusKind} StatusKind */

/* ---------- 一句说明 ---------- */

const ELEMENT_ZH = { fire: '火', water: '水', earth: '土', wind: '风', light: '光', dark: '暗' };
const elementWord = (word) => ELEMENT_ZH[word?.toLowerCase()] ?? word ?? '';

/** 说的是数值变多变少，而不是另外做一件事。 */
const IS_CHANGE = /\b(?:boosted|raised|lowered|reduced|amplified|supplemented)\b|^(?:sharp |big |small )?(?:boost|hit) to\b|^deals bonus\b/i;
/** 只在某种情况下有用，或者说的是别人：分不清后面哪个数值是它的。 */
const IS_LIMITED = /\b(?:against|while|when|if|upon|each time|based on(?! how (?:high|low)))\b|\ballies'|^[A-Z][\w-]+'s /i;
const EVERY_ATTACK = / (?:upon|for|on) (?:one-foe )?(?:one-ally )?(?:normal )?attacks\b/gi;

/** 「ATK, DEF, and multiattack rate are greatly boosted」「Boost to DMG cap」：改变哪些数值，变多还是变少。 */
function readChange(phrase) {
  const [, plain, size = '', verb] = /^(.+?) (?:is|are) ((?:greatly|sharply|slightly) )?(boosted|raised|lowered)$/i.exec(phrase) ?? [];
  const [, large, kind, named] = /^(sharp |big )?(boost|hit) to (.+)$/i.exec(phrase) ?? [];
  const keys = (plain ?? named)?.split(/,\s*(?:and )?|\s+and\s+/).map((stat) => STATS[stat.toLowerCase()]);
  if (!keys?.every(Boolean)) return {};
  const mods = [...new Set(keys.flat())];
  const isUp = /boost|raise/i.test(verb ?? kind);
  const isLarge = large || /greatly|sharply/i.test(size);
  return { zh: `${mods.map((key) => modKind(key).label).join('、')}${isLarge ? '大幅' : ''}${isUp ? '提升' : '下降'}`, mods, sign: isUp ? 1 : -1 };
}

/**
 * @typedef {object} Phrase
 * @property {string} phrase
 * @property {string} [zh]
 * @property {string[]} [mods]    改变哪些数值，多少另外写
 * @property {1|-1} [sign]
 * @property {string[]} [flags]   不需要数值的作用
 * @property {StatusKind['perTurn']} [perTurn]
 * @property {boolean} [isIdle]   和战斗无关，或者只是解释
 */

/** @returns {Phrase} */
function readPhrase(phrase) {
  for (const [pattern, zh, meaning] of PHRASES) {
    const match = pattern.exec(phrase);
    if (match) return { phrase, zh: zh.replace(/\{(\d)\}/g, (_, index) => elementWord(match[index])), ...meaning };
  }
  return { phrase, ...readChange(phrase) };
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

const numbersIn = (text) => {
  const [, value, isPercent] = /^[~+-]?(\d+(?:\.\d+)?)(%?)/.exec(text) ?? [];
  const most = (pattern) => Number(pattern.exec(text)?.[1]) || undefined;
  return value === undefined || /^\S+ ?[-–~] ?\d/.test(text) ? null : { value: Number(value), isPercent: isPercent !== '', cap: most(/DMG cap: ?~?(\d+)/i), healCap: most(/(?:Healing|Recovery) cap: ?~?(\d+)/i), isOfFoe: /foe's max HP/i.test(text) };
};

/** 没写名字的强度，是哪一句的由顺序决定。 */
function strengthOf({ mods, sign = 1, perTurn }, text, side) {
  const numbers = numbersIn(text);
  if (!numbers) return null;
  if (perTurn) return perTurnOf(perTurn, numbers, side);
  if (!mods) return null;
  const { value, isPercent, cap, isOfFoe } = numbers;
  // 「敌人最大 HP 的 1%，最多 30000」：Boss 的 HP 都很高，总是打满。
  const keys = isOfFoe && mods[0] === 'taken' ? ['takenSupplement'] : mods;
  const amount = isOfFoe ? cap : value;
  const isFit = keys.every((key) => (modKind(key).unit === '%') === (isPercent && !isOfFoe));
  return amount && isFit ? { flat: Object.fromEntries(keys.map((key) => [key, sign * amount])) } : null;
}

/** 写了名字的强度：「30% ATK Up」「Guaranteed TA」「10% boost to charge bar at end of turn」。 */
function namedStrength(text, side) {
  const [, charge] = /^(\d+)% boost to charge bars?(?: (?:at end of|every|each) turn)?$/i.exec(text) ?? [];
  if (charge) return { perTurn: 'charge', value: Number(charge), unit: '%' };
  const [, drain] = /^(\d+) (?:turn-based DMG|DMG (?:per|every|each) turn)$/i.exec(text) ?? [];
  if (drain) return perTurnOf('damage', { value: Number(drain) }, side);
  if (/^guaranteed (?:TA|triple attacks?)$/i.test(text)) return { flags: ['sureTa'] };
  const { name, value, count, amount } = readName(text);
  const number = value ?? count;
  if (number === undefined || amount !== undefined || /^\S+ ?[-–~] ?\d/.test(text)) return null;
  const mods = NAMED_MODS[name.toLowerCase()] ?? STATUS_BOOK[knownStatus(name)?.status]?.mods;
  const isFit = mods && Object.keys(mods).every((key) => (modKind(key).unit === '%') === (value !== undefined));
  return isFit ? { flat: Object.fromEntries(Object.entries(mods).map(([key, each]) => [key, each * number])) } : null;
}

/** 「20% DA / 20% TA Down」：省掉的 Up、Down 补上。 */
const completed = (texts) => texts.map((text, i) => (/^\d+% (?:DA|TA|ATK|DEF)$/.test(text) ? `${text} ${/\b(?:Up|Down)$/.exec(texts.slice(i).find((each) => /\b(?:Up|Down)$/.test(each)) ?? '')?.[0] ?? ''}`.trim() : text));

/** 各个强度分别是什么；看不懂的留在 left。 @returns {{flat?: object, perTurn?: string, value?: number, percent?: number, unit?: string, flags: string[], left: string[]}} */
function readStrengths(strengths, open, side) {
  const found = { flags: [], left: [] };
  completed(strengths).forEach((text, i) => {
    const drains = open.filter(({ perTurn }) => perTurn);
    const owner = strengths.length === open.length ? open[i] : /\bmax HP\b/i.test(text) && drains.length === 1 ? drains[0] : null;
    const read = namedStrength(text, side) ?? (owner && strengthOf(owner, text, side));
    if (!read) {
      found.left.push(text);
      return;
    }
    const { flat = {}, flags = [], ...rest } = read;
    for (const [key, value] of Object.entries(flat)) found.flat = { ...found.flat, [key]: (found.flat?.[key] ?? 0) + value };
    found.flags.push(...flags);
    Object.assign(found, rest);
  });
  return found;
}

/* ---------- 一个状态 ---------- */

/** 有了这些作用，就不用再说那些数值提升了多少。 */
const COVERS = { sureTa: ['da', 'ta'], sureDa: ['da'] };

const sentence = (words) => words.filter(Boolean).join('、') || undefined;

/**
 * 只写了一种作用、一个数值的：数值记在 value 里，各处附加时可以不一样，叠了几级就是几倍。
 * @param {Phrase} only
 */
function single(only, { value, perDebuff, cap, ofFoeHp, multiplier }) {
  const strength = ofFoeHp ? cap : (perDebuff ?? value);
  // 「每个弱体多少」的要写了最多多少才算得出来。
  if (!only.mods || strength === undefined || (perDebuff && !cap)) return null;
  const keys = only.mods.map((key) => (key === 'attack' && ['Perpetuity', 'Unique', 'Assassin', 'EX'].includes(multiplier) ? 'others' : key));
  return { mods: Object.fromEntries(keys.map((key) => [key, only.sign ?? 1])), value: strength, known: true, unit: modKind(keys[0]).unit, ...(perDebuff && { byDebuffs: cap }) };
}

/**
 * @param {string} name
 * @param {ReturnType<typeof import('./read-status.js').readDetails>} details
 * @param {'good'|'bad'} side
 * @returns {StatusKind}
 */
export function ownStatus(name, details, side) {
  const { phrases = [], strengths = [] } = details;
  const parts = phrases.map(readPhrase);
  const open = parts.filter(({ flags, isIdle }) => !flags && !isIdle);
  const isClear = !open.some(({ phrase }) => IS_CHANGE.test(phrase) && IS_LIMITED.test(phrase.replace(EVERY_ATTACK, '')));
  const isSingle = isClear && open.length === 1 && strengths.length <= 1;
  const alone = isSingle ? single(open[0], details) : null;
  const { flat, flags = [], left = [], percent: _, ...turn } = !alone && isClear ? readStrengths(strengths, open, side) : {};

  const all = [...new Set([...parts.flatMap((part) => part.flags ?? []), ...flags])];
  const acting = new Set([...Object.keys({ ...alone?.mods, ...flat }), ...all.flatMap((flag) => COVERS[flag] ?? [])]);
  if (acting.has('others')) acting.add('attack');
  const isDone = (part) => part.flags || part.isIdle || (part.perTurn ? turn.perTurn : part.mods?.every((key) => acting.has(key)));
  const isListed = (part) => !part.mods && IS_CHANGE.test(part.phrase) && (flat || turn.perTurn);
  return compact({
    label: name,
    side,
    turns: null,
    text: sentence(parts.filter((part) => isDone(part) && (!part.mods || !flat)).map(({ zh, phrase }) => zh ?? phrase)),
    unknown: sentence([...parts.filter((part) => !isDone(part) && !isListed(part)).map(({ zh, phrase }) => zh ?? phrase), ...(flat || turn.perTurn || flags.length > 0 ? left : [])]),
    ...alone,
    ...turn,
    ...(turn.perTurn && { known: true }),
    flat,
    flags: all.length > 0 ? all : undefined,
  });
}

const richness = ({ mods, flat, flags, perTurn, text = '', unknown = '' }) => [mods, flat, flags, perTurn].filter(Boolean).length * 1000 + text.length + unknown.length;
/** 同一个状态在几处都有说明时，留下写得最详细的。 @param {StatusKind|undefined} known @param {StatusKind} kind */
export const richer = (known, kind) => (known && richness(known) >= richness(kind) ? known : kind);
