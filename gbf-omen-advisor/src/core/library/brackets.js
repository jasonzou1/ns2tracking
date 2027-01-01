/**
 * 拆开状态名字后面的括号：「ATK is boosted / At end of turn: HP is restored, Strength: 30% ATK Up, Duration: 3 turns」
 * → 一句句作用，和一个个强度。冒号前面的是前提，管到下一个前提，或者「Duration」这类细节为止。
 *
 * 各自是什么意思在 own-status.js 里查；持续多久、怎么叠加由 read-status.js 读。
 */
import { fold, groupsIn, withoutGroups } from './tokens.js';

/** 「ATK, DEF, and multiattack rate are boosted」是一句，逗号后面另起一句或者是数字时才断开。 */
const CUT = /\s*[;.]\s+|\s+\/\s+|,\s+(?=[A-Z][a-z'&]|DMG cap:|changes |(?:and )?[~+-]?\d)|\s+and\s+(?=-?\d+% )/;
/** 持续多久、怎么叠加、命中率，都不是作用。 */
const DETAIL = new RegExp(
  `^(?:${[
    '(?:Base(?: Accuracy)?|Accuracy|Duration|Multiplier|Stacking|(?:DMG|Healing|Recovery) cap):',
    'Base Accuracy\\b',
    'Max(?: lvl| hype lvl| level)?:? (?:Lvl )?\\+?\\d',
    "Can't be (?:removed|extended|stacked)",
    '(?:Lvl|Level) \\d+: (?:\\d|Can\'t be removed)',
    '(?:DMG Cut|Varies)$',
    '(?:Stackable|Local status effect|Field effect|Verification needed|Unaffected by|Guaranteed to land|Special Buff|Perpetuity|Unique|Indefinite|Only takes)\\b',
  ].join('|')})`,
  'i',
);
/** 只有数字或者一个词的，是前后几项剩下的零头。 */
const SCRAP = /^[~+-]?\d[\d.~–-]*%?(?: (?:times?|uses?|turns?|hits?|seconds?|base accuracy)\b.*)?$|^\S*$/i;
const HEAD = /^([^:]{2,120}): ?(.*)$/;
/** 一直成立的前提：状态还在的时候，和角色练到的等级（资料都按练满算）。 */
const ALWAYS = /^(?:while (?:in effect|deployed)|equivalent to .+|(?:at )?(?:level|lvl) [5-9]\d|(?:at )?(?:level|lvl) 1\d\d)$/i;

/** 强度自己的括号里写着上限、乘区的，和强度留在一起；整句说明又抄了一遍的也不用再拆。 */
const ABOUT_NUMBER = /^(?:~?\d|(?:DMG|Healing|Recovery) cap\b|Multiplier: |Max: )|\bStrength: /i;
const IS_STRENGTH = /^[~+-]?\d|^guaranteed /i;
/** 「100% / 30% Armored」：前面那个数字是几率，两项其实是一项。 */
const IS_PAIRED = /^\d+% (?:Armored|Critical)\b/i;

/**
 * @typedef {object} Piece
 * @property {string} text
 * @property {string} [when] 前提，英文原文
 *
 * @param {string[]} notes 几个括号里的文字
 * @returns {{phrases: Piece[], strengths: (Piece & {notes: string[]})[]}} 强度的 notes 是它自己的括号
 */
export function readBrackets(notes) {
  const found = { phrases: [], strengths: [] };
  for (const note of notes) walk(note, undefined, found);
  return found;
}

function walk(text, outer, found) {
  const { line, groups } = fold(text);
  let when = outer;
  let isStrength = false;
  for (const raw of line.split(CUT)) {
    let piece = raw.replace(/^(?:[,;/\s]|and )+|[.,;/\s]+$/g, '');
    const last = isStrength && found.strengths.at(-1);
    if (last && /^(?:DMG|Healing|Recovery) cap: /i.test(piece)) {
      last.notes.push(piece);
      continue;
    }
    if (DETAIL.test(piece)) {
      [when, isStrength] = [outer, false];
      continue;
    }
    const [, head, body] = /^Strength: /i.test(piece) ? [] : (HEAD.exec(piece) ?? []);
    if (head) {
      [when, piece, isStrength] = [ALWAYS.test(withoutGroups(head)) ? outer : withoutGroups(head), body, false];
    }
    if (/^Strength: /i.test(piece)) {
      if (!head) when = outer;
      [piece, isStrength] = [piece.replace(/^Strength: ?/i, ''), true];
    }
    const words = withoutGroups(piece);
    const own = groupsIn(piece, groups);
    if (isStrength && IS_STRENGTH.test(words)) {
      const before = found.strengths.at(-1);
      if (last && IS_PAIRED.test(words) && /^\d+%$/.test(before.text)) before.text += ` / ${words}`;
      else found.strengths.push({ text: words, notes: [], ...(when && { when }) });
      found.strengths.at(-1).notes.push(...own.filter((each) => ABOUT_NUMBER.test(each)));
      for (const inside of own) if (!ABOUT_NUMBER.test(inside)) walk(inside, when, found);
      continue;
    }
    isStrength = false;
    if (!SCRAP.test(words) && !found.phrases.some((each) => each.text === words && each.when === when)) found.phrases.push({ text: words, ...(when && { when }) });
    for (const inside of own) walk(inside, when, found);
  }
}
