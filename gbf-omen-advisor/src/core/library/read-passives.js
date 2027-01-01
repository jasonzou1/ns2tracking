/**
 * 把角色的被动技能读成练习场能用的样子：常驻的加成，或者在某个时刻发动的效果。
 * 读不懂的句子记进 unread，界面上照原文显示，并说明没有模拟。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { readBoosts, targetOf } from './read-boosts.js';
import { createReader, readLine } from './read-effects.js';
import { fold, groupsIn, listItems, sentences, tidy, unfold, withoutGroups } from './tokens.js';
import { readCondition } from './who-when.js';

/**
 * @typedef {object} Trait 有 on 的在那个时刻发动 effects，没有的是常驻的 mods 和 flags
 * @property {string} [on]
 * @property {'back'|'both'} [where]
 * @property {object} [when]
 * @property {object[]} [effects]
 * @property {{total: number}} [limit] 整场最多发动几次
 * @property {string} [target]
 * @property {string} [among]
 * @property {object} [mods]
 * @property {string[]} [flags]
 * @property {number} [value]  flags 的强度，还有 hits、element，见 ../practice/pack.js 的 trait
 */

/** 发动的时刻，写在句首或者句尾都有。 */
const EVENTS = [
  [/(?:upon|with|after)(?: every| each)? (?:normal attacks?|(?:one-foe|single) attacks?|attacking)/i, 'attack'],
  [/(?:upon|on) (?:using )?triple attacks?/i, 'ta'],
  [/(?:upon|after) (?:using )?(?:an? |[A-Z]\w+'s )?(?:CAs?|charge attacks?)(?! by)/i, 'ca'],
  [/(?:upon|after|when) using (?:an? )?skills?|when [A-Z]\w+ uses a skill/i, 'skill'],
  [/upon dodging/i, 'dodged'],
  [/(?:upon|when) (?:taking DMG|being (?:hit|attacked)|taking hits?)/i, 'damaged'],
  [/at (?:the )?end of (?:each |every |the )?turn|(?<!\d )\bevery turn|each turn/i, 'turnEnd'],
  [/at (?:the )?(?:battle start|start of battle)/i, 'battleStart'],
  [/(?:when|if) (?:a|the) foe uses (?:a )?special attacks?|upon (?:a|the) foe's special attack/i, 'foeSpecial'],
  [/(?:when|upon) (?:an(?:other)?|a \w+) ally(?:'s| uses(?: an?)?) (?:CA|charge attack)/i, 'allyCa'],
];

/**
 * 奥义连锁和 FC 的时刻：「Upon the chain burst Ascension ⟦0⟧ or activating a Light Fated Chain」。有名字的连锁都是 4 次以上的。
 * 写明了属性的不再检查，和这个角色的属性都是一样的。
 */
const BURST = '(?:Prominence Flare|Absolute Zero|Diastrofism|Galeburst|Ascension|Tide of Chaos)';
const ONE_ELEMENT = `(?:(?:${REAL_ELEMENTS.join('|')}) )?`;
const CHAIN_HEAD = /^(?:additional effect )?((?:upon|after|when)\b[^:]*?\b(?:chain burst|Fated Chain)\b[^:]*): (.+)$/i;
const CHAIN_TAIL = /^(.+?),? ((?:upon|after|when)\b[^:]*?\b(?:chain burst|Fated Chain)\b[^:]*)$/i;
const CHAINS = [
  [new RegExp(`^(?:activating )?(?:an? )?${ONE_ELEMENT}Fated Chain$`, 'i'), () => ({ on: 'fatalChain' })],
  [new RegExp(`^(?:the )?(?:chain burst )?${BURST}(?: chain burst)?(?: of (\\d+) or more chains)?$`, 'i'), ([, count = 4]) => ({ on: 'chain', when: { chains: Number(count) } })],
  [
    new RegExp(`^(?:activating |using )?(?:an? |the )?${ONE_ELEMENT}chain bursts?(?: activat(?:ion|es|ed))?(?: of (?:(\\d+) or more|more than (\\d+)) chains)?$`, 'i'),
    ([, least, more]) => ({ on: 'chain', ...(Number(least ?? more) > 2 && { when: { chains: Number(least ?? more) } }) }),
  ],
];
/** @returns {{on: string, when?: object}[]|null} 有一个看不懂就是 null */
function chainMoments(words) {
  const text = withoutGroups(words).replace(/^(?:upon|after|when) /i, '').replace(/[ .,]+$/, '');
  const moments = text.split(/ or (?!more)/).map((part) => {
    for (const [pattern, read] of CHAINS) {
      const match = pattern.exec(part.trim());
      if (match) return read(match);
    }
    return null;
  });
  return moments.every(Boolean) ? moments : null;
}

const START = /^((?:[\w ]+? )?(?:all(?:y|ies) )?)(?:starts?|begins?) battle (?:with|at) (.+)$/i;
const EVERY = /^every (\d+) turns: (.+)$/i;
/** 时刻写在句尾的奥义连锁和 FC。 */
function takeTail(sentence) {
  const [, body, ending] = CHAIN_TAIL.exec(sentence) ?? [];
  const moments = ending && chainMoments(ending);
  return moments ? { moments, body, isTail: true } : undefined;
}
/** 时刻以后还写着「回合结束时」的，只记一次。 */
const AT_LAST = / at (?:the )?end of (?:the )?turn$/i;

/** 没写几率的按这个算，是估计。 */
const CHANCES = [
  [/^slight chance (?:to|of|for) /i, 10],
  [/^(?:good|high|big) chance (?:to|of|for) /i, 50],
  [/^chance (?:to|of|for) /i, 30],
];

const mainVerb = { boost: 'Boost', gain: 'Gain', inflict: 'Inflict', raise: 'Raise', restore: 'Restore', deal: 'Deal' };

/** 不带数值的固定作用。 */
const FIXED = [
  [/^debuff immunity and buffs can't be removed$/i, { flags: ['immune', 'dispelGuard'] }],
  [/^(?:debuff immunity|immunity to debuffs)$/i, { flags: ['immune'] }],
  [/^guaranteed triple attacks?$/i, { flags: ['sureTa'] }],
  [/^guaranteed double attacks?$/i, { flags: ['sureDa'] }],
  [/^buffs can't be removed$/i, { flags: ['dispelGuard'] }],
  [/^no charge bar gain upon normal attacks$/i, { flags: ['noAttackCharge'] }],
  [/^no charge bar gain upon normal attacks and guaranteed double attacks$/i, { flags: ['noAttackCharge', 'sureDa'] }],
  [/^no charge bar gain upon normal attacks and guaranteed triple attacks$/i, { flags: ['noAttackCharge', 'sureTa'] }],
  [/^normal attacks (?:deal DMG to|hit|target) all foes$/i, { flags: ['attackAll'] }],
  [/^(?:CA|charge attack)s? (?:activates? twice|reactivates?)$/i, { flags: ['caAgain'] }],
  [/^attacks twice each turn$/i, { flags: ['again'] }],
];
/** 带数值的固定作用。 */
const FIXED_BY = [
  [/^(?:normal attacks deal )?(\d+)-hit (?:DMG to random foes|flurry(?: effect)?)$/i, ([, value]) => ({ flags: ['flurry'], value: Number(value) })],
  [
    new RegExp(`^caps? (?:incoming )?(?:(${REAL_ELEMENTS.join('|')}) )?DMG(?: taken)? at (\\d+) per hit$`, 'i'),
    ([, element, value]) => ({ flags: ['takenCap'], value: Number(value), ...(element && { element: element.toLowerCase() }) }),
  ],
  [/^(\d+)% counters upon (?:taking DMG|being attacked)$/i, ([, value], notes) => ({ flags: ['counters'], value: Number(value), hits: Number(/^(\d+) hits?$/i.exec(notes)?.[1] ?? 1) })],
];
/** FC 的性能，都是给全队的。实战里量到「性能 +100%」时，伤害和持续的回合都是两倍，敌人多受伤害的幅度不变。 */
const FATAL = [
  [/^party has a maximum Fated Chain bar limit of (\d+)%$/i, (most) => ({ mods: { gaugeMax: most - 100 } })],
  [/^(\d+)% boost to Fated Chain specs$/i, (percent) => ({ mods: { fatalDamage: percent, fatalTurns: Math.floor(percent / 100) } })],
  [/^(\d+)% boost to Fated Chain DMG cap$/i, (percent) => ({ mods: { fatalDamage: percent } })],
  [/^extend Fated Chain duration to (\d+) turns$/i, (turns) => ({ mods: { fatalTurns: turns - 1 } })],
  [/^Fated Chain no longer ends after (\d+) hits$/i, () => ({ flags: ['fatalEndless'] })],
];
/** 整段被动在后备时也有效。 */
const ANYWHERE = /^(?:takes effect|activates) even when .+ (?:is a|are) sub all(?:y|ies)$/i;
/** 「不在前排时，FC 槽的上限不算」，意思是这段被动的其余部分在后备时也有效。 */
const GAUGE_IN_FRONT = /^when .+ is not a main ally: Fated Chain bar limit of \d+% doesn't take effect$/i;
const AMPLIFY = /^amplify(?: (NA|normal attack|skill|CA))?(?: DMG)?( against \w+ foes)? by (\d+)%$/i;
const AMPLIFIED = { na: 'attackAmplify', 'normal attack': 'attackAmplify', skill: 'skillAmplify', ca: 'caAmplify' };
/** 与伤加算写的是上限，敌人 HP 够多时就是这么多。 */
const SUPPLEMENT = /^supplement (?:(.+ allies)' )?(?:(NA|skill|CA|critical hit) )?DMG$/i;
const SUPPLEMENTED = { na: 'attackSupplement', skill: 'skillSupplement', ca: 'caSupplement', 'critical hit': 'critSupplement' };
const UPLIFT = /^(\d+)% uplift(?:ed)?(?: effect)?(?: to (.+ allies))?$/i;
const REFRESH = /^refresh effect(?: to (.+ allies))?$/i;

/** @returns {Omit<Trait, 'on'|'when'>|null} */
function readConstant(sentence, groups) {
  const bare = withoutGroups(sentence);
  const fixed = FIXED.find(([pattern]) => pattern.test(bare))?.[1];
  if (fixed) return { target: 'self', ...fixed };
  for (const [pattern, read] of FATAL) {
    const match = pattern.exec(bare);
    if (match) return { target: 'party', ...read(Number(match[1])) };
  }
  const notes = groupsIn(sentence, groups).join('; ');
  for (const [pattern, read] of FIXED_BY) {
    const match = pattern.exec(bare);
    if (match) return { target: 'self', ...read(match, notes) };
  }
  const [, kind, foe, percent] = AMPLIFY.exec(bare) ?? [];
  if (percent && !foe) return { target: 'self', mods: { [AMPLIFIED[kind?.toLowerCase()] ?? 'amplify']: Number(percent) } };
  const [, whose, source] = SUPPLEMENT.exec(bare) ?? [];
  const flat = Number(/^DMG cap: (\d+)$/i.exec(notes)?.[1]);
  if (SUPPLEMENT.test(bare) && flat) return { ...targetOf(whose), mods: { [SUPPLEMENTED[source?.toLowerCase()] ?? 'supplement']: flat } };
  const [, charge, charged] = UPLIFT.exec(bare) ?? [];
  if (charge) return { on: 'turnEnd', effects: [{ type: 'charge', amount: Number(charge), ...targetOf(charged) }] };
  const healed = REFRESH.exec(bare);
  const amount = Number(/^healing cap: (\d+)$/i.exec(notes)?.[1]);
  if (healed && amount) return { on: 'turnEnd', effects: [{ type: 'heal', amount, ...targetOf(healed[1]) }] };
  return readBoosts(sentence, groups);
}

/** 「30% boost to ATK, debuff immunity, and …」里能单独成一项的开头，不是这样开头的接着前一项。 */
const ITEM =
  /^(?:also )?(?:(?:\d+(?:\.\d+)?%|\+\d+)(?: \/ \d+%)? (?:boost|hit|cut|uplift|bonus)|(?:(?:sharp|big|small|slight|massive) )?(?:boost|hit|chance|cut) |guaranteed|immunity|debuff immunity|buffs can't|normal attacks|no charge|amplify|supplement|refresh|revitalize|drain|\d+-hit|reduce|cap |counter|reflect|dodge|nullify|more likely|less likely|can't|double strike|attacks? twice|substitute|uplift|(?:CA|charge attack)s? |takes? a lethal)/i;

/** 最后一项后面的「for allies with …」「while … is in effect」管的是整句。 */
const WHOLE = /\b(?:when|while|if|against|for|during|until|based on)\b/i;

/** 一句里的几项，能读懂的都读出来。 @returns {{gains: Trait[], left: string[]}|null} left 是没读懂的几项；一项都不懂是 null */
function readConstants(sentence, groups) {
  const whole = readConstant(sentence, groups);
  if (whole) return { gains: [whole], left: [] };
  const items = [];
  for (const item of listItems(sentence)) {
    if (ITEM.test(item)) items.push(item);
    else if (items.length === 0) return null;
    else items.push(`${items.pop()}, ${item}`);
  }
  const read = items.map((item) => [item, readConstant(item, groups)]);
  const gains = read.flatMap(([, gain]) => gain ?? []);
  const [last, known] = read.at(-1);
  if (!known && WHOLE.test(withoutGroups(last))) return null;
  return gains.length > 0 ? { gains, left: read.flatMap(([item, gain]) => (gain ? [] : [item])) } : null;
}

/** 「Gain these effects in order based on Azure Fist lvl: 1: … 2: …」：每一级多一项。 */
const LADDER = /^(?:gains?|receives?)(?: these| the following)? effects in (?:this )?order based on (?:the )?(?:number of )?(.+?)(?: ⟦\d+⟧)*(?:: (.+))?$/i;

/** 写在句首的时刻和条件：「When below 25% HP at end of turn: …」。 */
const HEAD = /^((?:when|while|if|upon|after|before|at|on|every|each|during|against|below|above|in)\b[^:]*): (.+)$/i;
/** 跟在时刻后面的条件。 */
const CONDITION = /^(?:when|while|if|in which|that)\b/i;
/** 句子里还有别的时刻、选择，接在前面的时刻后面会读错。 */
const ELSEWHERE = /\b(?:upon|after|when|while|if|each time|every time|whenever|instead|otherwise|one of the|combinations?)\b/i;

const understood = (words, reader) => {
  const when = readCondition(words.replace(/^in which /i, 'when ').replace(/^(?=below|above)/i, 'when '), reader);
  return when.text === undefined ? when : null;
};

/** 句首的时刻、条件是什么意思，可能有两个时刻；看不懂是 null。 @returns {{on?: string, when?: object}[]|null} */
function readHead(head, reader) {
  const bare = withoutGroups(head).trim();
  for (const [pattern, on] of EVENTS) {
    const match = pattern.exec(bare);
    if (!match) continue;
    const left = `${bare.slice(0, match.index)} ${bare.slice(match.index + match[0].length)}`.replace(/[ ,]+/g, ' ').trim();
    if (left === '') return [{ on }];
    const when = CONDITION.test(left) && understood(left, reader);
    return when ? [{ on, when }] : null;
  }
  const when = understood(bare, reader);
  return when && [{ when }];
}

/**
 * 没有写成「…:」的时刻：「Gain X upon using skills」「Upon using charge attack gain X」。
 * @returns {{on: string, when?: object, body: string, isTail: boolean}|null|undefined} 没有时刻是 undefined，看不懂是 null
 */
function takeEvent(sentence, reader) {
  for (const [pattern, on] of EVENTS) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const before = sentence.slice(0, match.index).replace(/[ ,:]+$/, '');
    const after = sentence.slice(match.index + match[0].length).replace(/^(?:\s*⟦\d+⟧)*[ ,:]*/, '');
    if (!before) return after ? { on, body: after, isTail: false } : null;
    // 「at battle start and end of each turn」：时刻不止一个，说不准。
    if (/\b(?:of|and|or|at|upon|for)$/i.test(before)) return null;
    if (!after) return { on, body: before, isTail: true };
    const when = CONDITION.test(after) && understood(after, reader);
    return when ? { on, when, body: before, isTail: true } : null;
  }
  return undefined;
}

/** 有没有读不懂的地方：没认出来的说法，没法判断的条件。 */
const isVague = ({ type, when, effects = [] }) => type === 'note' || when?.text !== undefined || effects.some(isVague);
/** 只是照抄原文的附注，等于没读懂。 */
const isOnlyWords = ({ type, text, effects }) => (type === 'remark' ? /[a-z]{3}/i.test(text) : effects?.length > 0 && effects.every(isOnlyWords));

/**
 * @param {{text: string}} passive
 * @param {{name?: string, skills?: string[]}} [context]
 * @returns {{traits: Trait[], own: object, unread: string[], chargeMax?: number, caCost?: number, caForced?: boolean}}
 */
export function readPassive({ text }, context = {}) {
  const reader = createReader(context);
  const traits = [];
  const unread = [];
  /** 奥义槽的上限，放一次奥义要多少，设成不放时是不是也会放。 @type {{chargeMax?: number, caCost?: number, caForced?: boolean}} */
  const bar = {};
  /** 正在读的「每一级多一项」按什么算：状态的编号，或者回合数。 */
  let ladder = null;
  /**
   * 句首的时刻和条件一直管到下一个开头：「When below 25% HP: 必定三连. 追加伤害.」两句都要 HP 够低。
   * @type {{where?: 'back', head?: string, when?: object, moment?: Trait[], isTail?: boolean, isUnclear?: boolean}}
   * head 和 when 是条件的原文和意思；moment 是这个时刻的条目，后面的句子接着往里加；isTail 时刻写在句尾，只管那一句；isUnclear 开头没读懂，后面的也不能算
   */
  let scope = {};

  const joined = (...conditions) => (conditions.some(Boolean) ? { when: Object.assign({}, ...conditions) } : {});

  /** 要做的事 → 效果，接在 before 后面；「DMG increased to 400%」改的是 before 里的。有读不懂的就是 null。 */
  const readActions = (words, before = []) => {
    const text = words.replace(/^[a-z]/, (letter) => letter.toUpperCase());
    const [, percent, certain] = /^(\d+)% chance (?:to|of|for) (?:an? )?(.+)$/i.exec(text) ?? [];
    const guess = CHANCES.find(([pattern]) => pattern.test(text));
    const chance = percent ? Number(percent) : guess?.[1];
    const rest = (certain ?? (guess ? text.replace(guess[0], '').replace(/^an? (?=\d)/, '') : text)).replace(/^gaining /i, 'Gain ').replace(/^[a-z]+/, (verb) => mainVerb[verb] ?? verb);
    const effects = readLine(`${rest}.`, reader, chance === undefined ? structuredClone(before) : []);
    const known = new Set(before.map((effect) => JSON.stringify(effect)));
    const fresh = effects.filter((effect) => !known.has(JSON.stringify(effect)));
    if (fresh.length === 0 || fresh.some(isVague) || fresh.every(isOnlyWords)) return null;
    return chance === undefined ? effects : [...before, { type: 'group', when: { chance }, effects }];
  };

  /** 某个时刻要做的事，后面的句子也许还会接着说。 @returns {boolean} 读懂了没有 */
  const begin = (moments, words, isTail = false) => {
    const effects = readActions(words);
    scope = { ...scope, moment: undefined, isTail };
    if (!effects) return false;
    scope.moment = moments.map((moment) => ({ ...moment, effects: structuredClone(effects) }));
    traits.push(...scope.moment);
    return true;
  };

  /** 接着说上一个时刻要做的事。 */
  const goOn = (words) => {
    const { moment, head, isTail } = scope;
    const [{ effects: before }] = moment;
    const effects = readActions(head ? `${head}: ${words}` : words, before);
    // 时刻写在句尾的只管那一句，后面只可能是补充那一句的数值。
    if (!effects || (isTail && effects.length > before.length)) return false;
    for (const trait of moment) trait.effects = structuredClone(effects);
    return true;
  };

  /** 读一句，结果放进 traits。 @param {object} [step] 「1: … 2: …」里这一级的条件 */
  const read = (raw, groups, step) => {
    const sentence = raw.replace(/[ .]+$/, '');
    const plain = (words) => unfold(words, groups);
    const check = (isRead) => void (isRead || unread.push(plain(sentence)));
    const place = scope.where && { where: scope.where };

    if (traits.length > 0 && (ANYWHERE.test(sentence) || GAUGE_IN_FRONT.test(sentence))) {
      const stays = ({ mods }) => GAUGE_IN_FRONT.test(sentence) && mods?.gaugeMax;
      for (const trait of traits) if (!stays(trait)) trait.where = 'both';
      return;
    }
    const [, by, firstStep] = LADDER.exec(sentence) ?? [];
    if (by) {
      const name = withoutGroups(by).replace(/ (?:lvl|effect)s?$/i, '');
      const when = /^turns passed/i.test(name) ? {} : /^[A-Z]/.test(name) && !/\b(?:allies|equipped|party)\b/.test(name) ? understood(`when ${name} is in effect`, reader) : null;
      ladder = when;
      scope = { ...place };
      if (!ladder) check(false);
      else if (firstStep) read(firstStep, groups);
      return;
    }
    const [, level, gained] = /^(\d+): (.+)$/.exec(sentence) ?? [];
    if (gained) {
      scope = { ...place };
      if (!ladder || step) return check(false);
      return void read(gained, groups, ladder.status ? { ...ladder, level: { min: Number(level) } } : { from: Number(level) });
    }
    const max = /^(?:has a )?maximum charge bar limit of (\d+)%$/i.exec(sentence)?.[1];
    if (max) {
      bar.chargeMax = Number(max);
      return;
    }
    // 「Can only use CA when charge bar is at 200% and … is in effect」：后面的条件没有模拟。
    const [, cost, more] = /^can only use CA when charge bar is at (\d+)%( and .+)?$/i.exec(sentence) ?? [];
    if (cost) {
      bar.caCost = Number(cost);
      return check(!more);
    }
    if (/^uses CA even when CAs? (?:are|is) set to Hold$/i.test(sentence)) {
      bar.caForced = true;
      return;
    }
    const later = /^at level \d+: (.+)$/i.exec(sentence)?.[1];
    if (later) {
      // 「When HP is below 25%: …. At level 150: 30% boost to max HP」：说不准还归不归前面的条件管。
      if (scope.when && !/^also\b/i.test(later) && readConstants(later, groups)) return check(false);
      return void read(later, groups, step);
    }
    const benched = /^when sub ally: (.+)$/i.exec(sentence)?.[1];
    if (benched) {
      scope = { where: 'back' };
      return void read(benched, groups, step);
    }

    // 「No charge bar gain upon normal attacks」说的是常驻的作用，不是时刻。
    if (readConstant(sentence, groups)?.flags) return check(!scope.isUnclear && readPlain(sentence, groups, place, step ?? scope.when));

    // 写在句首的时刻和条件
    const [, moment, after] = CHAIN_HEAD.exec(sentence) ?? [];
    const [, regularly, regular] = EVERY.exec(sentence) ?? [];
    const [, head, body] = HEAD.exec(sentence) ?? [];
    const heads = moment ? chainMoments(moment) : regularly ? [{ on: 'turnEnd', when: { every: Number(regularly) } }] : head ? readHead(head, reader) : undefined;
    const words = after ?? regular ?? body;
    if (heads?.[0].on) {
      scope = { ...place };
      const times = /^(?:max: )?(\d+) times?$/i.exec(groupsIn(head ?? '', groups).at(-1) ?? '')?.[1];
      const limit = { ...(times && { total: Number(times) }), ...(AT_LAST.test(words) && { perTurn: 1 }) };
      const moments = heads.map(({ on, when }) => ({ ...place, on, ...joined(step, when), ...(Object.keys(limit).length > 0 && { limit }) }));
      return check(begin(moments, plain(words.replace(AT_LAST, ''))));
    }
    if (heads) {
      const [{ when }] = heads;
      scope = { ...place, head: plain(head), when, moment: scope.moment, isTail: scope.isTail };
      if (step) return check(false);
      return check(readPlain(words, groups, place, when));
    }
    const event = heads === null && !EVENTS.some(([pattern]) => pattern.exec(sentence)?.index === 0) ? null : (takeTail(sentence) ?? takeEvent(sentence, reader));
    if (event) {
      if (!event.isTail) scope = { ...place };
      // 「Upon dodging: Activate … at end of turn」：不管闪避了几下，回合结束时只来一次。
      const limit = AT_LAST.test(event.body) && { limit: { perTurn: 1 } };
      const moments = (event.moments ?? [event]).map(({ on, when }) => ({ ...place, on, ...joined(step, scope.when, when), ...limit }));
      return check(!scope.isUnclear && begin(moments, plain(event.body.replace(AT_LAST, '')), event.isTail));
    }
    if (event === null || heads === null) {
      // 没读懂的开头，后面的句子也说不准算不算数。句尾的时刻只影响这一句。
      scope = head ? { ...place, isUnclear: true } : { ...scope, moment: undefined };
      return check(false);
    }

    const [, who, items] = START.exec(sentence) ?? [];
    if (items) {
      const charge = /^(\d+)% charge bar$/i.exec(items)?.[1];
      scope = { ...place };
      const isRead = begin([{ ...place, on: 'battleStart' }], charge ? `Gain Charge Bar +${charge}%` : `${who.trim() ? `${who.trim()} gain` : 'Gain'} ${plain(items)}`, true);
      return check(isRead);
    }
    if (/^(?:can't be reactivated|\(.*\)|.*\brank\b.*%|1★: .*)$/i.test(sentence)) return;
    return check(!scope.isUnclear && readPlain(sentence, groups, place, step ?? scope.when));
  };

  /** 没有写时刻的：常驻的加成，不是的话就是接着前面的时刻说。 @returns {boolean} 读懂了没有 */
  const readPlain = (sentence, groups, place, when) => {
    const constants = readConstants(sentence, groups);
    if (constants) {
      for (const gain of constants.gains) traits.push({ ...place, ...(when && { when }), ...gain });
      for (const item of constants.left) unread.push(unfold(item, groups));
      return true;
    }
    // 句尾的条件：「10% boost to DEF when HP is 50% or below」。
    const [, main, tail] = /^(.+?) ((?:when|while|if|against foes with) .+)$/i.exec(sentence) ?? [];
    const limited = main && !when ? understood(tail, reader) : null;
    const boosts = limited ? readConstants(main, groups) : null;
    if (boosts?.left.length === 0) {
      for (const gain of boosts.gains) traits.push({ ...place, when: limited, ...gain });
      return true;
    }
    const event = when && takeEvent(sentence, reader);
    if (event) return begin([{ ...place, on: event.on, ...joined(when, event.when) }], unfold(event.body, groups), true);
    return Boolean(scope.moment) && !ELSEWHERE.test(withoutGroups(sentence)) && goOn(unfold(sentence, groups));
  };

  const { line, groups } = fold(tidy(text));
  for (const sentence of sentences(line)) {
    if (/^(?:⟦\d+⟧\s*)+$/.test(sentence)) {
      // 括号里的开头只管括号里面。
      const outside = scope;
      for (const inside of groupsIn(sentence, groups)) {
        const { line: inner, groups: deeper } = fold(inside);
        for (const each of sentences(inner)) if (!/^(?:⟦\d+⟧\s*)+$/.test(each)) read(each, deeper);
      }
      scope = outside;
    } else read(sentence, groups);
  }
  // 只有一组的，把这一组的条件提到外面。
  for (const trait of traits) {
    const [only, ...others] = trait.effects ?? [];
    if (only?.type === 'group' && others.length === 0) Object.assign(trait, joined(trait.when, only.when), { effects: only.effects });
  }
  return { traits, own: reader.own, unread, ...bar };
}
