/**
 * 读懂「10% ATK Down (Stackable / Max: 40%) (Strength: 10%, Base Accuracy: 90%, Duration: 180 seconds)」
 * 这样的一项，换成练习场的状态，见 ../practice/status-book.js。
 */
import { STATUS_BOOK } from '../practice/status-book.js';
import { compact, knownStatus, ownStatusId, readName } from './names.js';
import { ownStatus } from './own-status.js';
import { fold, groupsIn, unfold, withoutGroups } from './tokens.js';

/** 写着「10000% 基础命中」的，只要没有完全免疫就一定中。 */
const SURE_RATE = 10_000;

const numberIn = (pattern, text) => {
  const found = pattern.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
};

/* ---------- 括号里的细节 ---------- */

/** 「3.5 turns」是在攻击阶段附加的：这回合结束时先减掉半回合。 */
function lastingOf(text) {
  if (/Duration: ?(?:Indefinite|Permanent|Until)/i.test(text)) return { turns: null };
  const [, low, high = low, unit] = /(?:Duration: ?|^|for )(\d+(?:\.\d+)?)(?:\s*[-–~]\s*(\d+(?:\.\d+)?))? ?(turns?|sec(?:ond)?s?)\b/i.exec(text) ?? [];
  if (!unit) return {};
  return /^t/i.test(unit) ? { turns: Math.max(1, Math.ceil(high)) } : { seconds: Number(high) };
}

/**
 * 同名的状态分成几边，不同边的加在一起，见 ../practice/battle/statuses.js 的 LANES。写法 → 哪一边。
 * 「Single」是技能最平常的那一边，和没写的一样；「A」也是。
 */
const SIDES = [
  [/\bDual$/, 'dual'],
  [/^Special Buff/, 'special'],
  [/^Permanent$/, 'permanent'],
  [/^Support Skill/, 'passive'],
  [/^CA$/, 'ca'],
  [/^Summon$/, 'summon'],
  [/^Teamwide$/, 'team'],
  [/^Single Target$/, 'single'],
  [/\bSingle$/, 'skill'],
  [/^B$/, 'b'],
];
const laneIn = (text) => {
  const words = /\bStacking: ?([^,;()]+?) ?(?=[,;()]|$)/.exec(text)?.[1];
  return words && SIDES.find(([pattern]) => pattern.test(words))?.[1];
};

/** 括号里的各种数值，都不是说明。 */
const KEYS = /\b(?:Strength|Base Accuracy|Duration|Multiplier|Stacking|Max(?: lvl| hype lvl)?|Healing cap|Recovery cap|DMG cap|Local status effect|Field effect|Can't be (?:removed|extended)|Stackable|Damage Cut|Verification needed|varies)\b/i;

/** 括号里除了数值以外的说明，拆成一句一句。「ATK, DEF, and multiattack rate are boosted」是一句，不能拆。 */
const phrasesIn = (texts) =>
  texts.flatMap((text) =>
    withoutGroups(fold(text).line)
      .split(/\s*[;.]\s+|\s+\/\s+|,\s+(?=[A-Z][a-z'])/)
      .map((phrase) => phrase.replace(/[.,;]$/, '').trim())
      .filter((phrase) => /^[A-Z]/.test(phrase) && phrase.includes(' ') && !KEYS.test(phrase)),
  );

/** 「Strength: 30% ATK Up / 50% DA Up, and 10% TA Up」里依次写的几项。 */
const strengthsIn = (texts) =>
  texts.flatMap((text) => {
    const { line, groups } = fold(text);
    const [, words] = /Strength: ?(.+?)(?=[,;/] ?(?:Base Accuracy|Duration|Multiplier|Stacking|Can't|Max\b|Local|DMG cap|Healing cap|Recovery cap|Verification|Unaffected|Only takes|Base\b|Field)|$)/i.exec(line) ?? [];
    return words ? words.split(/\s*[,/;]\s+(?:and )?|\s+and\s+/).map((each) => unfold(each, groups).trim()).filter(Boolean) : [];
  });

/**
 * @param {string[]} texts 这一项后面的几个括号
 */
export function readDetails(texts) {
  const text = texts.join('; ');
  const chance = /(\d+)% chance of (?:dealing|taking) (\d+)% (?:more|less)/i.exec(text);
  const range = /Strength: ?~?(\d+(?:\.\d+)?)%?\s*[-–]\s*(\d+(?:\.\d+)?)%/i.exec(text);
  const lasting = texts.map(lastingOf).find((each) => Object.keys(each).length > 0);
  return compact({
    ...lasting,
    ...(chance && { value: Number(chance[1]), amount: Number(chance[2]) }),
    ...(range && { value: Number(range[1]), least: Number(range[2]) }),
    ...(!chance && !range && { value: numberIn(/Strength: ?[~+-]?(\d+(?:\.\d+)?)/i, text) ?? numberIn(/(?:^|; )(\d+)%?(?=$|;)/, text) }),
    max: numberIn(/\bMax(?: lvl| hype lvl)?:? ?(?:lvl )?\+?(\d+)/i, text),
    /** 「最多 30%」说的是数值，不是级数。 */
    isMaxPercent: /\bMax:? ?\+?\d+%/i.test(text) || undefined,
    lane: laneIn(text),
    uses: numberIn(/(?:^|[;/(] ?)(\d+) times?\b/i, text),
    hits: numberIn(/(\d+)-hits?\b/i, text),
    rate: /Guaranteed to land/i.test(text) ? SURE_RATE : numberIn(/Base Accuracy: ?(\d+)%/i, text),
    multiplier: /Multiplier: ?([A-Z][a-z]+)/.exec(text)?.[1],
    percent: numberIn(/(\d+)% of (?:[\w']+ )?(?:max )?HP/i, text),
    healCap: numberIn(/(?:Healing|Recovery) cap(?: of)?:? ?~?(\d+)/i, text),
    cap: numberIn(/DMG cap:? ?~?(\d+)/i, text),
    /** 「每个弱体 3000」。 */
    perDebuff: numberIn(/(\d+) per debuff/i, text),
    ofFoeHp: /\d% of (?:a |the )?foe's max HP/i.test(text) || undefined,
    fixed: /can't be removed/i.test(text) || undefined,
    fragile: /\bends? upon taking DMG/i.test(text) ? (numberIn(/\bends? upon taking DMG (\d+) times/i, text) ?? 1) : undefined,
    phrases: phrasesIn(texts),
    strengths: strengthsIn(texts),
  });
}

/** 攻击 UP 写明了是哪个乘区；和武器技能同一个乘区的叫 Normal。 */
const FRAMES = { Perpetuity: 'perpetuity', Unique: 'othersUp', Assassin: 'sharp', EX: 'exAtkUp' };

/* ---------- 一项状态 ---------- */

/** 一次最多叠多少：写的是「10%，最多 40%」，换成最多 4 级。 */
const stackOf = (value, max) => (max > value && value > 0 ? Math.round(max / value) : undefined);

/** 数值的含义和别的状态不一样的几种。 */
const SPECIAL = {
  /** 随 HP 变化：value 是最强的时候，least 是最弱的时候。 */
  stamina: ({ value, least }) => ({ value, least }),
  enmity: ({ value, least }) => (least === undefined ? { value } : { value: least, least: value }),
  /** 「最大 HP 的 25%，最多 5000」。 */
  shield: ({ percent, max, value }) => (percent && max ? { value: max, percent } : { value }),
  regen: ({ percent, healCap, value }) => (percent ? { value: healCap, percent } : { value: healCap ?? value }),
  revitalize: ({ healCap, value }) => ({ value: healCap ?? value }),
  drainUp: ({ healCap }) => ({ value: healCap }),
  /** 「敌人最大 HP 的 1%，最多 75000」：Boss 的 HP 都很高，总是打满。 */
  ...Object.fromEntries(['supplement', 'attackSupplement', 'skillSupplement', 'caSupplement', 'keen', 'takenSupplement', 'skillTakenSupplement'].map((status) => [status, ({ cap, value }) => ({ value: cap ?? value })])),
  counter: ({ value, hits }) => ({ value, hits }),
  flurry: ({ hits }) => ({ value: hits }),
  /** 没写数值的暗闇等等照默认。 */
  slow: ({ value }) => ({ value: value && value < 10 ? value : undefined }),
  gravity: ({ value }) => ({ value: value && value < 10 ? value : undefined }),
};
const AS_COUNT = new Set(['crest', 'singed', 'toxicosis', 'tune', 'glaciate', 'thunderstruck']);
/** 附加在敌人身上的「Supplemental DMG」，是它挨的每一下都多这么多。 */
const ON_FOE = { supplement: 'takenSupplement', skillSupplement: 'skillTakenSupplement' };
/** 「Undying effect (1 time)」说的是其中一种作用的次数，只有单独写在括号里的才是这个状态的。 */
const countedIn = (notes) => Number(notes.map((note) => /^(\d+) times?\b/i.exec(note)?.[1]).find(Boolean)) || undefined;
/** 名字一样、但只管一部分的，不能当成那个状态：「Instant Recast (DMG Skills)」只管伤害技能。 */
const PARTIAL = { recasts: /^DMG Skills$/i };

/**
 * @param {string} item 折叠后的一项
 * @param {string[]} groups
 * @param {'good'|'bad'} side
 * @returns {{effect: object, own?: object}|null} own 是要另外登记的状态；看不出是状态时是 null
 */
export function readStatus(item, groups, side) {
  const named = readName(item);
  const notes = groupsIn(item, groups);
  const details = readDetails([...notes, ...(named.about ? [named.about] : [])]);
  if (!/^[A-Z"'☆★(]/.test(named.name) || named.name.length > 60 || /\bcurrent HP\b/.test(named.name)) return null;
  const match = knownStatus(named.name);
  const known = notes.some((note) => PARTIAL[match?.status]?.test(note)) ? null : match;
  const value = named.value ?? details.value;
  const common = { turns: details.turns, seconds: details.seconds, uses: details.uses, rate: side === 'bad' ? details.rate : undefined, fixed: details.fixed, fragile: details.fragile };
  if (!known) {
    const own = ownStatus(named.name, { ...details, value }, side);
    const { max, isMaxPercent } = details;
    const stack = isMaxPercent ? stackOf(own.value, max) : max > 1 && !/hype lvl/i.test(notes.join(' ')) ? max : undefined;
    const uses = countedIn(notes) ?? (own.flags?.includes('dodge') && /\bends upon dodging/i.test(notes.join(' ')) ? 1 : undefined);
    return { effect: compact({ status: ownStatusId(named.name), value: own.value, percent: own.perTurn === 'heal' ? details.percent : undefined, levels: named.count || undefined, stack, ...common, uses }), own };
  }

  const status = known.status === 'atkUp' ? (FRAMES[details.multiplier] ?? 'atkUp') : ((side === 'bad' && ON_FOE[known.status]) || known.status);
  if (AS_COUNT.has(status)) return { effect: compact({ status, element: known.element, levels: named.count > 1 ? named.count : undefined, stack: details.max ?? (status === 'crest' ? 5 : 10), ...common }) };
  const numbers = SPECIAL[status]?.({ ...details, value }) ?? { value, amount: named.amount ?? details.amount };
  const own = STATUS_BOOK[status].value === undefined ? { ...numbers, value: undefined } : numbers;
  const lane = STATUS_BOOK[status].lanes && details.lane;
  return { effect: compact({ status, element: known.element, ...own, stack: stackOf(numbers.value, details.max), lane, ...common }) };
}
