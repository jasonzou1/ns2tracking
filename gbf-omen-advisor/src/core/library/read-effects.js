/**
 * 把 wiki 的英文效果说明读成练习场的效果，见 ../practice/effects.js。
 *
 * 做法：整理写法、折叠括号（tokens.js）→ 拆成句子 → 一句一句对照下面的句型。
 * 读不懂的句子原样留成 note，界面上照原文显示，不会悄悄丢掉。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { ALL } from '../practice/effects.js';
import { STATUS_BOOK } from '../practice/status-book.js';
import { compact, knownStatus, ownStatusId, readName } from './names.js';
import { richer } from './own-status.js';
import { readDetails, readStatus } from './read-status.js';
import { fold, groupsIn, listItems, sentences, tidy, unfold, withoutGroups } from './tokens.js';

/**
 * @typedef {object} Reading
 * @property {object[]} effects
 * @property {Record<string, import('../practice/status-book.js').StatusKind>} own 这段说明里提到的、只有英文名的状态
 * @property {Set<string>} marks 说明里的附注：once 只能用一次，linked 几个技能共用间隔，switches 会变成别的技能
 *
 * @typedef {object} Reader 读一段说明时的背景
 * @property {string} [name]     角色的英文名，说明里会用它代替「自己」
 * @property {string[]} [skills] 自己的技能名，按顺序
 * @property {number} [index]    正在读的是第几个技能
 * @property {string} [title]    这个技能的名字，说明里会省略
 * @property {string} [aim]      前面的伤害打谁
 * @property {object[]} [outer]  正在读的是某个条件里的效果时，条件外面已经有的那些
 * @property {Map<string, {target: string, among?: string}[]>} placed 提到过的状态附加给了谁
 * @property {Reading['own']} own
 * @property {Set<string>} marks
 */

const EL = `(?:${REAL_ELEMENTS.join('|')})`;

/* ---------- 对象 ---------- */

/** 只对一部分队员有效时写明是谁：属性、武器种类或种族。 */
export const KIND_WORDS = { sabre: 'sword', dagger: 'dagger', spear: 'spear', axe: 'axe', staff: 'staff', gun: 'gun', melee: 'melee', bow: 'bow', harp: 'harp', katana: 'katana' };
function amongOf(words) {
  const element = new RegExp(`\\b(${EL})\\b`, 'i').exec(words)?.[1].toLowerCase();
  const kind = KIND_WORDS[/\b(\w+)-specialty\b/i.exec(words)?.[1].toLowerCase()];
  const race = /\b(human|erune|draph|harvin|primal|unknown)\b/i.exec(words)?.[1].toLowerCase();
  return kind ?? race ?? element;
}

/** 句子里的人 → 作用对象。看不懂是谁时返回 null。 */
function readTarget(words, { name = '' }) {
  const who = words.trim().replace(/^(?:to|on|from) /i, '').replace(/\balso$/i, '').trim();
  if (who === '') return [];
  const isSelf = (text) => /^(?:the )?caster$|^self$|^(?:him|her|it)self$/i.test(text) || (name && [name, ...name.split(' and ')].some((each) => each.toLowerCase() === text.toLowerCase()));
  if (isSelf(who)) return [{ target: 'self' }];
  if (/^(?:the )?MC$|^\w+ MC$/i.test(who)) return [{ target: 'leader' }];
  if (/^all (?:other )?(?:\w+ )?(?:foes|enemies)$/i.test(who)) return [{ target: 'foes' }];
  if (/^(?:a|the|random|targeted)? ?(?:foes?|enemy|enemies)$/i.test(who)) return [{ target: 'foe' }];
  const [, first, rest] = /^(.+?) and (.+)$/i.exec(who) ?? [];
  if (first && /^(?:caster|MC|\w+)$/i.test(first)) {
    const [a, b] = [readTarget(first, { name }), readTarget(rest, { name })];
    if (a && b) return [...a, ...b];
  }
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

const asStatus = (name) => {
  const base = name.trim().replace(/^(?:an?|the) /i, '').replace(/'s?$/, '').replace(/ (?:effect|mode|stacks?|lvls?)$/i, '');
  const known = knownStatus(base);
  return known?.status === 'crest' ? { status: 'crest', element: known.element } : { status: known?.status ?? ownStatusId(base) };
};
const within = (from, more) => (more ? { min: Number(from) } : { min: Number(from), max: Number(from) });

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
  [/^(?:(?:a|the) )?foes? (?:has|have|with|is afflicted with|(?:is|are) under) ([A-Z][\w'-]*(?: [\w'-]+)*)$/, ([, name]) => ({ foeStatus: asStatus(name).status })],
  [/^(?:upon )?consum(?:es?|ing) (\d+) ([A-Z].*)$/i, ([, count, name]) => ({ spend: { ...asStatus(name), count: Number(count) } })],
  [/^(\d+) ([A-Z].*?) (?:is|are) consumed$/, ([, count, name]) => ({ spend: { ...asStatus(name), count: Number(count) } })],
  [/^([A-Z][\w'’ -]*?) (?:is|are) consumed$/, ([, name]) => ({ spend: { ...asStatus(name), count: 1 } })],
  [/^(?:[\w ]+?'s |the )?([A-Z][\w' -]*?)(?: lvl)? is (?:at )?(?:lvl )?(\d+)( or (?:above|higher|more))?$/, ([, name, level, more]) => ({ ...asStatus(name), level: within(level, more) })],
  [/^(?:caster|[A-Z]\w+) has (\d+)( or more)? ([A-Z].*)$/, ([, level, more, name]) => ({ ...asStatus(name), level: within(level, more) })],
  [/^(?:in |during |under )?([A-Z][\w' -]*?)(?: mode)? is (?:in effect|active|deployed|not depleted)$/, ([, name]) => asStatus(name)],
  [/^(?:in|during|under) ([A-Z][\w' -]*?)(?: mode)?$/, ([, name]) => asStatus(name)],
  [/^(?:caster|[A-Z]\w+) has ([A-Z][\w' -]*)$/, ([, name]) => asStatus(name)],
  [/^at (\d+) ([A-Z][\w' -]*)$/, ([, level, name]) => ({ ...asStatus(name), level: within(level) })],
  [/^([A-Z][\w' -]*?) is (\d+)% or (?:above|higher|more)$/, ([, name, level]) => ({ ...asStatus(name), level: { min: Number(level) } })],
  [/^not in ([A-Z][\w' -]*?)(?: mode)?$/, ([, name]) => ({ ...asStatus(name), level: { min: 0, max: 0 } })],
  [/^([A-Z][\w' -]*?)(?: mode)? is(?: not|n't) (?:in effect|active)$/, ([, name]) => ({ ...asStatus(name), level: { min: 0, max: 0 } })],
  [/^(?:caster|[A-Z][\w' ]*?) (?:did not|didn't|has not|hasn't) taken? DMG(?: (?:that|this) turn)?$|^no DMG (?:is|was|has been) taken(?: (?:that|this) turn)?$/, () => ({ unhurt: true })],
  [/^(?:caster|[A-Z][\w' ]*?) (?:did not|didn't) attack(?: (?:that|this) turn)?$/, () => ({ idle: true })],
];

/** 「When below 50% HP」→ 条件；看不懂时把原文留在 text 里。 */
export function readCondition(words, reader) {
  const text = withoutGroups(words).trim();
  const core = text
    .replace(/^when attacking while\s+/i, '')
    .replace(/^(?:when|while|if|against|for|to)\s+/i, '')
    .replace(/^(?:cast(?:er)?'s |[A-Z]\w+'s )(?=HP\b|charge bar\b)/i, '')
    .replace(/^(?:caster|[A-Z]\w+)(?: is)? (?=(?:below|above|at) \d+% HP)/i, '')
    .replace(/ (?:upon cast|before attacking|when cast|on cast)$/i, '')
    .trim();
  for (const [pattern, read] of CONDITIONS) {
    const match = pattern.exec(core);
    if (match) return read(match, reader);
  }
  return { text };
}
/** 句子开头的「When …:」「From 2nd cast onward:」「Against foes with …:」。 */
const CONDITION_HEAD = /^((?:when|while|if|from|against|during|on recast|consumes? \d+|upon consuming \d+|at \d+)\b[^:]*): (.+)$/i;
/** 写在句尾的条件：「50% boost to CA DMG against foes with Singed」。 */
const CONDITION_TAIL = /^(.+?) ((?:against (?:a )?foes? (?:with|in)|when|while|if) .+)$/i;

/* ---------- 句型 ---------- */

const each = (targets, make) => targets.map((who) => ({ ...make(who), ...who }));

/** 「up to 4 hits」等等；上限写「合计」时换算成每一下。 */
function capOf(texts, hits) {
  const text = texts.join('; ');
  const total = /~?(\d+)(?: total)/i.exec(text)?.[1];
  const single = /DMG cap(?: of|ped at)?:? ?~?(\d+)(?! ?total)/i.exec(text)?.[1] ?? /~(\d{4,})/.exec(text)?.[1];
  if (single && Number(single) !== Number(total)) return Number(single);
  return total ? Math.round(Number(total) / hits) : undefined;
}

const DAMAGE = new RegExp(
  `^(?:(?:also |then |now |caster |instantly )*deals? (?:also )?|also |up to )?(?:(\\d+)(?:-(\\d+))?-hits?,? (?:of )?)?(?:(\\d+)%(?: ?[-–] ?(\\d+)%)?,? ?)?(?:(\\d{4,}) )?(massive|unworldly|huge|big|heavy)? ?(bonus )?(${EL}|plain|(?:superior |all-)?elemental)? ?(bonus )?DMG\\b(?! (?:cap|dealt|taken|cut|is|up|down|amplified|increased|further|based on foe's)\\b)(.*)$`,
  'i',
);

function readDamage(sentence, groups, reader) {
  const match = DAMAGE.exec(sentence);
  if (!match) return readTwoElements(sentence, groups);
  const [, hits, moreHits, low, high, flatAmount, size, , elementWord, , rest] = match;
  if (!hits && !low && !size && !elementWord) return null;
  const tail = withoutGroups(rest);
  // 「攻击 UP」这类名字里带 DMG 的不是伤害。
  if (/^(?:Up|Down|Cap|Cut)\b/.test(tail)) return null;
  const element = elementWord?.toLowerCase();
  const isPlain = element === 'plain';
  const count = Number(moreHits ?? hits ?? 1);
  const cap = capOf(groupsIn(rest, groups), count);
  const target = /\ball foes\b/i.test(tail) ? 'foes' : 'foe';
  const share = /(?:based on|equal to|for) (\d+)%(?:-\d+%)? of (?:(?:the |a |all )?foes?'?s?|its|their) (current|max|total)? ?HP/i.exec(tail);
  const base = compact({ type: 'damage', target, hits: count > 1 ? count : undefined, element: isPlain || element?.includes('elemental') ? undefined : element, plain: isPlain || undefined, size: size?.toLowerCase() });
  const amounts = share
    ? { [/max|total/i.test(share[2] ?? '') ? 'maxHp' : 'currentHp']: Number(share[1]), cap }
    : isPlain && !low
      ? { amount: flatAmount ? Number(flatAmount) : cap }
      : { multiplier: low && Number(low), most: high && Number(high), cap };
  const effect = compact({ ...base, ...amounts });
  if (share || !/\bbased on\b/i.test(tail)) return [effect];
  const words = `DMG varies ${/\bbased on\b.*$/i.exec(rest)[0]}`;
  const [most] = /(?<=Max: )\d+(?= hits)/i.exec(groupsIn(rest, groups).join('; ')) ?? [];
  if (!hits && most) effect.hits = 1;
  return grow(words, groups, [effect], reader) ? [effect] : [effect, { type: 'remark', text: unfold(words, groups) }];
}

/** 「600% Wind and 800% Fire DMG to a foe (DMG cap: Wind ~635000; Fire ~840000)」：一次两种属性。 */
const TWO_ELEMENTS = new RegExp(`^(?:deals? )?(\\d+)% (${EL}) (?:DMG to a foe (?:⟦\\d+⟧ )?)?and (\\d+)% (${EL}) DMG to (a foe|all foes)`, 'i');
function readTwoElements(sentence, groups) {
  const [, low, a, high, b, who] = TWO_ELEMENTS.exec(sentence) ?? [];
  if (!low) return null;
  const caps = groupsIn(sentence, groups).join('; ');
  const each = [...caps.matchAll(/~(\d+)/g)].map(([, cap]) => Number(cap));
  const target = /all/i.test(who) ? 'foes' : 'foe';
  return [[low, a], [high, b]].map(([multiplier, element], i) => compact({ type: 'damage', target, element: element.toLowerCase(), multiplier: Number(multiplier), cap: each[i] }));
}

/** 逗号隔开的其实是前一个状态的细节：「Strength, ATK boosted based on HP, 45%-15%, 6 turns」。 */
const LOOSE_DETAIL = /^(?:ATK|DEF)(?: is)?(?: greatly)? boosted based on .+$|^\d+%(?:-\d+%)?$|^\d+(?:\.\d+)? (?:turns?|sec(?:onds)?)$/i;
function statusItems(words, groups) {
  const items = [];
  for (const item of listItems(words)) {
    if (items.length > 0 && LOOSE_DETAIL.test(item)) items.push(`${items.pop()} ⟦${groups.push(item) - 1}⟧`);
    else items.push(item);
  }
  return items;
}

/** 一串状态。句尾的「for 6 turns」管前面所有的。 */
function readList(list, groups, targets, side, reader) {
  const [, words = list, lasting] = /^(.+) for (\d+(?:\.\d+)? (?:turns?|sec(?:onds)?))$/i.exec(list) ?? [];
  const effects = readItems(statusItems(words, groups), groups, targets, side, reader);
  if (!lasting) return effects;
  const { turns, seconds } = readDetails([lasting]);
  return effects.map((effect) => (effect.type === 'status' && effect.turns === undefined && effect.seconds === undefined ? { ...effect, ...compact({ turns, seconds }) } : effect));
}

function readItems(items, groups, targets, side, reader) {
  const effects = [];
  for (const item of items) {
    const bare = withoutGroups(item);
    const random = /^(?:(\d+)|an?|one)? ?random (buff|debuff)(?: effect)?s?\b/i.exec(bare);
    if (random) {
      effects.push(...each(targets, () => compact({ type: 'randomStatus', side: /^buff/i.test(random[2]) ? 'good' : 'bad', count: Number(random[1] ?? 1) })));
      continue;
    }
    const { name, value } = readName(item);
    const kind = name.toLowerCase();
    if (/^charge bar$|^charged$/.test(kind)) {
      const percent = value ?? readDetails(groupsIn(item, groups)).value;
      if (percent !== undefined) effects.push(...each(targets, () => ({ type: 'charge', amount: percent })));
      else effects.push({ type: 'note', text: unfold(item, groups) });
      continue;
    }
    if (kind === 'instant charge') {
      effects.push(...each(targets, () => ({ type: 'charge', amount: 100, fixed: true })));
      continue;
    }
    if (kind === 'fated chain bar') {
      effects.push({ type: 'gauge', amount: value ?? readDetails(groupsIn(item, groups)).value ?? 0 });
      continue;
    }
    const status = readStatus(item, groups, side);
    if (!status) {
      effects.push({ type: 'note', text: unfold(item, groups) });
      continue;
    }
    reader.placed.set(status.effect.status, targets);
    if (status.own) reader.own[status.effect.status] = richer(reader.own[status.effect.status], status.own);
    effects.push(...each(targets, () => ({ type: 'status', ...status.effect })));
  }
  return effects;
}

/** 「gain 50% ATK Up on all foes」句尾的对象。 */
const TAIL_TARGET = /\s(?:on|to|from) ((?:a|the|all|random|another|an|other|caster|self|MC|one|two|\d|main|sub)\b[^,;:]*?)$/i;

function readGain(sentence, groups, reader) {
  const match = /^(.*?)\b(?:also |then |now |instantly |can )*(self-inflicts?|gains?|inflicts?|grants?|applies|apply) (?:also )?(.+)$/i.exec(sentence);
  if (!match) return null;
  let [, subject, verb, rest] = match;
  // 「不再附加」不能当成附加。
  if (/\b(?:no longer|don't|doesn't|do(?:es)? not|can't|cannot|won't|isn't)\b/i.test(subject)) return null;
  if (/^self/i.test(verb)) return readList(rest, groups, [{ target: 'self' }], 'bad', reader);
  const isInflict = /^(?:inflict|appl)/i.test(verb);
  const bareTail = TAIL_TARGET.exec(rest.replace(/ ⟦\d+⟧$/, ''));
  let targets = readTarget(withoutGroups(subject).replace(/,$/, ''), reader);
  if (!targets) return null;
  if (bareTail) {
    const tail = readTarget(withoutGroups(bareTail[1]), reader);
    if (tail?.length > 0) {
      targets = tail;
      rest = rest.slice(0, bareTail.index) + rest.slice(bareTail.index + bareTail[0].length);
    }
  } else if (/^grant/i.test(verb)) {
    // 「Grant another Dark ally Double Strike」：对象写在前面。
    const [, who, items] = /^((?:all |an? |another |the |caster |MC\b|targeted ).*?\b(?:all(?:y|ies)|MC|caster))(?: and caster)? (.+)$/i.exec(rest) ?? [];
    const found = who && readTarget(withoutGroups(who), reader);
    if (found?.length > 0) [targets, rest] = [found, items];
  }
  // 没写对象的弱体，和前面的伤害打的是同一批敌人。
  if (targets.length === 0) targets = [{ target: isInflict ? (reader.aim ?? 'foe') : 'self' }];
  return readList(rest, groups, targets, isInflict || targets[0].target.startsWith('foe') ? (isInflict ? 'bad' : 'good') : 'good', reader);
}

const ownSkill = (words, { skills = [] }) => {
  const name = withoutGroups(words).replace(/^(?:the )/i, '').trim().toLowerCase();
  const index = skills.findIndex((skill) => skill.toLowerCase() === name || skill.toLowerCase().split(/\s*\/\s*/).includes(name));
  return index < 0 ? undefined : index + 1;
};
const SLOTS = { first: 1, second: 2, third: 3, fourth: 4 };
const SKILL_KINDS = { damage: 'damage', dmg: 'damage', buff: 'buff', debuff: 'debuff', healing: 'heal', heal: 'heal' };

/** 「1-turn cut to Fervid Swing's cooldown」里是谁的哪个技能。 */
function recastTarget(words, reader) {
  const text = withoutGroups(words).replace(/'s?$/, '').trim();
  const slot = SLOTS[/^(first|second|third|fourth)-slot skill/i.exec(text)?.[1].toLowerCase()];
  if (slot) return [{ target: 'self', skill: slot }];
  if (/^this skill$|^$/i.test(text)) return [compact({ target: 'self', skill: reader.index })];
  const [, owner = '', kind] = /^(?:(.*?)'s?)? ?(?:other |all )*(damage|DMG|buff|debuff|healing|heal|linked)? ?skills?$/i.exec(text) ?? [];
  if (/\bskills?$/i.test(text)) {
    const targets = readTarget(owner, reader);
    if (targets) return each(targets.length > 0 ? targets : [{ target: 'self' }], () => compact({ kind: kind && SKILL_KINDS[kind.toLowerCase()] }));
  }
  const skill = ownSkill(text, reader);
  if (skill) return [{ target: 'self', skill }];
  const several = text.split(/, (?:and )?| and /).map((name) => ownSkill(name, reader));
  return several.every(Boolean) ? several.map((each) => ({ target: 'self', skill: each })) : null;
}

/** @type {[RegExp, (match: string[], groups: string[], reader: Reader) => object[]|null][]} */
const STATEMENTS = [
  /* 技能间隔 */
  [/^(?:also )?(\d+)(?:-(\d+))?-turn cut to (?:the )?(.+?) ?(?:standby and )?cooldowns?(?: ⟦\d+⟧)*$/i, ([, low, high, who], groups, reader) => recastTarget(who, reader)?.map((target) => ({ type: 'recast', amount: -Number(high ?? low), ...target })) ?? null],
  [/^(?:also |immediately )?(?:end|ends|reset|resets) (?:the )?cooldowns? (?:for|of) (.+)$/i, ([, who], groups, reader) => recastTarget(who, reader)?.map((target) => ({ type: 'recast', amount: -ALL, ...target })) ?? null],
  [/^(?:also )?(?:end|ends|reset|resets) (?:the )?cooldowns?$/i, (match, groups, { index }) => [compact({ type: 'recast', amount: -ALL, target: 'self', skill: index })]],
  [/^(?:also |immediately )?(?:end|ends|reset|resets) (.+?)(?:'s?)? cooldowns?$/i, ([, who], groups, reader) => recastTarget(who, reader)?.map((target) => ({ type: 'recast', amount: -ALL, ...target })) ?? null],

  /* 回复、清除、驱散 */
  [/^(?:also )?(fully )?restores? (?:HP (?:to|of|for) )?(?:up to )?(?:\d+ \+ )?(?:(\d+)%(?:-\d+%)? (?:of )?)?(.*?)(?:'s? )?(?:max )?HP\b(.*)$/i, ([, fully, percent, who, rest], groups, reader) => {
    const tail = withoutGroups(rest);
    const targets = readTarget(who || (/^ (?:to|of) (.+)$/.exec(tail)?.[1] ?? ''), reader);
    if (!targets) return null;
    const { healCap } = readDetails(groupsIn(rest, groups));
    const drain = /(\d+)% of DMG dealt/i.exec(tail)?.[1];
    const amount = drain ? { ofDealt: Number(drain), cap: healCap } : { percent: fully ? 100 : Number(percent ?? 0) || undefined, cap: healCap };
    const extra = !drain && /\bbased on\b/i.test(tail) ? [{ type: 'note', text: `Healing varies ${/\bbased on\b.*$/i.exec(unfold(rest, groups))[0]}` }] : [];
    // 没写百分比的回复都会回到上限。
    return [...each(targets.length > 0 ? targets : [{ target: 'self' }], () => compact({ type: 'heal', ...amount, ...(!drain && !amount.percent && { amount: healCap ?? 1000, cap: undefined }) })), ...extra];
  }],
  [/^(?:also |now )?removes? (all|an?|\d+)(?: removable)? (debuff|buff)(?: effect)?s?(?: ⟦\d+⟧)*(?: (?:from|on|to) (.+))?$/i, ([, count, kind, who = ''], groups, reader) => {
    const isBuff = /^buff/i.test(kind);
    const targets = readTarget(withoutGroups(who), reader);
    if (!targets) return null;
    const amount = /all/i.test(count) ? ALL : Number(count) || 1;
    return each(targets.length > 0 ? targets : [{ target: isBuff ? 'foe' : 'self' }], () => ({ type: isBuff ? 'dispel' : 'cleanse', count: amount }));
  }],

  [/^(?:also )?removes? (?!all\b|\d+ (?:de)?buff|an? (?:de)?buff)(.+?)(?: (?:from|on) (.+))?$/i, ([, items, who = ''], groups, reader) => {
    const targets = readTarget(withoutGroups(who), reader);
    const names = listItems(items).map((item) => readName(item).name);
    if (!targets || names.some((name) => !/^[A-Z]/.test(name))) return null;
    return names.flatMap((name) => each(targets.length > 0 ? targets : [{ target: 'self' }], () => ({ type: 'remove', status: note(name, groups, reader) })));
  }],

  /* 普攻、发动技能 */
  [/^(.*?)\b(?:also )?(?:instantly )?performs? (?:a |(\d+) )?normal attacks?(?: ⟦\d+⟧)*(?: without using up a turn)?(?: ⟦\d+⟧)*$/i, ([, who, count = '1'], groups, reader) => {
    const targets = readTarget(withoutGroups(who).replace(/ instantly$/i, ''), reader);
    return targets && Array.from({ length: Number(count) }, () => each(targets.length > 0 ? targets : [{ target: 'self' }], () => ({ type: 'attack' }))).flat();
  }],
  [/^(?:also |instantly |automatically )*activates? (?!twice|\d)(.+)$/i, ([, what], groups, reader) => readActivate(what, groups, reader)],
  [/^(.*?)activates? (?:twice|(\d+) times)$/i, ([, who, count = '2']) => (who.trim() === '' || /skill|effect/i.test(who) ? [{ type: 'encore', times: Number(count) - 1 }] : null)],

  /* CT、模式槽 */
  [/^(?:also )?fills? (\d+)( filled)? charge diamonds?(?: on (?:a|the|all) foes?)?$/i, ([, count]) => [{ type: 'ct', target: 'foe', amount: Number(count) }]],
  [/^(?:clear|remove) (?:a|the) foe's charge diamonds$/i, () => [{ type: 'ct', target: 'foe', amount: -ALL }]],
  [/^(?:also )?inflicts? (?:(\d+)% )?Mode Bar Cut\b.*$/i, ([, percent]) => [compact({ type: 'modeCut', target: 'foe', amount: percent && Number(percent) })]],

  /* 等级 */
  [/^(?:also )?raises? (.+?) lvl by (\d+) and ([A-Z].+?) lvl by (\d+)((?: ⟦\d+⟧)*)$/, ([, first, a, second, b, marks], groups, reader) => {
    const owner = /^(.+?(?:'s|s') )(?=[A-Z])/.exec(first)?.[1] ?? '';
    const [one, two] = [readLevel(first, Number(a), groups, reader), readLevel(owner + second + marks, Number(b), groups, reader)];
    return one && two && [...one, ...two];
  }],
  [/^(?:also )?raises? (.+?)(?: lvl| level)? by (\d+)(?:-(\d+))?((?: ⟦\d+⟧)*)(?: on (.+?))?$/i, ([, what, low, high, marks, who = ''], groups, reader) => readLevel(what + marks, Number(high ?? low), groups, reader, readTarget(withoutGroups(who), reader))],
  [/^(?:also )?lowers? (.+?)(?: lvl)? by (\d+)(?: ⟦\d+⟧)*$/i, ([, what, count], groups, reader) => readLevel(what, -Number(count), groups, reader)],
  [/^(?:also )?(?:reset|end)s? ([A-Z].*?)(?: lvl)?(?: ⟦\d+⟧)*$/, ([, what], groups, reader) => [{ type: 'remove', target: 'self', status: note(what, groups, reader) }]],
  [/^(?:also )?(?:consumes?|uses?) (all|\d+) ([A-Z].*)$/i, ([, count, what], groups, reader) => (/^of charge bar/i.test(what) ? null : [{ type: 'spend', target: 'self', status: note(what, groups, reader), count: /all/i.test(count) ? ALL : Number(count) }])],

  [/^(?:also )?(?:materializes?|deploys?|replenish(?:es)?|refills?|creates?|loads?|adds?|draws?|prepares?|obtains?|receives?|stocks?) ((?:\d+|an?) [A-Z].*)$/i, ([, items], groups, reader) => readList(items.replace(/^an? /i, '1 '), groups, [{ target: 'self' }], 'good', reader)],
  [/^(?:also )?(?:replenish(?:es)?|refills?) ([A-Z].*?) by (\d+)$/, ([, what, count], groups, reader) => readLevel(what, Number(count), groups, reader)],
  [/^([A-Z].*?) lowers by (\d+)$/, ([, what, count], groups, reader) => readLevel(what, -Number(count), groups, reader)],

  /* 代价 */
  [/^(?:also )?(?:consumes?|uses?|sacrifices?) (?:up to )?(\d+)% of (?:caster's |the )?(?:(current|max) )?(HP|charge bar)$/i, ([, percent, kind, what]) => (/hp/i.test(what) ? [{ type: 'damage', target: 'self', [/max/i.test(kind ?? '') ? 'maxHp' : 'currentHp']: Number(percent) }] : [{ type: 'charge', target: 'self', amount: -Number(percent) }])],
  [/^consumes? all of (?:caster's )?charge bar$/i, () => [{ type: 'charge', target: 'self', amount: -ALL * 10 }]],

  /* 延长 */
  [/^(?:also )?extends? (?:the )?(.+?)(?:'s?)? ?(buff|debuff|effect)? ?durations? by (\d+) turns?$/i, ([, who, kind, turns], groups, reader) => {
    const targets = kind && /buff/i.test(kind) ? readTarget(withoutGroups(who).replace(/'$/, ''), reader) : null;
    if (targets?.length > 0) return each(targets, () => ({ type: 'extend', turns: Number(turns), side: /debuff/i.test(kind) ? 'bad' : 'good' }));
    return [{ type: 'extend', target: 'self', turns: Number(turns), status: note(who, groups, reader) }];
  }],
  [/^(?:also )?extends? (?:the )?(?:durations? of )?(?:(.+?)'s? )?([A-Z][\w' -]*?)(?: ⟦\d+⟧)*(?: (?:on|for) (.+?))? by (\d+) turns?$/, ([, who = '', what, on = '', turns], groups, reader) => {
    const targets = readTarget(on || who, reader);
    return targets && each(targets.length > 0 ? targets : [{ target: 'self' }], () => ({ type: 'extend', turns: Number(turns), status: note(what, groups, reader) }));
  }],
  [/^(?:also )?(\d+)-turn cut to (.*?)(?:'s?)? ?debuff durations?$/i, ([, turns, who], groups, reader) => {
    const targets = readTarget(withoutGroups(who), reader);
    return targets && each(targets.length > 0 ? targets : [{ target: 'self' }], () => ({ type: 'extend', turns: -Number(turns), side: 'bad' }));
  }],

  /* 其他 */
  [/^(?:also )?revives? (?:an?|1) (?:[\w-]+ )?ally(?: (?:with|at) (\d+)% HP)?.*$/i, ([, percent]) => [compact({ type: 'revive', percent: percent && Number(percent) })]],
  [/^switch(?:es)? (?:positions|out|places) with (?:a|the) sub ally.*$/i, () => [{ type: 'retreat', target: 'self' }]],
];

/** 提到的状态如果是角色自己的，顺便登记，返回它的编号。 */
function note(words, groups, reader) {
  const { status } = asStatus(withoutGroups(words).replace(/(?:'s)$/, ''));
  const name = status.replace(/^w:/, '');
  if (name !== status && !reader.own[status]) reader.own[status] = { label: name, side: 'good', turns: null };
  return status;
}

const isOnFoe = ({ target }) => target?.startsWith('foe');
const sideOf = (status, { own }) => (STATUS_BOOK[status] ?? own[status])?.side;

/**
 * 「Raise foe's Singed lvl by 1」。没写是谁的：前面提到过这个状态就是同一批人，没提到过的弱体是敌人的，其余是自己的。
 * @param {{target: string, among?: string}[]|null} [tail] 句尾写的对象
 */
function readLevel(what, levels, groups, reader, tail) {
  const [, owner = '', owned] = /^(.+?)(?:'s|(?<=s)') (?=["A-Z])(.+)$/.exec(what) ?? [];
  const whose = owner && readTarget(owner.replace(/\bother /, ''), reader);
  const name = (whose?.length > 0 ? owned : what).replace(/^lvl\b/i, reader.title ?? '');
  if (!/^[A-Z"']/.test(name)) return null;
  const several = listItems(name);
  if (several.length > 1 && several.every((each) => knownStatus(readName(each).name))) return several.flatMap((each) => readLevel(owner ? `${owner}'s ${each}` : each, levels, groups, reader, tail));

  const { status: id } = asStatus(readName(name).name);
  const before = reader.placed.get(id);
  const isBad = sideOf(id, reader) === 'bad' && !before;
  const targets = [tail, whose, before].find((each) => each?.length > 0) ?? [{ target: isBad ? (reader.aim ?? 'foe') : 'self' }];
  const status = readStatus(name, groups, targets.some(isOnFoe) ? 'bad' : 'good');
  if (!status) return null;
  if (levels < 0) return each(targets, () => ({ type: 'spend', status: status.effect.status, count: -levels }));
  if (status.own) reader.own[status.effect.status] = richer(reader.own[status.effect.status], status.own);
  reader.placed.set(status.effect.status, targets);
  const { value: _, stack = 10, ...effect } = status.effect;
  return each(targets, () => ({ type: 'status', ...effect, stack, ...(levels > 1 && { levels }) }));
}

/** 「Activate X (…)」：自己的技能就发动它，否则照括号里的说明。 */
function readActivate(what, groups, reader) {
  const [, name = what, inline] = /^([^:]{2,60}): (.+)$/.exec(what) ?? [];
  const title = withoutGroups(name).trim();
  const skill = ownSkill(title, reader);
  if (skill) return [{ type: 'cast', target: 'self', skill }];
  const text = inline ? unfold(inline, groups) : groupsIn(name, groups).find((group) => /[A-Z\d].* /.test(group) && !/^(?:\d+|Stackable|Max)/.test(group) );
  const full = text ?? groupsIn(name, groups).find((group) => /DMG|gain|inflict|restore/i.test(group));
  if (!full) return null;
  return [{ type: 'group', title, effects: readLine(full, reader) }];
}

/* ---------- 句子 → 效果 ---------- */

const CLAUSE = /(?<=^[^:]*\bDMG to (?:a|all|random) foes?\b[^:]*) \/ (?=\D)| to (?=(?:gain|deal|activate|inflict|end cooldown|also gain)\b)|,? (?:and|then) (?=(?:also |immediately |instantly )*(?:removes?|gains?|inflicts?|grants?|raises?|lowers?|restores?|ends? cooldown|extends?|instantly|activates?|deals?|performs?|\d+-turn cut|consumes?|resets?)\b)|, (?=(?:removes?|gains?|inflicts?|grants?|raises?|restores?|ends? cooldown|activates?) )/i;

/** 一句话，没有条件。 @returns {object[]} */
function readStatement(sentence, groups, reader) {
  const effects = [];
  const clauses = sentence.replace(/^(?:If successful|Also|Then|In addition|Additionally|Before instantly performing a normal attack), (?:also )?/i, '').split(CLAUSE);
  const subject = /^((?:all |caster|other |an? |MC|[A-Z][\w-]+ allies).*?) (?:also )?(?:gain|restore|instantly|deal)/i.exec(clauses[0])?.[1];
  clauses.forEach((clause, i) => {
    const words = i > 0 && subject && /^(?:gain|instantly|also gain)/i.test(clause) ? `${subject} ${clause}` : clause;
    effects.push(...(readClause(words, groups, reader) ?? [{ type: 'note', text: unfold(clause, groups) }]));
  });
  return effects;
}

function readClause(clause, groups, reader) {
  const words = clause.trim();
  const damage = readDamage(words, groups, reader);
  if (damage) {
    reader.aim = damage[0].target;
    return damage;
  }
  for (const [pattern, read] of STATEMENTS) {
    const match = pattern.exec(words);
    const found = match && read(match, groups, reader);
    if (found) return found;
  }
  return readGain(words, groups, reader);
}

/** 附注：不是效果，但会影响技能怎么用。 */
const MARKS = [
  [/^can(?:'t|not) (?:be )?recast|^can only be (?:cast|used) once/i, 'once'],
  [/^linked skill|^shares? cooldown/i, 'linked'],
  [/^skill changes? to /i, 'switches'],
  [/^can now be recast|^can be cast again/i, 'again'],
  // 升级之后只是换了名字，效果写在别的句子里。
  [/^upgraded at [\w★ ]+ to:? [^%\d]+(?:; upgraded at [\w★ ]+ to:? [^%\d]+)?$/i, null],
  [/^(?:local status effect|verification needed|does(?:n't| not) consume charge bar|stackable|max: \d+|note:.*|warning|effect ends|duration: .*|can(?:'t|not) be removed)$/i, null],
];

/** 自动发动的时机。 */
const AUTO = [
  [/normal attacks?$/i, 'attack'],
  [/^(?:when )?(?:a|the) foe(?:'s| uses a) special attack|a foe uses a special attack/i, 'foeSpecial'],
  [/(?:charge attacks?|CAs?)$/i, 'ca'],
  [/taking DMG$/i, 'damaged'],
  [/^(?:at )?end of turn$/i, 'turnEnd'],
];
const AUTO_HEAD = /^(?:also )?(?:auto-|automatically )?activates (?:(?:upon|after) )?((?:when |at )?[\w' ]+?)(?: \(\d+ times?\))?$/i;

/** 威力随等级提升：「Hit number increases based on Tune lvl (Max: 8 hits)」。 */
const GROW = /^(?:hit number|number of hits|number of activations|DMG|boost to (?:number of )?hits|increase number of hits)\b.*?\bbased on (?:the )?(?:number of )?(?:(foes?|a foe|the foe)'s? )?(?:number of )?([\w' -]+?)(?: lvl)?(?: upon cast)?(?: ⟦\d+⟧)*$/i;

function grow(sentence, groups, effects, reader) {
  const [, foe, name] = GROW.exec(sentence) ?? [];
  const target = lastOf(effects, isDamage);
  const [, most, unit] = /Max: (\d+) (hits?|times?)/i.exec(groupsIn(sentence, groups).join('; ')) ?? [];
  if (!name || !target || !most) return false;
  const by = /^debuffs?$/i.test(name) ? { count: 'debuffs' } : /^buffs?$/i.test(name) ? { count: 'buffs' } : /^[A-Z]/.test(name) ? { status: note(name, groups, reader) } : null;
  if (!by) return false;
  target.grow = compact({ ...by, foe: foe ? true : undefined, [/^hit/i.test(unit) ? 'hits' : 'times']: Number(most) });
  return true;
}

/** 认得、但练习场不模拟的说明，直接翻译。{1} 是第一个括号里的内容。 @type {[RegExp, string][]} */
const REMARKS = [
  [/^(?:DMG|damage|hit number|number of (?:hits|activations)|(?:CA |skill )?specs|charge bar|healing|boost to [\w ]+?|effects?|additional effects?|bonus effects?|increase number of hits)\b.*\b(?:var(?:y|ies)|increase[sd]?|changes?|boosted|based on|for each)\b.*$/i, ''],
  [/^(?:swap|switch|switches|change|changes) (?:in)?to (.+?)(?: (?:form|mode|stance))?$/i, '切换到「{1}」'],
  [/^ends? (.+?) mode$/i, '「{1}」结束'],
  [/^uses CA even when CAs? (?:are|is) set to Hold$/i, '设成不放奥义时也会放'],
  [/^next use of either linked skill activates both$/i, '下次用其中一个技能时两个都发动'],
  [/^ends upon taking DMG(?: (\d+) times?)?$/i, '受到伤害{1} 次后消失'],
  [/^excludes 1-turn buffs$/i, '只剩 1 回合的强化除外'],
  [/^does(?:n't| not) work for Plain DMG$/i, '对无属性伤害没用'],
  [/^can(?:'t|not) be reactivated$/i, '一场只发动一次'],
  [/^can recast once each turn it is cast$/i, '用过的回合可以再用一次'],
  [/^skills with options will not be cast in Full Auto$/i, 'Full Auto 不会用需要选择的技能'],
  [/^counts as an? (healing|buff|debuff|damage|DMG) skill when cast$/i, '算作{1}技能'],
  [/^only substitutes for a selected ally$/i, '只替选定的队友挡'],
  [/^will be knocked out when effect ends$/i, '效果结束时倒下'],
  [/^ends upon recast$/i, '再次使用时结束'],
  [/^counter attacks grant (\d+)% charge bar per hit$/i, '每次反击奥义槽 +{1}%'],
  [/^creates? (\d+) (green|blue|red) potions?$/i, '获得 {1} 瓶药水'],
  [/^(?:copy|replicate) (?:caster's or )?an ally's skill$/i, '复制队友的技能'],
  [/^(?:hit number|number of hits|DMG|number of activations) increase[sd] (?:upon|with) each (?:cast|activation)$/i, '每次使用威力都会提升'],
  [/^(?:boost|boosts) to (?:\w+ )?specs based on number of casts(?: ⟦\d+⟧)?$/i, '用的次数越多效果越强'],
  [/^can only be used (?:when|if|while) .*$/i, ''],
  [/^requires .*$/i, ''],
];

/* ---------- 强化段落 ---------- */

const lastOf = (effects, test) => effects.findLast(test);
const isDamage = ({ type }) => type === 'damage';

/** 「Damage increased to 700%」「Now targets all foes」这类改动前面效果的句子。 @type {[RegExp, (match: string[], groups: string[], effects: object[], reader: Reader) => boolean|void][]} */
const CHANGES = [
  [/^(?:DMG|Damage)(?: further)? (?:is )?(?:increased|increases|changed|changes) to (\d+)%(?: ?[-–] ?(\d+)%)?(?: (?:massive|unworldly))?(.*)$/i, ([all, low, high, rest], groups, effects) => {
    const target = lastOf(effects, isDamage);
    if (!target) return false;
    target.multiplier = Number(low);
    delete target.most;
    if (high) target.most = Number(high);
    if (/unworldly/i.test(all)) target.size = 'unworldly';
    const cap = capOf(groupsIn(rest, groups), target.hits ?? 1);
    if (cap) target.cap = cap;
    return true;
  }],
  [/^(?:DMG|Damage|Plain DMG) cap(?: further)? (?:is )?increased to ~?(\d+)/i, ([, cap], groups, effects) => {
    const target = lastOf(effects, isDamage);
    if (!target) return false;
    if (target.amount === undefined) target.cap = Number(cap);
    else target.amount = Number(cap);
    return true;
  }],
  [/^(?:Hit number|Number of hits)(?: further)? (?:is )?increase[sd] to (\d+)/i, ([, hits], groups, effects) => {
    const target = lastOf(effects, isDamage);
    if (!target) return false;
    target.hits = Number(hits);
    return true;
  }],
  [/^(?:Hit number|Number of hits) doubles$/i, (match, groups, effects) => {
    const target = lastOf(effects, isDamage);
    if (!target) return false;
    target.hits = (target.hits ?? 1) * 2;
    return true;
  }],
  [/^((?:De)?buffs? )?(?:further )?(?:is |are )?(?:increased|upgraded|changed) to ((?:\d+%|[A-Z]).+)$/i, ([, from, items], groups, effects, reader) => replaceStatuses(items, groups, effects, reader, from)],
  [/^(.+?) (?:is |are )?(?:increased|upgraded|changed|changes) (?:in)?to ((?:\d+%|[A-Z]).+)$/, ([, from, items], groups, effects, reader) => replaceStatuses(items, groups, effects, reader, from)],
  [/^(?:De)?buffs?(?: effect)? durations?(?: further)? (?:is |are )?(?:increased|extended) to (\d+) turns?|^(?:Extends? effect )?Duration (?:is )?(?:(?:increased|extended) )?to (\d+) turns?/i, ([, a, b], groups, effects) => {
    const lasting = effects.filter(({ type, turns }) => type === 'status' && turns !== null);
    for (const effect of lasting) effect.turns = Number(a ?? b);
    return lasting.length > 0;
  }],
  [/^(.+?) duration(?:s)? (?:is |are )?(?:increased|extended) to (\d+) turns?/i, ([, name, turns], groups, effects) => {
    const { status } = asStatus(withoutGroups(name));
    const lasting = effects.filter((effect) => effect.type === 'status' && effect.status === status);
    for (const effect of lasting) effect.turns = Number(turns);
    return lasting.length > 0;
  }],
  [/^(?:Debuff )?(?:base )?(?:accuracy|success rate)(?: further)? (?:is )?increased to (\d+)%/i, ([, rate], groups, effects) => {
    const bad = effects.filter(({ type, target }) => type === 'status' && target?.startsWith('foe'));
    for (const effect of bad) effect.rate = Number(rate);
    return bad.length > 0;
  }],
  [/^(?:Healing|Recovery) cap(?: further)? (?:is )?increased to (\d+)/i, ([, cap], groups, effects) => {
    const target = lastOf(effects, ({ type }) => type === 'heal');
    if (!target) return false;
    if (target.percent) target.cap = Number(cap);
    else target.amount = Number(cap);
    return true;
  }],
  [/^Healing(?: further)? (?:is )?increased to (\d+)%/i, ([, percent], groups, effects) => {
    const target = lastOf(effects, ({ type }) => type === 'heal');
    if (!target) return false;
    target.percent = Number(percent);
    delete target.amount;
    return true;
  }],
  [/^(?:Now |Also )*(?:targets|affects|hits|deals DMG to) (.+)$/i, ([, who], groups, effects, reader) => {
    const targets = readTarget(withoutGroups(who), reader);
    if (!targets || targets.length === 0) return false;
    const [{ target }] = targets;
    const hits = effects.filter((effect) => (target === 'foes' ? effect.target === 'foe' : ['self', 'ally', 'party'].includes(effect.target)));
    for (const effect of hits) Object.assign(effect, targets[0]);
    return hits.length > 0;
  }],
  [/^No longer (?:consumes?|uses?) .*\b(HP|charge bar)$|^Charge bar cost removed$/i, ([, what = 'charge bar'], groups, effects) => {
    const isCost = /hp/i.test(what) ? ({ type, target }) => type === 'damage' && target === 'self' : ({ type, target, amount }) => type === 'charge' && target === 'self' && amount < 0;
    const before = effects.length;
    effects.splice(0, before, ...effects.filter((effect) => !isCost(effect)));
    return effects.length < before;
  }],
  [/^Now only (?:consumes?|uses?) (\d+)% of (?:(?:caster's|the) )?(?:(?:max|current) )?(HP|charge bar)\b/i, ([, percent, what], groups, effects) => {
    const cost = effects.find(({ type, target, amount }) => target === 'self' && (/hp/i.test(what) ? type === 'damage' : type === 'charge' && amount < 0));
    if (!cost) return false;
    cost[cost.type === 'charge' ? 'amount' : cost.maxHp !== undefined ? 'maxHp' : 'currentHp'] = Number(percent) * (cost.type === 'charge' ? -1 : 1);
    return true;
  }],
  // 写在条件里的「不再附加」：外面照样附加，条件满足时马上去掉。
  [/^(?:(?:.+ )?no longer|do(?:es)?(?: not|n't)) (?:self-inflicts?|gains?|inflicts?|grants?) (.+?)(?:,? and ((?:also )?(?:gains?|inflicts?|grants?) .+))?$/i, ([, items, instead], groups, effects, reader) => {
    const gone = listItems(items).map((item) => asStatus(readName(item).name).status);
    const isGone = ({ type, status }) => type === 'status' && gone.includes(status);
    const rest = effects.filter((effect) => !isGone(effect));
    const outside = (reader.outer ?? []).filter(isGone).map(({ status, target, among }) => compact({ type: 'remove', target, among, status }));
    if (rest.length === effects.length && outside.length === 0) return false;
    effects.splice(0, effects.length, ...rest, ...outside);
    if (instead) effects.push(...readStatement(instead.replace(/ instead$/i, ''), groups, reader));
    return true;
  }],
  [/^Now raises (.+?)(?: lvl)? by (\d+)((?: ⟦\d+⟧)*)(?: on .+)?$/i, ([, what, levels, marks], groups, effects, reader) => {
    const [raised] = readLevel(what + marks, Number(levels), groups, reader) ?? [];
    const same = raised && effects.find(({ type, status }) => type === 'status' && status === raised.status);
    if (same) same.levels = Number(levels);
    return Boolean(same);
  }],
  [/^Now (?:also )?(deals .+)$/i, ([, words], groups, effects, reader) => {
    const damage = readDamage(words, groups, reader);
    if (!damage) return false;
    const rest = effects.filter((effect) => !isDamage(effect));
    effects.splice(0, effects.length, ...damage, ...rest);
    return true;
  }],
  [/^Now (gains?|inflicts?|grants?) (.+)$/i, ([, verb, items], groups, effects, reader) => replaceStatuses(items, groups, effects, reader, /^inflict/i.test(verb) ? 'Debuffs' : '')],
  [/^(?:Changes to|Becomes|(?:DMG|Damage)(?: is)? (?:increased|upgraded|changed) to) ((?:\d+-hit|\d+%).* DMG\b.*)$/i, ([, words], groups, effects, reader) => {
    const target = lastOf(effects, isDamage);
    const [damage] = readDamage(words, groups, reader) ?? [];
    if (!target || !damage) return false;
    Object.assign(target, damage, { target: / to (?:a|all|random) /.test(words) ? damage.target : target.target });
    return true;
  }],
  [/^(\d+)% boost to (?:CA |skill )?(specs|DMG cap)(?: ⟦\d+⟧)*$/i, ([, percent, what], groups, effects, { role }) => {
    const target = lastOf(effects, isDamage);
    if (!target) return false;
    const isWhole = /specs/i.test(what);
    if (role === 'ca') Object.assign(target, { caCap: Number(percent), ...(isWhole && { caDamage: Number(percent) }) });
    else {
      const up = 1 + percent / 100;
      if (target.cap) target.cap = Math.round(target.cap * up);
      if (isWhole && target.multiplier) target.multiplier = Math.round(target.multiplier * up);
    }
    return true;
  }],
  [/^(?:(\d+)% )?boost to (?:CA )?DMG(?: and (?:(\d+)% )?(?:boost to )?(?:CA )?(?:DMG )?cap)?$/i, ([, damageUp, capUp], groups, effects, { role }) => {
    const target = lastOf(effects, isDamage);
    if (!target || !damageUp || role !== 'ca') return false;
    target.caDamage = Number(damageUp);
    if (capUp) target.caCap = Number(capUp);
    return true;
  }],
  [/^(?:Effects?|Effect is|Damage|DMG|Healing|Buffs?|Debuffs?) (?:are |is )?(?:further )?(?:enhanced|increased|boosted)$/i, () => true],
];

/**
 * 「Buffs increased to 30% ATK Up and 30% DEF Up」：换掉同一种状态，没有的就加上。
 * 写在条件里的不能改外面那一个，另外附加一个强的，对象和外面那一个一样。
 * @param {string} [from] 原来的名字，或者只写着 Buff、Debuff
 */
function replaceStatuses(items, groups, effects, reader, from = '') {
  const old = from && asStatus(readName(from).name).status;
  const before = [...effects, ...(reader.outer ?? [])];
  const isBad = /^debuffs?\b/i.test(from) || before.some((effect) => effect.type === 'status' && effect.status === old && isOnFoe(effect));
  const read = readList(items, groups, [{ target: 'self' }], isBad ? 'bad' : 'good', reader);
  if (read.length === 0 || read.some(({ type }) => type === 'note')) return false;
  for (const effect of read) {
    const isSame = (other) => other.type === effect.type && (effect.type !== 'status' || ((other.status === effect.status || other.status === old) && (!effect.element || other.element === effect.element)));
    const same = effects.find(isSame);
    if (same) {
      Object.assign(same, effect, { target: same.target });
      continue;
    }
    const side = sideOf(effect.status, reader);
    const { target = side === 'bad' ? (reader.aim ?? 'foe') : 'self', among } = before.find(isSame) ?? before.find(({ type, status }) => type === 'status' && effect.type === 'status' && sideOf(status, reader) === side) ?? {};
    effects.push(compact({ ...effect, target, among }));
    if (effect.type === 'status') reader.placed.set(effect.status, [compact({ target, among })]);
  }
  return true;
}

/* ---------- 一整段 ---------- */

const LEVEL_HEAD = /^(?:At (?:level|lvl) (\d+)|(?:Additional effects? )?(?:at|after) \d★|After clearing [^:]+): ?(.*)$/i;

/**
 * @param {string} text 整理过的文字，可以是括号里的一段
 * @param {Reader} reader
 * @param {object[]} [effects] 已经读到的效果，强化段落会改动它们
 */
export function readLine(text, reader, effects = []) {
  const { line, groups } = fold(text);
  /** 括号里「条件: 一句。再一句。」的后几句也属于这个条件。 */
  let group = null;
  for (const raw of sentences(line)) {
    const into = group?.effects ?? effects;
    reader.outer = group ? effects : undefined;
    if (/^(?:⟦\d+⟧\s*)+$/.test(raw)) {
      for (const inside of groupsIn(raw, groups)) readAside(inside, reader, into);
      continue;
    }
    const sentence = (LEVEL_HEAD.exec(raw)?.[2] ?? raw).replace(/^\d+: /, '');
    if (sentence === '') continue;
    const [, head, body] = CONDITION_HEAD.exec(sentence) ?? [];
    if (!head) {
      readPart(sentence, groups, reader, into);
      continue;
    }
    const when = readCondition(head, reader);
    if (vary(when, body, groups, effects, reader)) continue;
    group = { type: 'group', when, effects: [] };
    reader.outer = effects;
    const wide = /^(?:also )?affects (.+)$/i.exec(body);
    const more = wide && widen(wide[1], effects, reader);
    if (more) group.effects.push(...more);
    else readPart(body, groups, reader, group.effects);
    // 「满足条件时再发动一次」说的是前面的全部效果，不是这一组里的。
    const [only] = group.effects;
    if (group.effects.length === 1 && only.type === 'encore') {
      effects.push({ ...only, when });
      group = null;
      continue;
    }
    if (group.effects.length > 0) effects.push(group);
    if (!reader.isAside || group.effects.length === 0) group = null;
  }
  return effects;
}

/** 一句话：附注、说明、对前面效果的改动，或者新的效果。 */
function readPart(sentence, groups, reader, into) {
  const mark = MARKS.find(([pattern]) => pattern.test(withoutGroups(sentence)));
  if (mark) {
    if (mark[1]) reader.marks.add(mark[1]);
    return;
  }
  const auto = AUTO_HEAD.exec(sentence);
  const on = auto && AUTO.find(([pattern]) => pattern.test(auto[1]))?.[1];
  if (on) {
    into.push({ type: 'auto', on });
    return;
  }
  const [, twice, occasion] = /^(activates? (?:twice|\d+ times)) ((?:against|when|while|if) .+)$/i.exec(sentence) ?? [];
  if (twice) {
    into.push(...readStatement(twice, groups, reader).map((effect) => ({ ...effect, when: readCondition(occasion, reader) })));
    return;
  }
  if (change(sentence, groups, into, reader) || grow(sentence, groups, into, reader)) return;
  const [, body, tail] = /^(?:\d+% )?boost to/i.test(sentence) ? (CONDITION_TAIL.exec(sentence) ?? []) : [];
  if (tail && vary(readCondition(tail, reader), body, groups, into, reader)) return;
  into.push(...(readRemark(sentence, groups) ?? readStatement(sentence, groups, reader)));
}

/** 有条件时伤害变高：「When a foe has Foxflame: Hit number doubles」。写进伤害的 variants，后面的优先。 */
function vary(when, body, groups, effects, reader) {
  const base = lastOf(effects, isDamage);
  if (!base || when.text !== undefined || !/^(?:DMG|Damage|Hit number|Number of hits|Changes to|Becomes|(?:\d+% )?boost to)\b/i.test(body)) return false;
  const { variants = [], ...plain } = base;
  const copy = { ...plain };
  if (!change(body, groups, [copy], reader)) return false;
  const { type: _, target: __, ...changed } = copy;
  base.variants = [...variants, { when, ...Object.fromEntries(Object.entries(changed).filter(([key, value]) => value !== base[key])) }];
  return true;
}

/** 「From 2nd cast onward: Affects all allies」：给自己的效果，其他人也有一份。 */
function widen(words, effects, reader) {
  const [who] = readTarget(withoutGroups(words), reader) ?? [];
  const own = effects.filter(({ target }) => target === 'self' || target === 'ally');
  if (who?.target !== 'party' || own.length === 0) return null;
  return own.map((effect) => ({ ...effect, ...who, target: 'others' }));
}

function change(sentence, groups, effects, reader) {
  for (const [pattern, apply] of CHANGES) {
    const match = pattern.exec(sentence);
    if (match && apply(match, groups, effects, reader)) return true;
  }
  return false;
}

function readRemark(sentence, groups) {
  for (const [pattern, zh] of REMARKS) {
    const match = pattern.exec(withoutGroups(sentence));
    if (match) return [{ type: 'remark', text: zh ? zh.replace(/ ?\{1\}/, match[1] ? (/^\d/.test(match[1]) ? ` ${match[1]}` : match[1]) : '') : unfold(sentence, groups) }];
  }
  return null;
}

/** 单独成句的括号。 */
function readAside(text, reader, effects) {
  const mark = MARKS.find(([pattern]) => pattern.test(text));
  if (mark) {
    if (mark[1]) reader.marks.add(mark[1]);
    return;
  }
  readLine(text, { ...reader, isAside: true }, effects);
}

/* ---------- 奥义的版本 ---------- */

/** 「After 5★ - Axe form (Astro Destruction):」这类小标题；括号里的名字在折叠后是 ⟦n⟧。 */
const VERSION_HEAD = /^((?:After )?(?:\d★|Stage \d+ Transcendence)|Base ougi|While [\w ]+ is open|[A-Z][\w ]+ (?:form|mode|stance))((?: ⟦\d+⟧)?)(?: - ([\w ]+))?((?: ⟦\d+⟧)?)(?: and ((?:while|when) [^:]+|[^:]+))?: ?(.*)$/;
const stageOf = (words) => {
  const star = /(\d)★/.exec(words)?.[1];
  const step = /Stage (\d+)/.exec(words)?.[1];
  return step ? 5 + Number(step) : star ? Number(star) : 0;
};
/** 名字后面接「:」或「 - 」：「Astro Destruction: 500% …」。 */
const VERSION_TITLE = /^([A-Z"'][^:%]{2,60}?)(?:: | — | - (?=\d))(?=\S)(?:[A-Z][\w' ]{2,40} - (?=\d))?(.*)$/;
/** 整个版本写在括号里：「(5★: Call of Eden: 500% …)」。 */
const VERSION_ASIDE = /^(?:After )?(?:\d★|Stage \d+ Transcendence): /;

/**
 * @typedef {object} Version 奥义在某个阶段、某种形态下的样子
 * @property {number} stage   0 是最初，5 是 5★，6 以后是超越第 1 段以后
 * @property {string} [title] 这个版本的名字
 * @property {string} [form]  形态，例如 Axe form
 * @property {string} text    整理过的英文
 */

/**
 * 把奥义说明拆成各个版本。后面的版本如果有自己的伤害，就取代前面的；没有伤害的只是追加效果。
 * @param {string} text
 * @returns {Version[]}
 */
export function splitVersions(text) {
  const versions = [{ stage: 0, parts: [] }];
  const add = (folded) => {
    const { groups } = folded;
    for (const sentence of sentences(folded.line)) {
      const aside = /^⟦\d+⟧$/.test(sentence) ? groupsIn(sentence, groups)[0] : '';
      if (VERSION_ASIDE.test(aside)) {
        add(fold(aside));
        continue;
      }
      const [, head, a = '', form, b = '', extra, rest] = VERSION_HEAD.exec(sentence) ?? [];
      if (!head) {
        versions.at(-1).parts.push({ line: sentence, groups });
        continue;
      }
      const inside = groupsIn(a + b, groups)[0];
      const isForm = /(?:form|mode|stance|open)$/.test(head);
      versions.push(compact({
        stage: stageOf(head + (inside ?? '')),
        form: form ?? (isForm ? head : undefined) ?? (/mode$/.test(inside ?? '') ? inside : undefined) ?? extra,
        title: inside && !/mode$|★/.test(inside) ? inside : undefined,
        parts: rest ? [{ line: rest, groups }] : [],
      }));
    }
  };
  add(fold(tidy(text)));
  return versions
    .filter(({ parts }) => parts.length > 0)
    .map(({ parts: [head, ...others], ...version }) => {
      const [, title, first] = VERSION_TITLE.exec(head.line) ?? [];
      const isTitle = title && !/^(?:when|if|while|from|against|at) /i.test(title);
      const body = [isTitle ? { ...head, line: first } : head, ...others];
      const text = body.map(({ line, groups }) => unfold(/^⟦\d+⟧$|[.!?]$/.test(line) ? line : `${line}.`, groups)).join(' ');
      return { ...version, ...(isTitle && { title: unfold(title, head.groups) }), text };
    });
}

/**
 * @param {string} text wiki 的奥义说明
 * @param {{name?: string, skills?: string[]}} [context]
 * @returns {(Version & Reading)[]} 每个版本完整的效果；最后一个是练到最高时的样子（有几种形态时同一阶段会有几个）
 */
export function readCa(text, context = {}) {
  const read = [];
  for (const version of splitVersions(text)) {
    const reading = readEffects(version.text, { ...context, role: 'ca', isTidy: true });
    const isWhole = reading.effects.some(isDamage) || read.length === 0;
    if (isWhole) {
      read.push({ ...version, ...reading });
      continue;
    }
    // 只写了追加的效果：接在上一个版本后面。
    const base = read.findLast(({ form }) => !version.form || form === version.form) ?? read.at(-1);
    read.push({ ...base, ...version, text: `${base.text} ${version.text}`, effects: [...base.effects, ...reading.effects], own: { ...base.own, ...reading.own }, marks: new Set([...base.marks, ...reading.marks]) });
  }
  return read;
}

/** 练到最高时用的版本；同一阶段有几种形态时取写在前面的那个。 */
export const bestVersion = (versions) => {
  const top = Math.max(...versions.map(({ stage }) => stage));
  return versions.find(({ stage }) => stage === top);
};

/**
 * @param {string} text wiki 的英文说明
 * @param {{name?: string, skills?: string[], index?: number, role?: 'ca', isTidy?: boolean}} [context] index：这是第几个技能
 * @returns {Reading}
 */
export function readEffects(text, { isTidy, ...context } = {}) {
  const reader = { ...context, title: context.index && context.skills?.[context.index - 1], own: {}, marks: new Set(), placed: new Map() };
  return { effects: readLine(isTidy ? text : tidy(text), reader), own: reader.own, marks: reader.marks };
}
