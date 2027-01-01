/**
 * 读懂「10% ATK Down (Stackable / Max: 40%) (Strength: 10%, Base Accuracy: 90%, Duration: 180 seconds)」
 * 这样的一项，换成练习场的状态，见 ../practice/status-book.js。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { STATUS_BOOK } from '../practice/status-book.js';
import { CRESTS, ELEMENT_WORDS, PHRASES, STATUS_WORDS } from './status-words.js';
import { fold, groupsIn, withoutGroups } from './tokens.js';

/** 角色自己的状态，编号是这个加上英文名。 */
const OWN = 'w:';
export const ownStatusId = (name) => OWN + name;
/** 写着「10000% 基础命中」的，只要没有完全免疫就一定中。 */
const SURE_RATE = 10_000;

const numberIn = (pattern, text) => {
  const found = pattern.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
};

/** 去掉没有值的项目。 */
export const compact = (value) => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined));

/* ---------- 括号里的细节 ---------- */

/** 「3.5 turns」是在攻击阶段附加的：这回合结束时先减掉半回合。 */
function lastingOf(text) {
  if (/Duration: ?(?:Indefinite|Permanent|Until)/i.test(text)) return { turns: null };
  const [, low, high = low, unit] = /(?:Duration: ?|^|for )(\d+(?:\.\d+)?)(?:\s*[-–~]\s*(\d+(?:\.\d+)?))? ?(turns?|sec(?:ond)?s?)\b/i.exec(text) ?? [];
  if (!unit) return {};
  return /^t/i.test(unit) ? { turns: Math.max(1, Math.ceil(high)) } : { seconds: Number(high) };
}

const KEYS = /\b(?:Strength|Base Accuracy|Duration|Multiplier|Stacking|Max(?: lvl| hype lvl)?|Healing cap|Recovery cap|DMG cap|Local status effect|Field effect|Can't be (?:removed|extended)|Stackable|Damage Cut|Verification needed|varies)\b/i;

/** 括号里除了数值以外的说明，拆成一句一句。 */
const phrasesIn = (texts) =>
  texts.flatMap((text) =>
    withoutGroups(fold(text).line)
      .split(/\s*[,;.]\s+|\s+\/\s+/)
      .map((phrase) => phrase.trim())
      .filter((phrase) => /^[A-Z]/.test(phrase) && phrase.includes(' ') && !KEYS.test(phrase)),
  );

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
    ...(!chance && !range && { value: numberIn(/Strength: ?~?(\d+(?:\.\d+)?)/i, text) ?? numberIn(/(?:^|; )(\d+)%?(?=$|;)/, text) }),
    max: numberIn(/\bMax(?: lvl| hype lvl)?:? ?(?:lvl )?(\d+)/i, text),
    uses: numberIn(/(?:^|[;/(] ?)(\d+) times?\b/i, text),
    hits: numberIn(/(\d+)-hits?\b/i, text),
    rate: /Guaranteed to land/i.test(text) ? SURE_RATE : numberIn(/Base Accuracy: ?(\d+)%/i, text),
    multiplier: /Multiplier: ?([A-Z][a-z]+)/.exec(text)?.[1],
    percent: numberIn(/(\d+)% of (?:\w+ )?(?:max )?HP/i, text),
    healCap: numberIn(/(?:Healing|Recovery) cap(?: of)?:? ?~?(\d+)/i, text),
    cap: numberIn(/DMG cap:? ?~?(\d+)/i, text),
    fixed: /can't be removed/i.test(text) || undefined,
    phrases: phrasesIn(texts),
  });
}

/* ---------- 名字 ---------- */

/** 「100% / 20% Critical Hit Rate Up」「+10% DA Up」「Charge Bar +20%」「2 Fil」拆成数值和名字。 */
export function readName(line) {
  let name = withoutGroups(line).replace(/^(?:an?|the) (?=[A-Z])/, '').replace(/[.:,]+$/, '').trim();
  let about;
  // 有的写成「Shield: Next ATK received will be ineffective」。
  const described = /^([^:]{2,48}): ([A-Z].*)$/.exec(name);
  if (described) [, name, about] = described;
  const [, value, isPercent, amount, rest] = /^\+?(\d+(?:\.\d+)?|\?+)(%?)(?:\s*\/\s*(\d+)%)?(?:-\d+%)? (.+)$/.exec(name) ?? [];
  if (rest) {
    const number = Number(value);
    const known = Number.isNaN(number) ? {} : isPercent ? { value: number } : { count: number };
    return compact({ name: rest.replace(/ stacks?$/i, ''), ...known, amount: amount === undefined ? undefined : Number(amount), about });
  }
  const [, base, change] = /^(.+?) ?([+-] ?\d+)%?(?: \w+)?$/.exec(name) ?? [];
  if (base) return compact({ name: base, value: Number(change.replace(' ', '')), about });
  return compact({ name, about });
}

const lookUp = (words, name) => (Object.hasOwn(words, name) ? words[name] : undefined);

/** @returns {{status: string, element?: string}|null} */
export function knownStatus(name) {
  const key = name.toLowerCase();
  const status = lookUp(STATUS_WORDS, key);
  if (status) return { status };
  const crest = lookUp(CRESTS, key.replace(/ crests?$/, ''));
  if (crest) return { status: 'crest', element: crest };
  const [first, ...rest] = key.split(' ');
  if (REAL_ELEMENTS.includes(first)) {
    const elemental = lookUp(ELEMENT_WORDS, rest.join(' '));
    if (elemental) return { status: elemental, element: first };
  }
  const bonus = /^bonus (?:superior )?(\w+) dmg$/.exec(key)?.[1];
  if (bonus) return REAL_ELEMENTS.includes(bonus) ? { status: 'echo', element: bonus } : bonus === 'elemental' || bonus === 'plain' ? { status: 'echo' } : null;
  return null;
}

/** 攻击 UP 写明了是哪个乘区；和武器技能同一个乘区的叫 Normal。 */
const FRAMES = { Perpetuity: 'perpetuity', Unique: 'othersUp', Assassin: 'sharp', EX: 'exAtkUp' };

/* ---------- 角色自己的状态 ---------- */

/** 说明里的一句 → 中文，还有它对应的数值或作用。 */
export function translatePhrase(phrase) {
  for (const [pattern, zh, meaning] of PHRASES) {
    const match = pattern.exec(phrase);
    if (match) return { zh: zh.replace(/\{(\d)\}/g, (_, index) => elementWord(match[index])), meaning };
  }
  return null;
}
const ELEMENT_ZH = { fire: '火', water: '水', earth: '土', wind: '风', light: '光', dark: '暗' };
const elementWord = (word) => ELEMENT_ZH[word?.toLowerCase()] ?? word ?? '';

/**
 * 只有英文名的状态：写上中文说明；只写了一种作用而且有数值的，真的起作用。
 * @returns {import('../practice/status-book.js').StatusKind}
 */
export function ownStatus(name, { phrases = [], value, multiplier }, side) {
  const words = phrases.map((phrase) => ({ phrase, ...translatePhrase(phrase) }));
  const mods = {};
  const flags = [];
  const numbered = words.filter(({ meaning }) => meaning?.mod);
  for (const { meaning } of words) if (meaning?.flag) flags.push(meaning.flag);
  if (numbered.length === 1 && words.length - flags.length === 1 && value !== undefined) {
    const { mod, sign = 1 } = numbered[0].meaning;
    mods[mod === 'attack' && FRAMES[multiplier] ? 'others' : mod] = sign;
  }
  return compact({
    label: name,
    side,
    turns: null,
    text: words.map(({ zh, phrase }) => zh ?? phrase).join('、') || undefined,
    mods: Object.keys(mods).length > 0 ? mods : undefined,
    flags: flags.length > 0 ? flags : undefined,
    unit: Object.keys(mods).length > 0 ? '%' : undefined,
  });
}

/* ---------- 一项状态 ---------- */

/** 一次最多叠多少：写的是「10%，最多 40%」，换成最多 4 级。 */
const stackOf = (value, max) => (max > value && value > 0 ? Math.round(max / value) : undefined);

/** 数值的含义和别的状态不一样的几种。 */
const SPECIAL = {
  /** 随 HP 变化：value 是最强的时候，least 是最弱的时候。 */
  stamina: ({ value, least }) => ({ value, least }),
  enmity: ({ value, least }) => (least === undefined ? { value } : { value: least, least: value }),
  regen: ({ percent, healCap, value }) => (percent ? { value: healCap, percent } : { value: healCap ?? value }),
  revitalize: ({ healCap, value }) => ({ value: healCap ?? value }),
  drainUp: ({ healCap }) => ({ value: healCap }),
  /** 「敌人最大 HP 的 1%，最多 75000」：Boss 的 HP 都很高，总是打满。 */
  ...Object.fromEntries(['supplement', 'attackSupplement', 'skillSupplement', 'caSupplement', 'keen'].map((status) => [status, ({ cap, value }) => ({ value: cap ?? value })])),
  counter: ({ value, hits }) => ({ value, hits }),
  flurry: ({ hits }) => ({ value: hits }),
  /** 没写数值的暗闇等等照默认。 */
  slow: ({ value }) => ({ value: value && value < 10 ? value : undefined }),
  gravity: ({ value }) => ({ value: value && value < 10 ? value : undefined }),
};
const AS_COUNT = new Set(['crest', 'singed', 'toxicosis', 'tune', 'glaciate', 'thunderstruck']);

/**
 * @param {string} item 折叠后的一项
 * @param {string[]} groups
 * @param {'good'|'bad'} side
 * @returns {{effect: object, own?: object}|null} own 是要另外登记的状态；看不出是状态时是 null
 */
export function readStatus(item, groups, side) {
  const named = readName(item);
  const details = readDetails([...groupsIn(item, groups), ...(named.about ? [named.about] : [])]);
  if (!/^[A-Z"'☆★(]/.test(named.name) || named.name.length > 60) return null;
  const known = knownStatus(named.name);
  const value = named.value ?? details.value;
  const common = { turns: details.turns, seconds: details.seconds, uses: details.uses, rate: side === 'bad' ? details.rate : undefined, fixed: details.fixed };
  if (!known) {
    const id = ownStatusId(named.name);
    const own = ownStatus(named.name, { ...details, value }, side);
    return { effect: compact({ status: id, value: own.mods ? value : undefined, levels: named.count || undefined, stack: details.max > 1 ? details.max : undefined, ...common }), own };
  }

  const status = known.status === 'atkUp' ? (FRAMES[details.multiplier] ?? 'atkUp') : known.status;
  if (AS_COUNT.has(status)) return { effect: compact({ status, element: known.element, levels: named.count > 1 ? named.count : undefined, stack: details.max ?? (status === 'crest' ? 5 : 10), ...common }) };
  const numbers = SPECIAL[status]?.({ ...details, value }) ?? { value, amount: named.amount ?? details.amount };
  const own = STATUS_BOOK[status].value === undefined ? { ...numbers, value: undefined } : numbers;
  return { effect: compact({ status, element: known.element, ...own, stack: stackOf(numbers.value, details.max), ...common }) };
}
