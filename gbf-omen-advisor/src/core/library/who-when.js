/**
 * 效果说明里的「对谁」和「什么时候」：句子里的人换成作用对象，「When …」「against foes with …」换成条件。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { holding } from '../practice/effects.js';
import { knownStatus, ownStatusId } from './names.js';
import { groupsIn, withoutGroups } from './tokens.js';

/** @typedef {import('./read-effects.js').Reader} Reader */

export const EL = `(?:${REAL_ELEMENTS.join('|')})`;

/* ---------- 对象 ---------- */

/** 只对一部分队员有效时写明是谁：属性、武器种类或种族。 */
export const KIND_WORDS = { sabre: 'sword', dagger: 'dagger', spear: 'spear', axe: 'axe', staff: 'staff', gun: 'gun', melee: 'melee', bow: 'bow', harp: 'harp', katana: 'katana' };
function amongOf(words) {
  const element = new RegExp(`\\b(${EL})\\b`, 'i').exec(words)?.[1].toLowerCase();
  const kind = KIND_WORDS[/\b(\w+)-specialty\b/i.exec(words)?.[1].toLowerCase()];
  const race = /\b(human|erune|draph|harvin|primal|unknown)\b/i.exec(words)?.[1].toLowerCase();
  return kind ?? race ?? element;
}

/** 「all Fire foes」「Water foes」「a foe」，写了属性的只对那种敌人有效。 */
const FOES = new RegExp(`^(?:all )?(?:other )?(?:(${EL}) |\\w+ )?(?:foes|enemies)$`, 'i');
const ONE_FOE = new RegExp(`^(?:(?:an?|one|the|random|targeted) )?(?:(${EL}) )?(?:foe|enemy)$`, 'i');
/** 「a Wind ally who …」：挑谁由玩家决定。 */
const PICKED = /^((?:an?|another|the) (?:[\w-]+ )?ally) (?:who|that) .+$/i;
/** 「an ally with Splintered Cell」「the other ally with Cote a Cote」：看谁身上有这个状态。 */
const HOLDER = /^(.*\ball(?:y|ies)) with (?:an? |the )?((?!(?:HP|ATK|DEF|CA)\b)[A-Z].*?)(?: effects?)?$/;

/** 句子里的人 → 作用对象。看不懂是谁时返回 null。 */
export function readTarget(words, { name = '' }) {
  const who = words.trim().replace(/^(?:to|on|from) /i, '').replace(/\balso$/i, '').trim().replace(PICKED, '$1');
  if (who === '') return [];
  const isSelf = (text) => /^(?:the )?caster$|^self$|^(?:him|her|it)self$/i.test(text) || (name && [name, ...name.split(' and ')].some((each) => each.toLowerCase() === text.toLowerCase()));
  if (isSelf(who)) return [{ target: 'self' }];
  if (/^(?:the )?MC$|^\w+ MC$/i.test(who)) return [{ target: 'leader' }];
  for (const [target, pattern] of [['foes', FOES], ['foe', ONE_FOE]]) {
    const [isFoe, element] = pattern.exec(who) ?? [];
    if (isFoe) return [{ target, ...(element && { among: element.toLowerCase() }) }];
  }
  const [, first, rest] = /^(.+?) and (.+)$/i.exec(who) ?? [];
  if (first && /^(?:caster|MC|\w+)$/i.test(first)) {
    const [a, b] = [readTarget(first, { name }), readTarget(rest, { name })];
    if (a && b) return [...a, ...b];
  }
  const [, holder, held] = HOLDER.exec(who) ?? [];
  if (holder) return [{ target: /ally$/.test(holder) ? 'others' : 'party', among: holding(asStatus(held)) }];
  const among = amongOf(who);
  const only = among ? { among } : {};
  if (/\ballies\b.*(?:including sub|and sub)/i.test(who)) return [{ target: 'everyone', ...only }];
  if (/\bsub all(?:y|ies)\b/i.test(who)) return [{ target: 'back', ...only }];
  if (/\bother\b.*\ballies\b/i.test(who)) return [{ target: 'others', ...only }];
  if (/\ballies\b.*\b(?:next|previous)\b/i.test(who)) return [{ target: 'beside', ...only }];
  if (/\b(?:all|main)\b.*\ballies\b|^(?:[\w-]+ )?allies$|^(?:[\w-]+ )?[\w-]+ allies$|^all (?:friends|party members)$/i.test(who)) return [{ target: 'party', ...only }];
  if (/\bally\b.*\bnext\b/i.test(who)) return [{ target: 'next', ...only }];
  if (/\bally\b.*\blowest\b/i.test(who)) return [{ target: 'lowestHp', ...only }];
  if (/\brandom\b.*\bally\b/i.test(who)) return [{ target: 'random', ...only }];
  if (/^(?:an?|another|target(?:ed)?|the|selected|one|1)? ?(?:other |another |selected |targeted )?(?:[\w-]+ )?ally$/i.test(who)) return [{ target: 'ally', ...only }];
  return null;
}

/* ---------- 条件 ---------- */

export const asStatus = (name) => {
  const base = name.trim().replace(/^(?:an?|the) /i, '').replace(/'s?$/, '').replace(/ (?:effect|mode|stacks?|lvls?)$/i, '');
  const known = knownStatus(base);
  return known?.status === 'crest' ? { status: 'crest', element: known.element } : { status: known?.status ?? ownStatusId(base) };
};
const within = (from, more) => (more ? { min: Number(from) } : { min: Number(from), max: Number(from) });
const NOT_ANY = { min: 0, max: 0 };
/** 句型里用 NAME 代表状态的名字。 */
const named = ({ source, flags }) => new RegExp(source.replaceAll('NAME', "[A-Z][\\w'’ ：+&-]*?"), flags);

/** @type {[RegExp, (match: string[], reader: Reader) => object][]} */
const CONDITIONS = [
  [/^(?:HP is |hp )?(?:at )?(\d+)% (?:HP )?or (?:below|less|lower|under)$/i, ([, hp]) => ({ hpBelow: Number(hp) })],
  [/^(?:HP is |hp )?(?:at )?(\d+)% (?:HP )?or (?:above|more|higher|over)$/i, ([, hp]) => ({ hpAbove: Number(hp) })],
  [/^(?:HP is )?(?:below|under|less than) (\d+)%(?: HP)?$/i, ([, hp]) => ({ hpBelow: Number(hp) })],
  [/^(?:HP is )?(?:above|over|more than) (\d+)%(?: HP)?$/i, ([, hp]) => ({ hpAbove: Number(hp) })],
  [/^(?:used |cast )?from (\d+)(?:st|nd|rd|th) turn (?:onwards?|or onwards?)$|^turn (\d+) or later$/i, ([, a, b]) => ({ from: Number(a ?? b) })],
  [/^from (\d+)(?:st|nd|rd|th) cast(?: onwards?)?$/i, ([, cast]) => ({ cast: Number(cast) })],
  [/^on recast$/i, () => ({ cast: 2 })],
  [/^charge bar is (?:at )?(\d+)%(?: or (?:above|higher|more))?$|^at (\d+)% charge bar$/i, ([, a, b]) => ({ chargeAbove: Number(a ?? b) })],
  [/^(?:(?:a|the) foe (?:is )?(?:has|have|with|afflicted with|inflicted with)|foes? with) (\d+) or more debuffs$/i, ([, count]) => ({ foeDebuffs: Number(count) })],
  [/^(?:(?:the )?caster |\w+ |at )?(?:has |have )?(\d+) or more buffs$/i, ([, count]) => ({ buffs: Number(count) })],
  [/^foes? with (?:a|any) debuffs?$/i, () => ({ foeDebuffs: 1 })],
  [/^(?:a|the)? ?foes? (?:is |are )?in (Break|Overdrive)$/i, ([, mode]) => ({ foeMode: /break/i.test(mode) ? 'break' : 'od' })],
  [/^(?:a|the) foe's ([\w' ]+?) lvl is (\d+)( or (?:above|higher|more))?$/i, ([, name, level, more]) => ({ foeStatus: asStatus(name).status, foeLevel: within(level, more) })],
  [/^(?:foes? at|a foe at) ([\w' ]+?) lvl (\d+)( or (?:above|higher|more))?$/i, ([, name, level, more]) => ({ foeStatus: asStatus(name).status, foeLevel: within(level, more) })],
  [/^(?:(?:a|the) )?foes? (?:has|have|with|is afflicted with|(?:is|are) under) ([A-Z][\w'-]*(?: (?!(?:and|or|has|is)\b)[\w'-]+)*)$/, ([, name]) => ({ foeStatus: asStatus(name).status })],
  [named(/^(?:a|the) foe has (\d+)( or more)? (NAME)$/), ([, level, more, name]) => ({ foeStatus: asStatus(name).status, foeLevel: within(level, more) })],
  [/^(?:an? |the )?ally's HP is (?:below|under) (\d+)%$/i, ([, hp]) => ({ targetHpBelow: Number(hp) })],
  [/^(?:skill is |it is )?successful$|^(?:upon )?landing [A-Z]/, () => ({ success: 'last' })],
  [/^(?:upon )?(?:successfully )?removing (?:an?|1) buffs?$|^buff removal is successful$|^a buff is (?:successfully )?removed$/i, () => ({ success: 'dispel' })],
  [/^(?:upon )?(?:consum(?:es?|ing)|us(?:es?|ing)) (?:(\d+) )?([A-Z].*?)(?: lvls?)?$/i, ([, count = '1', name]) => ({ spend: { ...asStatus(name), count: Number(count) } })],
  [/^(\d+) ([A-Z].*?) (?:is|are) consumed$/, ([, count, name]) => ({ spend: { ...asStatus(name), count: Number(count) } })],
  [/^([A-Z][\w'’ -]*?) (?:is|are) consumed$/, ([, name]) => ({ spend: { ...asStatus(name), count: 1 } })],
  [named(/^(?:[\w ]+?'s |the )?(NAME)(?: lvl)? (?:is|are) (?:at )?(?:lvl )?(\d+)( or (?:above|higher|more))?$/), ([, name, level, more]) => ({ ...asStatus(name), level: within(level, more) })],
  [named(/^(\d+)( or more)? (NAME) (?:is|are) (?:granted|deployed|in effect)$/), ([, level, more, name]) => ({ ...asStatus(name), level: within(level, more) })],
  [/^(?:caster|[A-Z]\w+) has (\d+)( or more)? ([A-Z].*)$/, ([, level, more, name]) => ({ ...asStatus(name), level: within(level, more) })],
  [named(/^(?:in |during |under )?(NAME)(?: mode)? is (?:in effect|active|deployed|not depleted)$/), ([, name]) => asStatus(name)],
  [named(/^(?:in|during|under) (NAME)(?: mode)?$/), ([, name]) => asStatus(name)],
  [named(/^(?:caster|[A-Z]\w+) has (NAME)$/), ([, name]) => asStatus(name)],
  [named(/^at (\d+)( or more)? (NAME)$/), ([, level, more, name]) => ({ ...asStatus(name), level: within(level, more) })],
  [named(/^(NAME) is (\d+)% or (?:above|higher|more)$/), ([, name, level]) => ({ ...asStatus(name), level: { min: Number(level) } })],
  [named(/^not in (NAME)(?: mode)?$/), ([, name]) => ({ ...asStatus(name), level: NOT_ANY })],
  [named(/^out of (NAME)$/), ([, name]) => ({ ...asStatus(name), level: NOT_ANY })],
  [named(/^(NAME)(?: mode)? is(?: not|n't)(?: already)? (?:in effect|active)$/), ([, name]) => ({ ...asStatus(name), level: NOT_ANY })],
  [named(/^no (NAME)(?: lvls?)? (?:remains?|is in effect)$/), ([, name]) => ({ ...asStatus(name), level: NOT_ANY })],
  [/^(?:caster|[A-Z][\w' ]*?) (?:did not|didn't|has not|hasn't) taken? DMG(?: (?:that|this) turn)?$|^no DMG (?:is|was|has been) taken(?: (?:that|this) turn)?$/, () => ({ unhurt: true })],
  [/^(?:caster|[A-Z][\w' ]*?) (?:did not|didn't) attack(?: (?:that|this) turn)?$/, () => ({ idle: true })],
];

/** 「When below 50% HP」→ 条件；看不懂时把原文留在 text 里。 */
export function readCondition(words, reader) {
  const text = withoutGroups(words).trim();
  const core = text
    .replace(/^when attacking while\s+/i, '')
    .replace(/^(?:when|while|if|against|for|to)\s+/i, '')
    .replace(/^(?:At|In|During|Under|Not|No)\b/, (word) => word.toLowerCase())
    .replace(/^(?:caster's |[A-Z]\w+'s )(?=HP\b|charge bar\b)/, '')
    .replace(/^(?:caster|[A-Z]\w+)(?: is)? (?=(?:below|above|at) \d+% HP)/i, '')
    .replace(/ (?:upon cast|before attacking|when cast|on cast)$/i, '')
    .trim();
  for (const [pattern, read] of CONDITIONS) {
    const match = pattern.exec(core);
    if (match) return read(match, reader);
  }
  return { text };
}

/** 「Can only be used when …」里的几样前提换成读得懂的写法，再一样一样分开。 */
const TOGETHER = [
  [/^there are (\d+) (.+) and (\d+) (.+)$/i, 'at $1 $2 and at $3 $4'],
  [/^(?:both )?(.+?)(?: lvl)? and (.+?)(?: lvl)? are (?:at )?(\d+)$/i, '$1 is at $3 and $2 is at $3'],
  [/^[A-Z][\w ]* doesn't have (.+) or (.+)$/, 'not in $1 and not in $2'],
  // 「Requires Azure Fist lvl 5」
  [/^(\D+) lvl (\d+)( or higher)?$/, '$1 lvl is $2$3'],
];

/** 「X lvl and Y lvl are 5」「5 X and 5 Y」：都要满足的几个条件。有一个看不懂就是 null。 @returns {object[]|null} */
export function readNeeds(words, reader) {
  const text = TOGETHER.reduce((result, [pattern, better]) => result.replace(pattern, better), words);
  const whole = readCondition(text, reader);
  if (whole.text === undefined) return [whole];
  const parts = text.split(/ and (?:when )?/).map((part) => readCondition(part, reader));
  return parts.length > 1 && parts.every((part) => part.text === undefined) ? parts : null;
}

/** 句子开头的「When …:」「From 2nd cast onward:」「Against foes with …:」。 */
export const CONDITION_HEAD = /^((?:when|while|if|from|against|during|on recast|on \w+days|(?:consumes?|uses?) \d+|upon consuming|upon (?:successfully )?removing|at \d+|CA changes to)\b[^:]*): (.+)$/i;
/** 写在句尾的条件：「50% boost to CA DMG against foes with Singed」。 */
export const CONDITION_TAIL = /^(.+?) ((?:against (?:a )?foes? (?:with|in)|when|while|if) .+)$/i;

/** 名字里就有这些字的状态，不是时机。 */
const NAMED_OCCASION = /\bCharge Bar upon Taking DMG\b/;
/** 冒号后面是状态的说明，里面写的时机不是这一句的。 */
const OCCASION_TAIL = /^([^:]+?),? ((?:upon|when|whenever|if|while|after|against|whose|at (?:the )?(?:start|end) of)\b [^:]+|at (?:lvl \d+|(?:the )?(?:start|end) of (?:each )?turn)(?: [^:]+)?)$/i;
/** 技能说明里的「upon cast」、奥义说明里的「upon using CA」就是现在。 */
const NOW = { skill: /^([^:]+?) (?:upon|when) (?:being )?cast(?:ing)?((?: ⟦\d+⟧)*)$/i, ca: /^([^:]+?) upon (?:using )?CAs?(?![\w'])(.*)$/i };
const AT_END = /^at (?:the )?end of (?:the )?turn$/i;
/** 写在时机后面的括号，说的是效果的数值，不是时机。 */
const DETAIL = /^(?:~?\d|Strength|Duration|Base Accuracy|Multiplier|Max|Stackable|(?:DMG|Healing|Recovery) cap)/i;

/**
 * 写在句尾的时机或前提：「All allies gain Hype upon dodging」「Gain CA Reactivation when MP is 5 or above」。
 * @returns {{body: string, when?: object, isEnd?: true}|null} 没写时机时是 null；when 不写就是马上，isEnd 是这回合结束时
 */
export function splitOccasion(sentence, reader, groups) {
  const [, before, after] = NOW[reader.role ?? 'skill'].exec(sentence) ?? [];
  if (before) return { body: before + after };
  const [, main, tail] = NAMED_OCCASION.test(sentence) ? [] : (OCCASION_TAIL.exec(sentence) ?? []);
  if (!tail) return null;
  const marks = /(?: ⟦\d+⟧)*$/.exec(tail)[0].split(/(?= ⟦)/).filter((mark) => DETAIL.test(groupsIn(mark, groups)[0]));
  const body = main + marks.join('');
  const occasion = withoutGroups(tail);
  if (AT_END.test(occasion)) return { body, isEnd: true };
  // 「if skill is successful (55% chance to succeed)」
  const chance = /(\d+)% chance to succeed/.exec(groupsIn(tail, groups).join('; '))?.[1];
  return { body, when: chance ? { chance: Number(chance) } : readCondition(occasion, reader) };
}
