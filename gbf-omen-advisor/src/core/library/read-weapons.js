/**
 * 把 wiki 上的武器技能换成练习场和计算器能用的加成。
 *
 * 武器页只写「Big boost to fire allies' ATK」，不写数值。这里认出是哪一种技能（Might）、多大（big）、受哪种加护增强，
 * 数值由 ../damage/skill-kinds.js 给。认不出来的句子原样留着，界面上写「没有模拟」，不猜。
 */
import { columnOf, skillOf, ultimaGains } from '../damage/skill-kinds.js';
import { REAL_ELEMENTS } from '../elements.js';
import { readBoosts } from './read-boosts.js';
import { readEffects } from './read-effects.js';
import { readPassive } from './read-passives.js';
import { compact } from './names.js';
import { fold, groupsIn, listItems, sentences, tidy, unfold, withoutGroups } from './tokens.js';
import { KIND_WORDS } from './who-when.js';

/**
 * @typedef {import('../damage/weapon-skills.js').WeaponSkill & {among?: string[], element?: string, isMainOnly?: true, isGuess?: true}} Part
 *   among：对谁有用，要同时符合这几条，写法见 ../practice/effects.js 的 AMONG；空的是全队，没写就是和技能同属性的队员。
 *   element：技能的属性，没写就和武器一样。少数武器带着别的属性的技能。
 *   isMainOnly：只在当主手时有用。isGuess：没有这种大小的数据，用了最接近的
 *
 * @typedef {object} GridSkill
 * @property {string} name
 * @property {string} text     整理过的英文
 * @property {Part[]} parts    能模拟的加成
 * @property {{traits: import('./read-passives.js').Trait[], isMainOnly: boolean}} [held] 像角色的被动那样发动的
 * @property {import('./read-effects.js').Reading} [ca] 拿在主手时，奥义多出来的效果
 * @property {string[]} unread 没读懂的，或者读懂了但没有模拟的
 * @property {true} [isGate]   空着的一格，要选装哪种钥匙才有效果
 */

/* ---------- 名字 ---------- */

/** 名字开头的词：受哪种加护增强，以及神石系的大小。最后一组是六龙的武器，说明里写「特大」，其实比别的特大更大。 */
const HEADS = {
  normal: { ancestral: ['Firestorm', 'Flood', 'Landslide', 'Gale', 'Authority', 'Eclipse'], small: ['Fire', 'Water', 'Earth', 'Wind', 'Light', 'Dark'], medium: ['Hellfire', 'Tsunami', 'Mountain', 'Whirlwind', 'Thunder', 'Hatred'], big: ['Inferno', 'Hoarfrost', 'Terra', 'Ventosus', 'Zion', 'Oblivion'] },
  magna: { small: ['Ironflame', 'Oceansoul', 'Lifetree', 'Stormwyrm', 'Knightcode', 'Mistfall'] },
  odious: { small: ['Taboo Doomfire', 'Taboo Allowater', 'Taboo Famishgold', 'Taboo Dreadwind', 'Taboo Banelight', 'Taboo Netherfell'] },
};
const HEAD_LIST = Object.entries(HEADS).flatMap(([frame, sizes]) => Object.entries(sizes).flatMap(([size, heads]) => heads.map((head) => ({ head, frame, size }))));
export const headOf = (name) => HEAD_LIST.find(({ head }) => name.startsWith(`${head}'s `) || name.startsWith(`${head}s' `));
/** 开头的词换成另一种属性的，例如「Inferno's Might」→「Terra's Might」。 */
export function headIn(name, element) {
  const { head, frame, size } = headOf(name) ?? {};
  return head ? HEADS[frame][size][REAL_ELEMENTS.indexOf(element)] + name.slice(head.length) : name;
}

/** 受哪种加护增强；开头是别的词的都不受。 @returns {import('../damage/skill-kinds.js').Frame} */
export const frameOf = (name) => headOf(name)?.frame ?? 'ex';
const NUMERAL = / (II|III|IV|V)$/;
const numeralOf = (name) => NUMERAL.exec(name.replace(/ \(.*\)$/, ''))?.[1];

/** 「大」再往上升一级，叫「大 II」：神石系是 II，方阵和禁祸系是 IV。 */
const BIGGER = { normal: 'II', magna: 'IV', odious: 'IV' };
/** 说明里写的大小，结合名字看到底是哪一档。 @param {string} [written] */
function sizeOf(written, name) {
  const size = written?.toLowerCase();
  const { frame, size: own } = headOf(name) ?? {};
  if (own === 'ancestral') return own;
  return size === 'big' && frame && numeralOf(name) === BIGGER[frame] ? 'big II' : size;
}

/** 方阵和禁祸系按罗马数字分大小。 */
const BY_NUMERAL = { II: 'medium', III: 'big', IV: 'big II' };
/** 只知道名字时，按名字认是哪种、多大，例如「Inferno's Might II」。 @param {string} [written] 升级之前的大小 */
function fromName(name, written) {
  const { head, frame, size } = headOf(name) ?? {};
  if (!frame) return null;
  const kind = name.slice(head.length + 2).trim().replace(NUMERAL, '');
  const byName = frame === 'normal' ? (numeralOf(name) === 'III' ? 'massive' : size) : BY_NUMERAL[numeralOf(name)];
  return skillOf(kind, { size: sizeOf(byName ?? written, name), frame });
}

/* ---------- 句子 ---------- */

const EL = REAL_ELEMENTS.join('|');
const SIZE = /\b(small|medium|big|massive|unworldly|ancestral)\b/i;
const SIZE_ALL = new RegExp(SIZE.source, 'gi');
const COUNTED = /how many (?!militis)([a-z]+?)s?(?: weapons)? are equipped/i;

/** 大小换成 ~，属性换成 el，武器种类换成 kind，百分比换成 n%，这样同一种技能的句子都一样。 */
const canonical = (sentence) =>
  withoutGroups(sentence)
    .replace(COUNTED, 'how many of a kind are equipped')
    .replace(new RegExp(`\\b(?:${EL})\\b`, 'gi'), 'el')
    .replace(/\b[a-z]+-specialty\b/gi, 'kind')
    .replace(/~?\b\d+(?:\.\d+)?%/g, 'n%')
    .replace(SIZE_ALL, '~')
    .replace(/\bthe number of turns\b/gi, 'number of turns')
    .replace(/[.;]+$/, '')
    .toLowerCase()
    .trim();

const GREAT = "boost to el allies' atk, def, and dmg cap";
/** 哪句话是哪一种技能。 */
const SENTENCES = {
  Might: ["~ boost to el allies' atk", "~ boost to kind el allies' atk"],
  Essence: ["~ boost to el primal allies' atk"],
  Majesty: ["~ boost to el allies' atk and max hp"],
  Apotheosis: ["~ boost to el allies' atk and max hp / ~ amplifying boost to dmg"],
  Enmity: ["~ boost to el allies' atk based on how low hp is"],
  Stamina: ["~ boost to el allies' atk based on how high hp is"],
  Celere: ["~ boost to el allies' atk and critical hit rate"],
  Fandango: ["~ boost to el allies' atk / ~ boost to triple attack rate"],
  Primacy: ["~ boost to el allies' atk and double attack rate", "~ boost to el allies' atk / ~ boost to double attack rate for el allies"],
  Progression: ["~ boost to el allies' el atk based on number of turns passed"],
  Calamity: ["boost to el allies' atk based on number of turns passed"],
  Tyranny: ["~ boost to el allies' atk / n% cut to el allies' max hp"],
  Haunt: ["~ boost to el allies' atk / n% hit to double attack rate"],
  Bloodrage: ["~ boost to el allies' atk and critical hit rate / n% hit to def", "~ boost to el allies' atk and critical hit rate / -n% def"],
  Bloodshed: ["~ boost to el allies' atk / take dmg worth n% of max hp at battle start"],
  Insignia: ["~ boost to el allies' atk / take n% dmg every turn", "~ boost to el allies' atk / take dmg every turn", "~ boost to el allies' atk / take n% dmg based on max hp every turn"],
  Impalement: ["el allies ignore a ~ percentage of foes' def / ~ boost to atk"],
  Puncturing: ["el allies ignore a ~ percentage of foes' def"],
  'Preemptive Blade': ["boost to el allies' atk for first 8 turns of battle"],

  Aegis: ["~ boost to el allies' max hp"],
  Auspice: ["~ boost to el allies' max hp and healing cap"],
  Grace: ["~ boost to el allies' max hp and debuff resistance"],
  Heroism: ["~ boost to el allies' max hp and double attack rate"],
  Encouragement: ["~ boost to el allies' max hp / ~ boost to triple attack rate", "~ boost to el allies' max hp and triple attack rate"],
  Bladeshield: ["~ boost to el allies' max hp and critical hit rate"],
  Verve: ["~ boost to el allies' max hp / ~ boost to atk based on how high hp is"],
  Garrison: ["~ boost to el allies' def based on how low hp is"],
  Bastion: ["~ boost to el allies' atk and def based on how low hp is"],
  Healing: ["~ boost to el allies' healing cap", '~ boost to healing cap for el allies'],
  Refuge: ["~ boost to el allies' debuff resistance"],
  Dodge: ['slight chance to dodge and counter for el allies', 'slight chance to dodge and counter'],
  'Preemptive Wall': ['boost to def for el allies for first 8 turns of battle', "boost to el allies' def for first 8 turns of battle"],
  'Preemptive Barrier': ['all el allies gain shield at start of battle'],

  Verity: ["~ boost to el allies' critical hit rate"],
  Trium: ["~ boost to el allies' multiattack rate"],
  'Dual-Edge': ['~ boost to double attack rate for el allies', "~ boost to el allies' double attack rate"],
  Devastation: ["~ boost to el allies' triple attack rate", '~ boost to triple attack rate for el allies'],
  Restraint: ["~ boost to el allies' double attack rate and critical hit rate"],
  Spearhead: ["~ boost to el allies' triple attack rate and critical hit rate"],
  Precocity: ["~ boost to el allies' critical hit rate and healing cap"],
  Sapience: ["~ boost to el allies' triple attack rate and healing cap"],
  Abandon: ["boost to el allies' multiattack rate based on turns passed", "boost to el allies' multiattack rate based on number of turns passed"],
  Exertion: ["boost to el allies' multiattack rate based on how high their hp is"],
  Surge: ["boost to el allies' multiattack rate based on how low their hp is"],
  Deathstrike: ['~ bonus el dmg effect to el allies'],
  Blow: ["n% bonus el dmg effect to third hit of el allies' triple attacks", "n% bonus el dmg effect to the third hit of el allies' triple attacks", "bonus el dmg effect to third hit of el allies' triple attacks"],

  Mystery: ["~ boost to el allies' ca dmg"],
  Sentence: ["~ boost to el allies' ca dmg and ca dmg cap"],
  Glory: ["~ boost to el allies' ca specs and chain burst specs"],
  'Chain Force': ['boost to chain burst dmg and chain burst dmg cap'],
  Crux: ["~ supplemental boost to el allies' ca dmg"],
  'Fixed Crux': ["supplement el allies' ca dmg"],
  Quenching: ["supplement el allies' ca dmg based on how high their hp is"],
  Initiation: ["supplement el allies' ca dmg based on how low their hp is"],
  Excelsior: ["boost to el allies' ca dmg cap"],
  Ascendancy: ["n% boost to el allies' special ca dmg cap"],
  Onslaught: ['~ bonus el ca dmg effect to el allies'],

  Arts: ["boost to el allies' skill dmg cap"],
  Tempering: ["~ boost to el allies' skill dmg cap / ~ supplemental boost to skill dmg"],
  Spectacle: ["supplement el allies' skill dmg"],
  Marvel: ["supplement el allies' skill dmg based on how low their hp is"],
  Rigor: ['~ el rigor effect to el allies'],

  Quintessence: ["boost to el allies' dmg cap"],
  Strike: ["boost to el allies' na dmg cap"],
  Maneuver: ["supplement el allies' na dmg"],
  Empowerment: ["~ amplifying boost to el allies' dmg"],
  Demolishment: ["~ amplifying boost to el allies' na dmg"],
  Stratagem: ["~ amplifying boost to el allies' critical hit dmg"],
  Blessing: ["amplify el allies' dmg against el foes by n%", 'amplify seraphic modifier superior elemental dmg by n%'],
  Craft: ["supplement el allies' critical hit dmg"],
  Impulse: ["supplement el allies' critical hit dmg / boost to dmg cap"],
  Pact: ["~ supplemental boost to el allies' dmg"],
  'Fixed Pact': ["supplement el allies' dmg"],
  Fortitude: ["supplement el allies' dmg based on how low hp is"],
  Persistence: ["supplement el allies' dmg based on how high their hp is"],

  Voltage: ['boost to atk based on how many of a kind are equipped'],
  Wrath: ['boost to atk, max hp, and multiattack rate based on how many of a kind are equipped'],
  Charge: ['boost to ca dmg, ca dmg cap, and special ca dmg cap based on how many of a kind are equipped'],
  Fortified: ['boost to def based on how many of a kind are equipped'],
  'Grand Epic': ['n% boost to atk to all allies per epic weapon equipped'],
  Convergence: [`when at least 4 weapons of the same weapon group are equipped: ${GREAT}`],
  Resonator: [`when 3 or more of the same weapon are equipped: ${GREAT}`],
  Valuables: [`when 15 or more weapon skill types are active: ${GREAT}`],
  Vitality: [`${GREAT} based on their max hp`],
  Enforcement: ["when any of el omega, el taboo, or el optimus weapon skills have a boost of n% or above: n% atk boost to el allies' atk and n% boost to el allies' def"],
  Aramis: ["boost to el allies' skill dmg cap / amplify skill dmg"],
  Athos: ["boost to el allies' multiattack rate / amplify na dmg"],
  Porthos: ["amplify el allies' chain dmg and ca dmg"],
  Godstrike: ["n% boost to el allies' na dmg cap, supplement na dmg, amplify superior elemental dmg by n%, and n% reduced dmg taken from el"],
  Godflair: ["n% boost to el allies' skill dmg cap, supplement skill dmg, amplify superior elemental dmg by n%, and n% reduced dmg taken from el"],
  Godheart: ["n% boost to el allies' ca dmg cap, supplement ca dmg, amplify superior elemental dmg by n%, and n% reduced dmg taken from el"],
  Trituration: ["boost to el allies' atk based on how many militis weapons are equipped"],
};
const KIND_BY_SENTENCE = new Map(Object.entries(SENTENCES).flatMap(([kind, list]) => list.map((sentence) => [sentence, kind])));

/** 数哪些武器的几种，武器的名字写在中间，按开头和结尾认。 */
const COUNTING = [
  ['Vitiation', /^boost to atk and dmg cap .*\btaboo\b.* weapon skills are equipped$/],
  ['Vivification', /^boost to atk and dmg cap based on how many weapons with .* weapon skills are equipped$/],
  ['Execration', /^amplify el allies' ca dmg and boost to special ca dmg cap based on how many weapons with /],
  ['Guile', /^(?:amplify skill dmg of el allies|amplify el allies' skill dmg) based on how many weapons with /],
  ['Exalto', /^n% boost to .+ weapon skills$/],
];
/** 说明和别的一样、数值却不同的，按名字认。 */
const BY_NAME = [
  ['Betrayal', /'s Betrayal\b/],
  ['Beast Essence', /^Essence of the (?:East|West|South|North)\b/],
];

function kindOf(sentence, name) {
  const words = canonical(sentence);
  const kind = KIND_BY_SENTENCE.get(words) ?? COUNTING.find(([, pattern]) => pattern.test(words))?.[0];
  return kind && (BY_NAME.find(([, pattern]) => pattern.test(name))?.[0] ?? kind);
}

const numbersIn = (sentence) => [...withoutGroups(sentence).matchAll(/(\d+(?:\.\d+)?)%/g)].map(([, value]) => Number(value));
const weaponIn = (sentence) => KIND_WORDS[COUNTED.exec(withoutGroups(sentence))?.[1].toLowerCase()];
/** 「20% boost to Ironflame's weapon skills」说的是哪一系。 */
const seriesIn = (sentence) => frameOf(sentence.replace(/^.*?\bboost to /i, '').replace(/,.*$/, ' '));

/* ---------- 几项写在一起的 ---------- */

/** 每一项用效果量表里哪种技能的第几列。 */
const STATS = {
  atk: [['Might', 0]],
  'max hp': [['Aegis', 0]],
  hp: [['Aegis', 0]],
  'critical hit rate': [['Verity', 0]],
  'multiattack rate': [['Trium', 0]],
  'double attack rate': [['Dual-Edge', 0]],
  'triple attack rate': [['Fandango', 1]],
  'ca dmg': [['Mystery', 0]],
  'ca dmg cap': [['Sentence', 1]],
  'ca specs': [['Glory', 0], ['Glory', 1]],
  'chain burst specs': [['Glory', 2], ['Glory', 3]],
  'healing cap': [['Healing', 0]],
  'debuff resistance': [['Refuge', 0]],
  'skill dmg cap': [['Tempering', 0]],
};
/** 究极武器的六种和基本的一种。 */
const ULTIMA = /\b(?:Rubell|Dominion|Utopia|Parity|Plenum|Ultio|Ars)\b/;
const BOOST = new RegExp(`^${SIZE.source} boost to (?:(?:all )?(?:[a-z]+-specialty )?(?:[a-z]+ )?allies' |your |MC's )?(.+?)(?: for (?:all )?(?:[a-z]+ )?allies)?(?: when superior element)?$`, 'i');
const listOf = (words) => words.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map((each) => each.trim().toLowerCase()).filter(Boolean);

/** 「Big boost to fire allies' ATK and max HP」：每一项分别查。有一项不认识就是 null。 */
function readSized(sentence, { name, frame }) {
  const gains = [];
  let isGuess = false;
  for (const item of withoutGroups(sentence).split(new RegExp(`(?:,| and) (?=${SIZE.source} boost to )`, 'i')).filter((each) => !/^(?:small|medium|big|massive|unworldly|ancestral)$/i.test(each))) {
    const [, size, rest] = BOOST.exec(item) ?? [];
    if (!size) return null;
    const stats = /^atk based on/i.test(rest) ? [rest.toLowerCase()] : listOf(rest);
    for (const stat of stats) {
      if (ULTIMA.test(name)) {
        const own = ultimaGains(stat, size.toLowerCase());
        if (!own) return null;
        gains.push(...own);
        continue;
      }
      if (!STATS[stat]) return null;
      for (const [kind, column] of STATS[stat]) {
        const found = columnOf(kind, column, { size: sizeOf(size, name), frame });
        gains.push(...found.gains);
        isGuess ||= found.isGuess;
      }
    }
  }
  return { type: canonical(sentence), aura: frame === 'ex' ? null : frame, gains, isGuess };
}

/** 写明了数值、但不是「N% boost to …」的。 */
const WRITTEN = [
  [/^Amplify (?:\w+ allies' )?DMG by (\d+)%$/i, 'amplify'],
  [/^Amplify (?:\w+ allies' )?NA DMG by (\d+)%$/i, 'attackAmplify'],
  [/^Amplify (?:\w+ allies' )?skill DMG by (\d+)%$/i, 'skillAmplify'],
  [/^Amplify (?:\w+ allies' )?CA DMG by (\d+)%$/i, 'caAmplify'],
  [/^Amplify chain (?:burst )?DMG by (\d+)%$/i, 'chainAmplify'],
  [/^Supplement (?:\w+ allies' )?DMG by (\d+)$/i, 'supplement'],
  [/^(\d+)% boost to Fated Chain DMG cap$/i, 'fatalDamage'],
  [/^Ignore (\d+)% of foes' DEF$/i, 'ignoreDefense'],
];
/** 「supplement CA DMG (DMG cap: 400000)」：按敌人的 HP 算，高难的敌人总是顶到上限。 */
const SUPPLEMENT = /^Supplement (?:\w+ allies' )?(?:(NA|CA|skill) )?DMG$/i;
const SUPPLEMENTS = { na: 'attackSupplement', ca: 'caSupplement', skill: 'skillSupplement', all: 'supplement' };
/** 整句都是「Amplify …」这样一项一项列出来的，有一项没读懂也不影响别的。 */
const SEPARATE = /^(?:amplify|supplement)\b/i;
/** 写明了数值的。攻击写明是别的乘区的除外，都是 EX。 @param {string[]} unread */
function readExact(sentence, groups, unread) {
  const gains = [];
  const others = [];
  for (const item of listItems(sentence.replace(/ and (?=(?:supplement|amplify) )/gi, ', '))) {
    const bare = withoutGroups(item).replace(/\bCA cap\b/i, 'CA DMG cap');
    const [pattern, key] = WRITTEN.find(([each]) => each.test(bare)) ?? [];
    const supplement = SUPPLEMENT.exec(bare);
    const most = supplement && /^DMG cap: ~?(\d+)$/i.exec(groupsIn(item, groups)[0])?.[1];
    if (key) gains.push({ key, value: Number(pattern.exec(bare)[1]) });
    else if (most) gains.push({ key: SUPPLEMENTS[supplement[1]?.toLowerCase() ?? 'all'], value: Number(most) });
    // 「Boost to DMG cap by 7%」和「7% boost to DMG cap」一样。
    else others.push(item.replace(/\bCA cap\b/i, 'CA DMG cap').replace(/^Boost to (.+) by (\d+%)$/i, '$2 boost to $1'));
  }
  const isSeparate = gains.length > 0 && others.length > 0 && others.every((item) => SEPARATE.test(item));
  if (isSeparate) unread.push(...others.map((item) => unfold(item, groups)));
  const found = !isSeparate && others.length > 0 && readBoosts(others.join(', '), groups);
  if (!isSeparate && others.length > 0 && !found) return null;
  // 被动给的追击，几种之间只算最高的。
  gains.push(...Object.entries(found ? found.mods : {}).map(([key, value]) => (key === 'echo' ? { key, value, single: 'echo' } : { key: key === 'attack' ? 'ex' : key, value })));
  return { type: canonical(sentence), aura: null, gains, isGuess: false };
}

/* ---------- 对谁有用 ---------- */

const HAS_OWNER = /\ballies\b|\bMC\b|\byour\b/i;
const ONE_ELEMENT = new RegExp(`\\b(${EL}) allies\\b`, 'gi');
/** 说明里只提到一种属性的队员、又和武器不一样的。 */
function ownElement(text, element) {
  const named = new Set([...text.matchAll(ONE_ELEMENT)].map(([, each]) => each.toLowerCase()));
  const [only] = named;
  return element && named.size === 1 && only !== element ? only : undefined;
}

/** @returns {string[]|undefined} 见 Part 的 among */
function whoGets(text) {
  if (/\bMC only\b|\bMC's\b|\byour\b/i.test(text)) return ['leader'];
  const [, kind, element] = new RegExp(`\\b(\\w+)-specialty (?:(${EL}) )?allies\\b`, 'i').exec(text) ?? [];
  if (kind) return [KIND_WORDS[kind.toLowerCase()], element?.toLowerCase()].filter(Boolean);
  const primal = new RegExp(`\\b(${EL}) primal allies\\b`, 'i').exec(text)?.[1];
  if (primal) return ['primal', primal.toLowerCase()];
  return new RegExp(`\\b(?:${EL}) allies\\b|\\bweapon skills\\.?$`, 'i').test(text) ? undefined : [];
}

/* ---------- 升级之后的 ---------- */

/** 「Upgraded at level 120 to Thunder's Primacy: Medium boost …」，有时写在括号里，有时一连写了几级。 */
const UPGRADE = /(\()?\bupgrade[sd]? (?:at level \d+ )?to\b/i;
/** 终末武器的钥匙：升级后名字多一个词，在原来的基础上再加一些。 */
const KEY_UPGRADE = / (?:Ruber|Albus|Ater|Pallidus)\b/;
const NEXT_UPGRADE = /;\s*(?=(?:upgrade[sd]? )?(?:at level \d+ )?to )|(?<=\.)\s+(?=upgraded at level \d+ to )|\s+and\s+(?=[A-Z][a-z]+(?:'s|s') [\w' ]+ at level )/i;
const UPGRADED = /^(?:[Uu]pgrade[sd]? )?(?:at level \d+ )?(?:to:? )?(?<name>[A-Zα-ωΑ-Ω][\w'+ -]*?)(?: at level \d+)?(?:(?::| -) (?<text>.+)| ?\((?<note>(?:[^()]|\([^()]*\))*)\).*)?$/;

/** 升级的说明第一句里有「also」「adds」的。 */
const MORE = /^(?:adds (?=\d)|([^.(]*?)\balso )/i;

/** 从左括号开始，到和它配对的右括号。 */
function inParentheses(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && --depth === 0) return text.slice(start + 1, i);
  }
  return text.slice(start + 1);
}

/**
 * 说明里写着「N 级时升级成某某」的，用最后升级成的：能练到最高的武器，平时用的都是那时候的样子。
 * @returns {{name: string, text: string, size?: string, isNameOnly?: boolean, before?: string}}
 *   isNameOnly：只写了升级后的名字，text 还是升级之前的。before：整段换掉时，升级之前的说明
 */
function lastForm({ name, text }) {
  const { index, 1: bracket } = UPGRADE.exec(text) ?? {};
  if (index === undefined) return { name, text };
  const note = bracket ? inParentheses(text, index) : text.slice(index);
  const steps = note.split(NEXT_UPGRADE);
  const last = steps.at(-1);
  // 名字后面没有接着写效果的，这一句到句号为止。
  const line = / at level \d+\.|^[^:]*?\.(?= )/.test(last) && !/^[^.]*(?::| -) /.test(last) ? last.slice(0, last.indexOf('.')) : last;
  const found = UPGRADED.exec(line.replace(/\.$/, ''))?.groups;
  const rest = bracket ? text.slice(index + note.length + 2) : last.slice(line.length).replace(/^\./, '');
  const before = `${text.slice(0, index)} ${found?.text ? '' : rest}`.trim();
  if (!found) return { name, text: before };
  // 括号里写的是升级后的效果：「III (35% boost to Water allies' ATK; 20% …)」。
  if (/^\d+% /.test(found.note ?? '')) return { name: found.name, text: found.note.replace(/; |, (?=\d+% Bonus )/g, '. ') };
  // 「adds 5% boost to …」「… : also remove 1 buff」是在原来的基础上再加。
  const more = found.text?.replace(MORE, '$1');
  if (found.text && KEY_UPGRADE.test(found.name)) return { name: found.name, text: `${before} ${more}` };
  if (more !== found.text) {
    const earlier = steps.length > 1 ? lastForm({ name, text: text.slice(0, index) + steps.slice(0, -1).join(' ') }) : { text: before };
    return { ...earlier, name: found.name, text: `${earlier.text.replace(/(?<!\.\)?)$/, '.')} ${more}` };
  }
  return found.text ? { name: found.name, text: found.text, before } : { name: found.name, text: before, size: SIZE.exec(found.note ?? '')?.[1], isNameOnly: true };
}

/* ---------- 一个技能 ---------- */

/** 「(Use Emblem of Divinity to pick this skill.)」 */
const HOW_TO_PICK = /\s*\(use [^()]+ to pick this skill\.?\)/gi;
/** 句首说怎么得到的：「Alternate skill 1 (use Gauph Key of Will): …」「Unlocks at level 110: …」。 */
const ORIGIN = /^(?:Alternate skill(?: \d+)?(?: \([^()]*\))?|Unlocks at (?:level|awakening lvl) \d+(?:, when main weapon)?)(?:[.:] ?|$)/i;
/** 只是补充说明，没有新的作用。 */
const REMARK = /^(?:(?:(?:Unlocks?|Upgraded|Base effect|Skill (?:lvl|level)|Stacks additively|Changes to|Alternate|Empowered by|This is the essence)\b|Gain its power by using emblems|A (?:gate|symbol|soul)\b|These gates\b|Emblem of\b)|Strength is\b|DMG cap stacks\b|DMG and cap are\b|Does not stack\b|Cannot be boosted\b|Multiple '|Affect(?:ed by|s allies of any)\b|Draconic Weapons\b|Boost to specs when any of\b|Supplemental DMG (?:for|is) .*\bmax HP)|\bSkill (?:level|lvl) \d+: |\bSL\d+ \d+%|\bat skill level \d+$|^\d+% (?:amplifying )?boost .*\bmax: \d+%.* (?:per|for each) /i;
/** 「0.1% per turn per skill level」单独成句时是补充说明；写在括号里的，外面那句才是效果，不能一起丢掉。 */
const PER_LEVEL = /\bper (?:turn per )?skill level\b/i;
/** 只在当主手时有用，管到后面的每一句。副武器没有模拟，写着「or auxiliary weapon」的也一样。 */
const MAIN_ONLY = /^When main weapon(?: or auxiliary weapon)?(?: ⟦\d+⟧| \(MC only\))?[:,] /i;
/** 除了拿在主手，还要别的条件，例如「When main weapon and foe is in Break: 」。 */
const MAIN_AND_MORE = /^When main weapon\b/i;

/** 空着的一格：究极武器的门、终末武器的图案……，要装上钥匙才有效果。 */
const GATE = /\bA gate to |\bEmpowered by a chosen |\bGain its power by using emblems\b|\bcan be granted power with an anklet\b/;
/** @param {{text: string}} skill */
export const isGate = ({ text }) => GATE.test(text);
/** 奥义多出来的效果，到升级的说明为止。 */
const CA_BONUS = /\s*\bAdditional CA effect: (.+?)(?= Upgraded at level | \(Activates when |$)/i;
/** 「有一系武器技能的加护达到 280% 以上才有效」。 */
const HIGH_BOOST = /\bActivates when any of .*? weapon skills have a boost of (\d+)% or (?:above|higher|more)\b/i;
/** 开场就发动的。 */
const AT_START = /^At (?:start of battle|battle start): |\bat (?:start of battle|battle start)$/i;
/** 只知道名字、不知道作用的状态。 */
const UNKNOWN_STATUS = '"w:';
/** 引擎里没有的时机，或者没写能叠到多少。 */
const VAGUE = /\bsingle attacks?\b|\bat end of turn upon taking\b|\(Stackable\)/i;

/** 资料里写得特别的，换成别处也用的写法：每一项都写上回合数。 */
const spelledOut = (text) =>
  text.replace(/\bVarious buffs to all allies \((.+), Duration: (\d+) turns\)/, (_, list, turns) => `All allies gain ${list.split(', ').map((item) => `${item} (Duration: ${turns} turns)`).join(', ')}`);

/** 只有在特定的地方、特定的时间才有用的。 */
const SPECIAL_ONLY = /\b(?:in Arcarum|on \w+days|from \d+ [ap]\.m\.)/i;

/** 和角色的被动一样的说明，全都读懂了才用。 */
function readHeld(text) {
  if (VAGUE.test(text)) return [];
  // 「Upon normal attacks: 5% Bonus Earth DMG effect」说的就是追击。
  const { traits, unread } = readPassive({ text: text.replace(/^Upon normal attacks: (?=\d+% Bonus )/i, '') }, { name: 'MC' });
  return unread.length === 0 && !JSON.stringify(traits).includes(UNKNOWN_STATUS) ? traits : [];
}

/** 「 / 」隔开的是几种效果；「20% / 100% boost to critical hit rate」里的是几率和强度，不能拆。 */
const APART = / \/ (?!(?<=\d% \/ )\d+% (?:boost to )?critical hit)(?=\D|\d+% )/i;

/** 一句话里的各个部分；没读懂的放进 unread。 */
function readStatement(sentence, { name, frame, groups, owner, element, isMainOnly }, unread) {
  const body = sentence.replace(MAIN_ONLY, '');
  const full = unfold(sentence, groups);
  const among = HAS_OWNER.test(full) ? whoGets(full) : owner;
  const finish = ({ isGuess, misses, ...part }) => {
    if (misses) unread.push(misses);
    return compact({ ...part, among, element, isMainOnly: isMainOnly || undefined, isGuess: isGuess || undefined });
  };
  const read = (words) => {
    if (SPECIAL_ONLY.test(words) || MAIN_AND_MORE.test(words)) return null;
    const kind = kindOf(words, name);
    const size = sizeOf(SIZE.exec(words)?.[1], name);
    return (
      (kind && skillOf(kind, { size, frame, words: { numbers: numbersIn(words), weapon: weaponIn(words), isSecond: numeralOf(name) === 'II', series: seriesIn(words) } })) ??
      readSized(words, { name, frame }) ??
      readExact(words, groups, unread)
    );
  };
  const whole = read(body);
  if (whole) return [finish(whole)];
  const pieces = body.split(APART);
  return pieces.flatMap((piece) => {
    const part = pieces.length > 1 ? read(piece) : null;
    if (part) return finish(part);
    unread.push(unfold(piece, groups));
    return [];
  });
}

const hasEffect = (sentence, groups) => !/^(?:⟦\d+⟧\s*)+$/.test(sentence) && !PER_LEVEL.test(sentence) && !REMARK.test(unfold(sentence, groups));
/** 一段说明里写着效果的各句。 */
function effectsIn(text) {
  const { line, groups } = fold(text);
  return sentences(line).filter((sentence) => hasEffect(sentence, groups)).map((sentence) => unfold(sentence, groups));
}

/** 名字里带冒号的。 */
const joinName = (text) => text.replace(/Supremacy: Decimation/g, 'Supremacy Decimation');

/**
 * @param {{name: string, text: string}} skill
 * @param {string} [weaponElement] 武器的属性
 * @returns {GridSkill}
 */
export function readWeaponSkill({ name, text }, weaponElement) {
  const [first] = tidy(text).replace(HOW_TO_PICK, '').replace(ORIGIN, '').split(/\bAlternate(?:s| skills?)?\b:?/i);
  const shown = { name, text: first.replace(/\s*\($/, '').trim() };
  if (isGate({ text: first })) return { ...shown, parts: [], unread: [], isGate: true };

  const [, bonus] = CA_BONUS.exec(first) ?? [];
  const ca = bonus && readEffects(bonus, { isTidy: true });
  const body = joinName(spelledOut(first.replace(CA_BONUS, '')).trim());
  const form = lastForm({ name, text: body });
  // 升级之后没有再写一遍这个条件的，多半只写了变了的部分：原来的效果也还在，列进没有模拟的。
  const isPartial = MAIN_ONLY.test(body) && !/\bmain weapon\b/i.test(form.text);
  const left = isPartial && form.before ? effectsIn(form.before.replace(MAIN_ONLY, '')).filter((sentence) => !form.text.includes(sentence)) : [];
  if (isPartial) form.text = MAIN_ONLY.exec(body)[0] + form.text;
  const among = whoGets(form.text);
  const element = ownElement(form.text, weaponElement);
  const boost = Number(HIGH_BOOST.exec(form.text)?.[1] ?? 0);
  const named = (written) => {
    const skill = fromName(form.name, written);
    return skill && [compact({ ...skill, among, element, isGuess: skill.isGuess || undefined })];
  };
  const upgraded = form.isNameOnly && named(form.size ?? SIZE.exec(form.text)?.[1]);
  if (upgraded) return compact({ ...shown, parts: upgraded, unread: [], ca });

  const { line, groups } = fold(form.text);
  let unread = [];
  let isMainOnly = false;
  const read = sentences(line)
    .filter((sentence) => hasEffect(sentence, groups))
    .flatMap((sentence) => {
      isMainOnly ||= MAIN_ONLY.test(sentence);
      return readStatement(sentence, { name: form.name, frame: frameOf(form.name), groups, owner: among, element, isMainOnly }, unread);
    });
  const parts = boost ? read.map((part) => ({ ...part, needs: { ...part.needs, boost } })) : read;
  // 说明的写法认不出来，但名字认得出的：第一句就是它的效果。
  const byName = parts.length === 0 && unread.length > 0 && named();
  if (byName) return compact({ ...shown, parts: byName, unread: [...unread.slice(1), ...left], ca });

  isMainOnly = MAIN_ONLY.test(form.text);
  // 主手的技能要整段都读懂；别的只看开场发动的那几句。
  const lines = isMainOnly && parts.length === 0 && unread.length > 0 ? [form.text.replace(/\bWhen main weapon(?: \(MC only\))?: /gi, '').replace(/ ?\(MC only\)/gi, '')] : unread.filter((each) => AT_START.test(each));
  const found = lines.map((each) => ({ line: each, traits: readHeld(each) })).filter(({ traits }) => traits.length > 0);
  const traits = found.flatMap((each) => each.traits);
  if (parts.length === 0 && isMainOnly && found.length > 0) unread = [];
  unread = unread.filter((each) => !found.some(({ line: read }) => read === each));
  return compact({ ...shown, parts, unread: [...unread, ...left], held: traits.length > 0 ? { traits, isMainOnly } : undefined, ca });
}
