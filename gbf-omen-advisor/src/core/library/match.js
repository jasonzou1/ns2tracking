/**
 * 把游戏里的角色和资料库对上号。
 *
 * 游戏里显示的是日文名，资料库里是英文名，同一个角色还有好几个版本。先用名字找出可能的几个：
 * 对照表里有的直接比，没有的把片假名转成读音，和英文名比辅音。再看属性、每个技能的间隔和内容挑出是哪个版本。
 */
import { JAPANESE_NAMES } from '../../data/japanese-names.js';

/* ---------- 名字 ---------- */

const VOWELS = 'aiueo';
const ROWS = {
  '': 'アイウエオ',
  k: 'カキクケコ',
  s: 'サシスセソ',
  t: 'タチツテト',
  n: 'ナニヌネノ',
  h: 'ハヒフヘホ',
  m: 'マミムメモ',
  y: 'ヤ-ユ-ヨ',
  r: 'ラリルレロ',
  w: 'ワヰ-ヱヲ',
  g: 'ガギグゲゴ',
  z: 'ザジズゼゾ',
  d: 'ダヂヅデド',
  b: 'バビブベボ',
  p: 'パピプペポ',
};
const KANA = new Map([['ン', 'n'], ['ヴ', 'bu'], ['ッ', ''], ['ー', '']]);
for (const [head, row] of Object.entries(ROWS)) [...row].forEach((kana, i) => kana !== '-' && KANA.set(kana, head + VOWELS[i]));
const SMALL = { ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'a', ュ: 'u', ョ: 'o' };

const toKatakana = (text) => text.replace(/[ぁ-ゖ]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) + 0x60));

/** 片假名 → 大致的读音。「ナルメア」→「narumea」 */
export function romanize(text) {
  let read = '';
  for (const kana of toKatakana(text.normalize('NFKC'))) {
    if (SMALL[kana]) read = read.replace(/[aiueo]$/, '') + (/[aiueo]$/.test(read) && !/[bcdfghjklmnpqrstvwxyz][aiueo]$/.test(read) ? 'w' : '') + SMALL[kana];
    else read += KANA.get(kana) ?? (/[a-z]/i.test(kana) ? kana.toLowerCase() : '');
  }
  return read;
}

/** 日文分不清的读成一样。 */
const sounds = (latin) =>
  latin
    .toLowerCase()
    .replace(/ph/g, 'h')
    .replace(/th/g, 't')
    .replace(/ch|sh|ts/g, 's')
    .replace(/qu|q|ck|x/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/f/g, 'h')
    .replace(/v/g, 'b')
    .replace(/l/g, 'r')
    .replace(/j/g, 'z')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^a-z]/g, '');
/** 只留辅音：假名在辅音后面总带一个元音，英文名里没有。 */
const bones = (sound) => sound.replace(/[aeiouyw]/g, '');

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** 「Narmaya (Grand)」→「Narmaya」 */
export const baseName = (name) => name.replace(/ \(.*\)$/, '');
/** 角色显示成游戏里的日文名，后面的版本照旧：「Narmaya (Grand)」→「ナルメア (Grand)」。对照表里没有的不变。 */
export const japaneseName = (name) => {
  const base = baseName(name);
  return Object.hasOwn(JAPANESE_NAMES, base) ? JAPANESE_NAMES[base] + name.slice(base.length) : name;
};
const plain = (name) => name.normalize('NFKC').replace(/[\s・·&＆,，、「」()（）-]/g, '').toLowerCase();

/** 名字有多像，0～1。1 是确定同一个角色。 */
export function nameScore(shown, english) {
  const base = baseName(english);
  if (plain(shown) === plain(base) || plain(shown) === plain(english)) return 1;
  const japanese = JAPANESE_NAMES[base];
  if (japanese) return plain(shown) === plain(japanese) ? 1 : 0;
  const [a, b] = [sounds(romanize(shown)), sounds(base)];
  if (a === '') return 0;
  return (alike(bones(a), bones(b)) * 0.6 + alike(a, b) * 0.4) * 0.95;
}
const alike = (a, b) => (a === b ? 1 : 1 - editDistance(a, b) / Math.max(a.length, b.length));

/* ---------- 版本 ---------- */

/** 名字要这么像才列出来给玩家选，要更像才自动认。 */
const NAME_ENOUGH = 0.55;
const NAME_CLOSE = 0.7;
const MAX_CHOICES = 12;
/** 第一名要比第二名多这么多分，才算认出来了。 */
const CLEAR_LEAD = 1;

/**
 * @typedef {object} Seen 游戏里见到的角色
 * @property {string} name
 * @property {string} [element]
 * @property {{recastMax: number, hits: number}[]} [skills] 按顺序；hits 是说明里写的伤害次数，0 是不打伤害
 *
 * @typedef {object} Candidate 资料库里的角色，来自 library.js 的 profileOf
 * @property {string} id
 * @property {string} name
 * @property {string} element
 * @property {string} [gameId]
 * @property {Outline[][]} forms 每种形态的技能，按顺序
 *
 * @typedef {{recasts: number[], hits: number}} Outline 技能的摘要：各个等级的间隔、打几下
 */

/** 见到的技能和资料里的一套有多像。 @param {Seen['skills']} seen @param {Outline[]} known */
export function fitOf(seen, known) {
  let score = 0;
  seen.forEach(({ recastMax, hits }, i) => {
    const skill = known[i];
    if (!skill) {
      score -= 1;
      return;
    }
    if (recastMax > 0) score += skill.recasts.includes(recastMax) ? 1 : -0.5;
    if (hits > 0 !== skill.hits > 0) score -= 0.5;
    else if (hits > 0) score += hits === skill.hits ? 0.5 : 0;
  });
  return score;
}

function detailScore({ element, skills = [] }, candidate) {
  if (element && candidate.element !== 'any' && element !== candidate.element) return -Infinity;
  return (element ? 1 : 0) + Math.max(...candidate.forms.map((form) => fitOf(skills, form)));
}

/**
 * @param {Seen & {id: string}} seen
 * @param {Candidate[]} candidates
 * @returns {{best: string|null, ranked: {id: string, score: number}[]}} best 是认出来的那个；ranked 是可能的几个，最像的在前
 */
export function matchCharacter(seen, candidates) {
  const exact = candidates.find(({ gameId }) => gameId && gameId === seen.id);
  if (exact) return { best: exact.id, ranked: [{ id: exact.id, score: Infinity }] };
  const named = candidates.map((candidate) => ({ candidate, name: nameScore(seen.name, candidate.name) })).filter(({ name }) => name >= NAME_ENOUGH);
  // 名字完全对上的，就不用看只是读音像的了。
  const sure = named.filter(({ name }) => name === 1);
  const ranked = (sure.length > 0 ? sure : named)
    .map(({ candidate, name }) => ({ id: candidate.id, name, score: name * 4 + detailScore(seen, candidate) }))
    .filter(({ score }) => score > -Infinity)
    .sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  const isClear = first && first.name >= NAME_CLOSE && first.score - (second?.score ?? -Infinity) >= CLEAR_LEAD;
  return { best: isClear ? first.id : null, ranked: ranked.slice(0, MAX_CHOICES).map(({ id, score }) => ({ id, score })) };
}
