/**
 * 编队页上的武器技能 → 资料库里这把武器每一格选的是哪一种。
 *
 * 能换的就是固定的几组。先看名字：英文版的直接比，日文版的按对照表和读音比；名字认不出来，
 * 再看说明里说的是哪几件事（HP 多少、连击、哪种上限……）。都分不清就不猜，用资料库里排第一的，由玩家自己选。
 */
import { ABSENT } from './listed.js';
import { nameScore } from './match.js';
import { headOf } from './read-weapons.js';

/* ---------- 名字 ---------- */

/** 日文名里有这几个字的，英文名里是哪个词。 */
const WORDS = [
  ['アルファ・リベレイション', 'α Revelation'],
  ['ベータ・リベレイション', 'β Revelation'],
  ['ガンマ・リベレイション', 'γ Revelation'],
  ['デルタ・リベレイション', 'Δ Revelation'],
  ['狡知の誘惑', 'Cunning Temptation'],
  ['禁忌の果実', 'Forbidden Fruit'],
  ['邪悪と罪', 'Wicked Conduct'],
  ['虚偽と詐術', 'Deceitful Fallacy'],
  ['渾身', 'Stamina'],
  ['背水', 'Enmity'],
  ['三手', 'Trium'],
  ['進境', 'Progression'],
  ['極破', 'Ruination'],
  ['極技', 'Honing'],
  ['極奥', 'Fathoms'],
  ['神撃', 'Godstrike'],
  ['神技', 'Godflair'],
  ['神奥', 'Godheart'],
  ['・ビス', 'Parity'],
  ['・プレナム', 'Plenum'],
  ['アッグレシオ', 'Aggressio'],
  ['ファクルタス', 'Facultas'],
  ['アルカヌム', 'Arcanum'],
  ['カテーナ', 'Catena'],
  ['フォルティス', 'Fortis'],
  ['サナーティオ', 'Sanatio'],
  ['インペトゥス', 'Impetus'],
  ['エーラーティオ', 'Elatio'],
  ['スカンデレ・エナ', 'Fortis'],
  ['スカンデレ・ディオ', 'Sanatio'],
  ['スカンデレ・トリア', 'Impetus'],
  ['スカンデレ・テーセラ', 'Elatio'],
];

const NUMERAL = /\s*(IV|V|I{1,3})$/;
const LEVELS = ['', 'I', 'II', 'III', 'IV', 'V'];
/** 名字最后的罗马数字是几，没写的是 1。 */
const numeralOf = (name) => Math.max(1, LEVELS.indexOf(NUMERAL.exec(name)?.[1] ?? ''));
const plain = (name) => name.normalize('NFKC').replace(/ \((?!.*Lv).*\)$/i, '').trim();
const bare = (name) => plain(name).replace(NUMERAL, '').toLowerCase();

/** 读音像到这个程度，并且比第二像的多出一截，才算同一个名字。 */
const [SOUNDS_ALIKE, CLEAR] = [0.75, 0.2];

/** 名字对得上的那几个（升级前后的名字一样）。 @param {string} name @param {{name: string}[]} choices @returns {number[]} */
function byName(name, choices) {
  const pick = (isSame) => choices.flatMap((choice, i) => (isSame(plain(choice.name)) ? [i] : []));
  const equal = pick((other) => bare(other) === bare(name));
  if (equal.length > 0) return equal;
  const shown = plain(name);
  const word = WORDS.find(([japanese]) => shown.includes(japanese))?.[1];
  if (word) return pick((other) => other.includes(word));
  // 「グラディウス・プレナム」：同一组的开头都一样，只比最后一个词。
  const tail = shown.replace(NUMERAL, '').split('・').at(-1);
  const scores = choices.map((choice) => nameScore(tail, plain(choice.name).replace(NUMERAL, '').split(' ').at(-1)));
  const [best, second = 0] = [...scores].sort((a, b) => b - a);
  return best >= SOUNDS_ALIKE && best - second >= CLEAR ? [scores.indexOf(best)] : [];
}

/* ---------- 说明 ---------- */

const [FIRE, WATER, EARTH, WIND, LIGHT, DARK] = ['火|Fire', '水|Water', '土|Earth', '風|Wind', '光|Light', '闇|Dark'];
const cutOf = (element) => {
  const [japanese, english] = element.split('|');
  return [new RegExp(`${japanese}属性(?:の)?(?:被)?ダメージ(?:を)?(?:軽減|カット)`), new RegExp(`${english} DMG reduction`, 'i')];
};
/** 说明里提到的一件事：[日文的写法, 英文的写法]。 */
const TOPICS = [
  [/HPが多い/, /how high/i],
  [/HPが少ない|HPが低い/, /how low/i],
  [/連続攻撃|ダブルアタック|トリプルアタック/, /multiattack|(?:double|triple) attack/i],
  [/クリティカル/, /critical/i],
  [/最大HP(?!が?50%以下)/, /max HP|\bHP \+/i],
  // 日文只写「属性攻撃力が上昇」，不写随回合变强。
  [/経過ターン|ターン(?:経過|数)|属性攻撃力が上昇/, /turns passed/i],
  [/通常攻撃[^/。]*上限/, /\bNA DMG cap/i],
  [/アビリティ[^/。]*上限/, /\bskill DMG cap/i],
  [/奥義[^/。]*上限/, /\bCA (?:DMG )?cap/i],
  [/チェイン[^/。]*上限/, /\bchain burst DMG cap/i],
  [/(?<!通常攻撃|アビリティ|奥義|バースト|通常攻撃の|アビリティの|奥義の|バーストの)(?:与)?ダメージ(?:の)?上限/, /(?<!NA |skill |CA |burst |Chain )DMG cap/i],
  [/通常攻撃(?![^/。]*上限)/, /\b(?:supplement|amplify)\b[^.,/]*\bNA DMG/i],
  [/アビリティ(?![^/。]*上限)/, /\b(?:supplement|amplify)\b[^.,/]*\bskill DMG/i],
  [/奥義性能/, /\bCA specs|\bboost to CA DMG(?! cap)/i],
  [/奥義の与ダメージ/, /\b(?:supplement|amplify)\b[^./]*\bCA DMG(?! cap)/i],
  [/ダメージを受ける/, /\bTake [^./]*\bDMG/],
  [/チェインバースト(?![^/。]*上限)/, /\bchain burst (?:specs|DMG(?! cap))/i],
  [/奥義ゲージ/, /\bcharge bar\b/i],
  [/回復/, /\bheal/i],
  [/有利(?:な)?属性/, /\bsuperior element/i],
  [/無属性の敵/, /\bnon-elemental/i],
  [/バトル開始時/, /\bstart of battle/i],
  [/ターン終了時/, /\bend of turn/i],
  [/追撃/, /\bBonus [A-Za-z ]*DMG/i],
  [/防御/, /\bDEF\b/],
  ...[FIRE, WATER, EARTH, WIND, LIGHT, DARK].map(cutOf),
  [/弱体/, /\bdebuff/i],
  [/HP[をが]?10000/, /\b10,?000\b(?! Plain)/],
];
/** 说的是奥义多出来的效果，和技能本身无关，游戏的说明里也不写。 */
const ownWords = (text) => text.normalize('NFKC').replace(/ Additional CA effect:.*$/s, '').replace(/ \((?:Activates|Multiplier|Unlocks)[^()]*\)/g, '');
const topicsIn = (text, language) => TOPICS.map((patterns) => patterns[language].test(text));

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
/** 说的是同一些事的那几个：游戏里写的那几件都要有，多出来的越少越好。 @returns {number[]} */
function byText(text, choices) {
  const words = ownWords(text);
  const seen = topicsIn(words, JAPANESE.test(words) ? 0 : 1);
  if (!seen.includes(true)) return [];
  const extras = choices.map(({ text: other, isGate }) => {
    const listed = topicsIn(ownWords(other), 1);
    return !isGate && seen.every((has, i) => !has || listed[i]) ? listed.filter((has, i) => has && !seen[i]).length : Infinity;
  });
  const fewest = Math.min(...extras);
  return fewest === Infinity ? [] : extras.flatMap((count, i) => (count === fewest ? [i] : []));
}

/* ---------- 大小 ---------- */

/** 小、中、大、特大，日文写在括号里。 */
const SIZE = /[(（](小|中|大|特大)[)）]|\b(small|medium|big|massive)\b/gi;
const RANKS = { 小: 1, 中: 2, 大: 3, 特大: 4, small: 1, medium: 2, big: 3, massive: 4 };
const sizesIn = (text) => [...ownWords(text).matchAll(SIZE)].map(([, japanese, english]) => RANKS[japanese ?? english.toLowerCase()]);
/** 编队页上的比资料库里的小一号：武器还没突破到最高，技能还没升级。 */
const isWeaker = (seen, listed) => sizesIn(seen.text)[0] < sizesIn(listed.text)[0];

/* ---------- 一把武器 ---------- */

/** 第 4 个技能要练到什么程度才有。游戏的编队页有没有写第 4 个不确定，所以照等级看。 */
function isUnlocked({ text }, { level, awakeningLevel = 0 }) {
  const atLevel = /\bUnlocks at level (\d+)/i.exec(text)?.[1];
  const atAwakening = /\bUnlocks at Awakening (?:lvl|level) (\d+)/i.exec(text)?.[1];
  return (atLevel !== undefined && (level ?? 0) >= Number(atLevel)) || (atAwakening !== undefined && awakeningLevel >= Number(atAwakening));
}
/** 编队页上一定会写的有几格。 */
const SHOWN_SLOTS = 3;

const isOneSkill = (choices) => new Set(choices.map(({ name }) => bare(name))).size === 1;

/** 一格里选的是第几种；不确定是 null。 */
function choiceIn(seen, slot) {
  if (slot.length === 1) return 0;
  const named = isOneSkill(slot) ? [...slot.keys()] : byName(seen.name, slot);
  let found = named.length > 0 ? named : byText(seen.text, slot);
  // 还剩几个的，再看罗马数字（升级前后）、各写了多大、是不是方阵系的。
  const sizes = sizesIn(seen.text).join();
  const isMagna = seen.name.includes('方陣');
  for (const isSame of [({ name }) => numeralOf(plain(name)) === numeralOf(plain(seen.name)), ({ text }) => sizesIn(text).join() === sizes, ({ name }) => (headOf(name)?.frame === 'magna') === isMagna]) {
    const fewer = found.filter((i) => isSame(slot[i]));
    if (fewer.length > 0) found = fewer;
  }
  // 剩下的只是升级前后的，就用升级之后的。
  return found.length > 0 && isOneSkill(found.map((i) => slot[i])) ? found[0] : null;
}

/**
 * @param {Pick<import('../gear.js').DeckWeapon, 'skills'|'level'|'awakeningLevel'>} weapon 编队页上的
 * @param {{name: string, text: string, isGate?: boolean}[][]} slots 资料库里每一格能选的，见 weapon-slots.js
 * @returns {{options: number[], unsure: number[], weaker: number[]}} options 给 listed.js，没解锁的那格是 ABSENT；
 *   unsure 是认不出选了哪种的是第几格，weaker 是比资料库里写的小一号的
 */
export function matchWeapon(weapon, slots) {
  const seen = new Map(weapon.skills.map((skill, i) => [skill.slot ?? i + 1, skill]));
  const [unsure, weaker] = [[], []];
  // 一个技能都没读到的，多半是格式变了，不能当成全都没解锁。
  if (seen.size === 0) return { options: [], unsure: slots.flatMap((slot, i) => (slot.length > 1 ? [i + 1] : [])), weaker };
  const options = slots.map((slot, i) => {
    const own = seen.get(i + 1);
    if (!own) return i >= SHOWN_SLOTS && isUnlocked(slot[0], weapon) ? 0 : ABSENT;
    const choice = choiceIn(own, slot);
    if (choice === null) unsure.push(i + 1);
    else if (isWeaker(own, slot[choice])) weaker.push(i + 1);
    return choice ?? 0;
  });
  return { options, unsure, weaker };
}
