/**
 * 把 wiki 的英文效果说明读成练习场的效果，见 ../practice/effects.js。
 *
 * 做法：整理写法、折叠括号（tokens.js）→ 拆成句子 → 一句一句对照下面的句型。
 * 读不懂的句子原样留成 note，界面上照原文显示，不会悄悄丢掉。
 */
import { ALL } from '../practice/effects.js';
import { STATUS_BOOK } from '../practice/status-book.js';
import { compact, knownStatus, readName } from './names.js';
import { richer } from './own-status.js';
import { readDetails, readStatus } from './read-status.js';
import { fold, groupsIn, listItems, sentences, tidy, unfold, withoutGroups } from './tokens.js';
import { asStatus, CONDITION_HEAD, CONDITION_TAIL, EL, readCondition, readNeeds, readTarget, splitOccasion } from './who-when.js';

/**
 * @typedef {object} Reading
 * @property {object[]} effects
 * @property {Record<string, import('../practice/status-book.js').StatusKind>} own 这段说明里提到的、只有英文名的状态
 * @property {Set<string>} marks 说明里的附注：once 只能用一次，linked 几个技能共用间隔，switches 会变成别的技能，forced 设成不放奥义时也会放
 * @property {{status: string, count: number}} [cost] 奥义不看奥义槽，靠消耗自己的这种状态发动
 * @property {object[]} [needs] 满足这些条件才能用，写法和效果的 when 一样
 * @property {{when?: object, times: number}[]} [reuse] 用过的那个回合里还能再用几次
 * @property {string} [kind] 写明了算作哪一类技能
 *
 * @typedef {object} Reader 读一段说明时的背景
 * @property {string} [name]     角色的英文名，说明里会用它代替「自己」
 * @property {string[]} [skills] 自己的技能名，按顺序
 * @property {number} [index]    正在读的是第几个技能
 * @property {string} [title]    这个技能的名字，说明里会省略
 * @property {string} [aim]      前面的伤害打谁
 * @property {{target: string, among?: string}[]} [served] 前面的回复、强化给了谁
 * @property {object} [when]     正在读的是哪个条件里的效果
 * @property {object[]} [outer]  这个条件外面已经有的那些效果
 * @property {Set<object>} [touched] 同一句话的前半句改动过哪些状态
 * @property {Map<string, {target: string, among?: string}[]>} placed 提到过的状态附加给了谁
 * @property {Reading['own']} own
 * @property {Set<string>} marks
 * @property {{status?: string, count?: number}} cost
 * @property {{needs: object[], reuse: object[], kind?: string}} usage 这个技能怎么用
 * @property {'ca'} [role]       正在读的是奥义
 */

/* ---------- 句型 ---------- */

const each = (targets, make) => targets.map((who) => ({ ...make(who), ...who }));

/** 上限写「合计」时换算成每一下。 */
function capOf(texts, hits) {
  const text = texts.join('; ');
  const total = /~?(\d+)(?: total)/i.exec(text)?.[1];
  const single = /DMG cap(?: of|ped at)?:? ?~?(\d+)\b(?! ?total)/i.exec(text)?.[1] ?? /~(\d{4,})/.exec(text)?.[1];
  if (single && Number(single) !== Number(total)) return Number(single);
  return total ? Math.round(Number(total) / hits) : undefined;
}

/** 「12-hit Water DMG (4800% total)」：倍率写在括号里，是几下合计的。 */
const multiplierOf = (texts, hits) => Number(/(\d+)% total/i.exec(texts.join('; '))?.[1]) / hits || undefined;

const DAMAGE = new RegExp(
  `^(?:(?:also |then |now |caster |instantly )*deals? (?:also )?|also |up to )?(?:(\\d+)(?:-(\\d+))?-hits?,? (?:of )?)?(?:(\\d+)%(?: ?[-–] ?(\\d+)%)?,? ?)?(?:(\\d{4,}) )?(massive|unworldly|huge|big|heavy)? ?(bonus )?(${EL}|plain|(?:superior |all-)?elemental)? ?(bonus )?DMG\\b(?! (?:cap|dealt|taken|cut|is|up|down|amplified|increased|further|effect|by|based on foe's)\\b)(.*)$`,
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
  const details = groupsIn(rest, groups);
  const cap = capOf(details, count);
  const target = /\ball foes\b/i.test(tail) ? 'foes' : 'foe';
  const share = /(?:based on|equal to|for) (\d+)%(?:-\d+%)? of (?:(?:the |a |all )?foes?'?s?|its|their) (current|max|total)? ?HP/i.exec(tail);
  const base = compact({ type: 'damage', target, hits: count > 1 ? count : undefined, element: isPlain || element?.includes('elemental') ? undefined : element, plain: isPlain || undefined, size: size?.toLowerCase() });
  const amounts = share
    ? { [/max|total/i.test(share[2] ?? '') ? 'maxHp' : 'currentHp']: Number(share[1]), cap }
    : isPlain && !low
      ? { amount: flatAmount ? Number(flatAmount) : cap }
      : { multiplier: low ? Number(low) : multiplierOf(details, count), most: high && Number(high), cap };
  const effect = compact({ ...base, ...amounts });
  if (share || !/\bbased on\b/i.test(tail)) return [effect];
  const words = `DMG varies ${/\bbased on\b.*$/i.exec(rest)[0]}`;
  const [most] = /(?<=Max: )\d+(?= hits)/i.exec(details.join('; ')) ?? [];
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

/** 逗号隔开的其实是前一个状态的细节：「Strength, ATK boosted based on HP, 45%-15%, 6 turns」「DA Up, Duration: 3 turns」。 */
const LOOSE_DETAIL = /^(?:ATK|DEF)(?: is)?(?: greatly)? boosted based on .+$|^boost to charge bar if HP is full$|^\d+%(?:-\d+%)?$|^\d+(?:\.\d+)? (?:turns?|sec(?:onds)?)$|^(?:Strength|Duration|Base Accuracy|Multiplier|Stacking|Max): .+$/i;
/** 说明直接写在冒号后面的：「Clawesome Vigor: ATK, DEF, and hostility are boosted (…)」。 */
const INLINE = /(?<=^|, (?:and )?|; (?:and )?| and )((?:\d+ )?[A-Z][^:,;⟦]{1,48}): ([^⟦:]*?\b(?:is|are|can|can't|will|deals?|takes?|gains?|activates?)\b[^⟦:]*?)(?= ⟦\d+⟧)/g;
function statusItems(words, groups) {
  const put = (text) => ` ⟦${groups.push(text) - 1}⟧`;
  const items = [];
  for (const item of listItems(words.replace(INLINE, (_, name, about) => name + put(about)))) {
    const [, detail, marks] = /^(.*?)((?: ⟦\d+⟧)*)$/.exec(item);
    if (items.length > 0 && LOOSE_DETAIL.test(detail)) items.push(items.pop() + put(detail) + marks);
    else items.push(item);
  }
  return items;
}

const TIME = '\\d+(?:\\.\\d+)?(?:(?: to |-)\\d+(?:\\.\\d+)?)? (?:turns?|sec(?:onds)?)';
/** 中间一项自己的时间：「Blinded for 2.5 turns and 20% Dark ATK Down for 180 seconds」。 */
const OWN_TIME = new RegExp(`,? for (${TIME})(?=(?: ⟦\\d+⟧)*(?:,| and ))`, 'gi');
const LAST_TIME = new RegExp(`^(.+?),? for (${TIME})((?: ⟦\\d+⟧)*)$`, 'i');
const OWN_USES = /,? for up to (\d+) hits?\b/gi;

/** 列表最后的「twice」：附加两次。 */
const TWICE = / twice(?=(?: ⟦\d+⟧)*$)/i;
const isTimed = ({ turns, seconds }) => turns !== undefined || seconds !== undefined;

/** 一串状态。句尾的「for 6 turns」管前面所有的。 */
function readList(list, groups, targets, side, reader) {
  if (TWICE.test(list)) return [1, 2].flatMap(() => readList(list.replace(TWICE, ''), groups, targets, side, reader));
  const put = (text) => ` ⟦${groups.push(text) - 1}⟧`;
  const marked = list.replace(OWN_USES, (_, uses) => put(`${uses} times`)).replace(OWN_TIME, (_, time) => put(time.replace(' to ', '-')));
  const [, words = marked, lasting, marks = ''] = LAST_TIME.exec(marked) ?? [];
  const effects = readItems(statusItems(words + marks, groups), groups, targets, side, reader);
  if (!lasting) return effects;
  const { turns, seconds } = readDetails([lasting.replace(' to ', '-')]);
  return effects.map((effect) => (effect.type === 'status' && !isTimed(effect) ? { ...effect, ...compact({ turns, seconds }) } : effect));
}

function readItems(items, groups, targets, side, reader) {
  const effects = [];
  if (side === 'good' && !targets.some(isOnFoe)) reader.served = targets;
  for (const item of items) {
    const bare = withoutGroups(item);
    const random = /^(?:(\d+)|an?|one)? ?random (buff|debuff)(?: effect)?s?\b/i.exec(bare);
    if (random) {
      effects.push(...each(targets, () => compact({ type: 'randomStatus', side: /^buff/i.test(random[2]) ? 'good' : 'bad', count: Number(random[1] ?? 1) })));
      continue;
    }
    const { name, value, isRange } = readName(item);
    const kind = name.toLowerCase();
    if (/^(?:charge bar|charged)(?: \+)?$/.test(kind)) {
      const notes = groupsIn(item, groups);
      const percent = value ?? (isRange ? undefined : readDetails(notes).value);
      // 「Charged」和「Charge Bar」不一样：不受奥义槽上升量影响。
      const exact = kind.startsWith('charged') || notes.some((note) => /unaffected by charge bar/i.test(note)) || undefined;
      if (percent !== undefined) effects.push(...each(targets, () => compact({ type: 'charge', amount: percent, exact })));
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
const TAIL_TARGET = new RegExp(`\\s(?:on|to|from) ((?:a|the|all|random|another|an|other|caster|self|MC|one|two|\\d|main|sub|foes?|${EL})\\b[^,;:]*?)$`, 'i');
/** 时间写在对象后面的：「on all Earth foes for 1 to 2 turns」。 */
const LATE_TIME = new RegExp(`( (?:on|to) [\\w ]+?)( for ${TIME})$`, 'i');
/** 强度不固定：「gain TA Up based on number of foe's debuffs」。冒号后面的是状态的说明，不算。 */
const VARIES = /(?<!:[^:⟦,;]*),? ((?:based|depending) on [^,;:⟦]+?)(?=(?: ⟦\d+⟧)*(?: on (?:all|an?|the|random|\w+ foes?)\b| to |,| and |$))/i;
/** 「Revitalize (…) or 10% charge bar (…)」是一种状态：HP 满了的时候改成涨奥义槽。 */
const REVITALIZE = /(\bRevitalize(?: ⟦\d+⟧)*),? or \d+% charge bar(?: if HP is full)?/g;
/** 「randomly inflict A, B, or C」「A, B, or C at random」 */
const RANDOMLY = /\brandomly (?=gains?|inflicts?|grants?)| at random\b/gi;
/** 「Also inflict ATK Down and DEF Down on all foes: 10% Fire ATK Down (…), …」：冒号后面才是数值。 */
const SUMMED_UP = /^((?:also )?(?:inflicts?|gains?|grants?)) [^⟦:]*? on (all foes|a foe): (?=.*⟦)(.+)$/i;

/** 最后一项的括号管前面几项：「inflict A, B, or C (Base Accuracy: 100%, Duration: 180 seconds)」。 */
function shareLast(effects) {
  const { turns, seconds, rate } = effects.at(-1);
  return effects.map((effect) => (effect.type !== 'status' || isTimed(effect) || effect.rate !== undefined ? effect : { ...effect, ...compact({ turns, seconds, rate }) }));
}

/** 一句「获得、附加」。「A、B 或 C」只发生一种：写明随机的，和附加弱体的，随机挑一种；其余的说不准是哪一种，不猜。 */
function readGain(sentence, groups, reader) {
  const words = sentence.replace(REVITALIZE, '$1').replace(SUMMED_UP, '$1 $3 on $2');
  const [, varies] = VARIES.exec(words) ?? [];
  const plain = words.replace(VARIES, '').replace(RANDOMLY, '');
  const unread = [{ type: 'note', text: unfold(sentence, groups) }];
  // 「Gain Charged +4% for each 1% absorbed」：有多少说不准。
  if (/\bfor (?:each|every) /i.test(withoutGroups(plain))) return unread;
  const effects = readGained(plain, groups, reader);
  if (!effects) return null;
  if (/ or (?=[A-Z+\d])/.test(plain)) {
    const isRandom = plain.length < words.replace(VARIES, '').length || /\binflicts?\b/i.test(plain);
    const isSure = effects.every(({ type, status }) => type === 'status' && !/ on /.test(status));
    return isRandom && !varies && isSure ? [{ type: 'oneOf', effects: shareLast(effects) }] : unread;
  }
  return varies && effects.some(({ type }) => type === 'status') ? [...effects, { type: 'note', text: `强度会变（${unfold(varies, groups)}）` }] : effects;
}

/** 写明了会是哪几种的：「gain one of the following buffs: A; B and C; or D」「Inflict 2 random debuffs (Randomly inflicts 2 of: A, B, C)」。 */
const CHOICES = /^(?:(.*?\b(?:gains?|inflicts?|grants?)) one of (?:the following|\w+) (?:de)?buffs|randomly (?:inflicts?|gains?|grants?) \d+ of|(?:possible|random) (?:de)?buffs): (.+)$/i;

/** @returns {boolean} 是不是这种话。没写是谁获得的，说的是前面那句「随机几个」，换掉它。 */
function readChoices(sentence, groups, reader, into) {
  const [, start, list] = CHOICES.exec(sentence) ?? [];
  const random = lastOf(into, ({ type }) => type === 'randomStatus');
  if (!list || (!start && !random)) return false;
  const lines = list.includes(';') ? list.split(/;\s*(?:or\s+)?/) : listItems(list);
  const isAll = /^all effects activate\b/i.test(lines.at(-1)) && lines.pop();
  const verb = start?.replace(/\brandomly /i, '') ?? (random.side === 'bad' ? 'inflict' : 'gain');
  const options = lines.map((line) => readGained(`${verb} ${line}`, groups, reader) ?? []);
  if (options.some((effects) => effects.length === 0 || effects.some(({ type }) => type === 'note'))) return false;
  const own = start ? {} : compact({ target: random.target, among: random.among });
  const effects = shareLast(options.map((each) => each.map((effect) => ({ ...effect, ...own }))).map((each) => (each.length === 1 ? each[0] : { type: 'group', effects: each })));
  const choice = compact({ type: 'oneOf', count: !start && random.count > 1 ? random.count : undefined, effects });
  if (start) into.push(choice);
  else into.splice(into.indexOf(random), 1, choice);
  if (isAll) into.push({ type: 'note', text: '偶尔几种一起发生' });
  return true;
}

function readGained(sentence, groups, reader) {
  const match = /^(.*?)\b(?:also |then |now |instantly |can )*(self-inflicts?|gains?|inflicts?|grants?|applies|apply) (?:also )?(.+)$/i.exec(sentence);
  if (!match) return null;
  let [, subject, verb, rest] = match;
  rest = rest.replace(LATE_TIME, (_, where, time) => time.replace(' to ', '-') + where);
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
    const [, who, items] = /^((?:(?:caster|MC) and )?(?:caster|MC|(?:all|an?|another|other|the|targeted) (?:[\w-]+ ){0,3}?all(?:y|ies)|(?:a|all) foes?|foes)(?: and (?:caster|MC))?) (?=[A-Z+\d])(.+)$/i.exec(rest) ?? [];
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
    // 「other skills」：不算正在用的这一个。
    const others = /\bother (?:\w+ )?skills?$/i.test(text) || undefined;
    if (targets) return each(targets.length > 0 ? targets : [{ target: 'self' }], () => compact({ kind: kind && SKILL_KINDS[kind.toLowerCase()], others }));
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
    reader.served = targets.length > 0 ? targets : [{ target: 'self' }];
    // 没写百分比的回复都会回到上限。
    return [...each(reader.served, () => compact({ type: 'heal', ...amount, ...(!drain && !amount.percent && { amount: healCap ?? 1000, cap: undefined }) })), ...extra];
  }],
  [/^(?:also |now )?removes? (all|an?|\d+)(?: removable)? (debuff|buff)(?: effect)?s?(?: ⟦\d+⟧)*(?: (?:from|on|to) (.+))?$/i, ([, count, kind, who = ''], groups, reader) => {
    const isBuff = /^buff/i.test(kind);
    const targets = readTarget(withoutGroups(who), reader);
    if (!targets) return null;
    const amount = /all/i.test(count) ? ALL : Number(count) || 1;
    // 「Restore 20% of all allies' HP and remove 1 debuff」：没写是谁的，就是前面回复、强化的那些人；消除强化的是前面打的那些敌人。
    const meant = isBuff ? [{ target: reader.aim ?? 'foe' }] : (reader.served ?? [{ target: 'self' }]);
    return each(targets.length > 0 ? targets : meant, () => ({ type: isBuff ? 'dispel' : 'cleanse', count: amount }));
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
  [/^(?!next\b)(.*?)activates? (?:twice|(\d+) times)$/i, ([, who, count = '2']) => (who.trim() === '' || /skill|effect/i.test(who) ? [{ type: 'encore', times: Number(count) - 1 }] : null)],

  /* CT、模式槽 */
  [/^(?:also )?fills? (\d+)( filled)? charge diamonds?(?: on (?:a|the|all) foes?)?$/i, ([, count]) => [{ type: 'ct', target: 'foe', amount: Number(count) }]],
  [/^(?:clear|remove) (?:a|the) foe's charge diamonds$/i, () => [{ type: 'ct', target: 'foe', amount: -ALL }]],
  [/^(?:also )?inflicts? (?:(\d+)% )?Mode Bar Cut\b.*$/i, ([, percent]) => [compact({ type: 'modeCut', target: 'foe', amount: percent && Number(percent) })]],

  /* 等级 */
  [/^(?:also )?raises? (.+?) lvl by (\d+)((?: ⟦\d+⟧)*) and ([A-Z].+?) lvl by (\d+)((?: ⟦\d+⟧)*)$/, ([, first, a, notes, second, b, marks], groups, reader) => {
    const owner = /^(.+?(?:'s|s') )(?=[A-Z])/.exec(first)?.[1] ?? '';
    const [one, two] = [readLevel(first + notes, Number(a), groups, reader), readLevel(owner + second + marks, Number(b), groups, reader)];
    return one && two && [...one, ...two];
  }],
  [/^(?:also )?raises? (.+?)(?: lvl| level)? by (\d+)(?:-(\d+))?((?: ⟦\d+⟧)*)(?: on (.+?))?$/i, ([, what, low, high, marks, who = ''], groups, reader) => readLevel(what + marks, Number(high ?? low), groups, reader, readTarget(withoutGroups(who), reader))],
  [/^(?:also )?lowers? (.+?)(?: lvl)? by (\d+)(?: ⟦\d+⟧)*$/i, ([, what, count], groups, reader) => readLevel(what, -Number(count), groups, reader)],
  [/^(?:also )?(?:reset|end)s? ([A-Z].*?)(?: lvl)?(?: ⟦\d+⟧)*$/, ([, what], groups, reader) => [{ type: 'remove', target: 'self', status: note(what, groups, reader) }]],
  [/^(?:also )?(?:consumes?|uses?) (all|\d+) ([A-Z].*?)(?: (?:on|from) ((?:all|other|another|an?) .+))?$/i, ([, count, what, who = ''], groups, reader) => {
    const targets = readTarget(withoutGroups(who), reader);
    if (!targets || /^of charge bar/i.test(what)) return null;
    return each(targets.length > 0 ? targets : [{ target: 'self' }], () => ({ type: 'spend', status: note(what, groups, reader), count: /all/i.test(count) ? ALL : Number(count) }));
  }],

  [/^(?:also )?creates? (\d+) (green|blue) potions?$/i, ([, count, kind]) => [{ type: 'potion', kind: kind.toLowerCase(), count: Number(count) }]],
  [/^(?:also )?(?:materializes?|deploys?|replenish(?:es)?|refills?|creates?|loads?|adds?|draws?|prepares?|obtains?|receives?|stocks?) ((?:\d+|an?) [A-Z].*)$/i, ([, items], groups, reader) => readList(items.replace(/^an? /i, '1 '), groups, [{ target: 'self' }], 'good', reader)],
  [/^(?:also )?(?:replenish(?:es)?|refills?) ([A-Z].*?) by (\d+)$/, ([, what, count], groups, reader) => readLevel(what, Number(count), groups, reader)],
  [/^([A-Z].*?) lowers by (\d+)$/, ([, what, count], groups, reader) => readLevel(what, -Number(count), groups, reader)],

  /* 代价 */
  [/^(?:also )?(?:consumes?|uses?|sacrifices?) (?:up to )?(\d+)% of (?:caster's |the )?(?:(current|max) )?(HP|charge bar)$/i, ([, percent, kind, what]) => (/hp/i.test(what) ? [{ type: 'damage', target: 'self', [/max/i.test(kind ?? '') ? 'maxHp' : 'currentHp']: Number(percent) }] : [{ type: 'charge', target: 'self', amount: -Number(percent) }])],
  [/^consumes? all of (?:caster's )?charge bar$/i, () => [{ type: 'charge', target: 'self', amount: -ALL * 10 }]],

  /* 延长 */
  [/^(?:also )?extends? (?:the )?(?:(.+?)(?:'s?)? )??(?:(buff|debuff|effect) )?durations? by (\d+) turns?$/i, ([, who = '', kind, turns], groups, reader) => {
    const isBad = /debuff/i.test(kind);
    const targets = kind && /buff/i.test(kind) ? readTarget(withoutGroups(who).replace(/'$/, ''), reader) : null;
    if (targets) return each(targets.length > 0 ? targets : [{ target: isBad ? (reader.aim ?? 'foe') : 'self' }], () => ({ type: 'extend', turns: Number(turns), side: isBad ? 'bad' : 'good' }));
    if (!who) return null;
    // 「Extend all allies' Supreme Wings duration」
    const [, owner = '', owned = who] = /^(.+?)(?:'s|(?<=s)') (?=[A-Z])(.+)$/.exec(who) ?? [];
    const owners = owner && readTarget(withoutGroups(owner), reader);
    return listItems(owners?.length > 0 ? owned : who).flatMap((name) => each(owners?.length > 0 ? owners : [{ target: 'self' }], () => ({ type: 'extend', turns: Number(turns), status: note(name, groups, reader) })));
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

const CLAUSE = /(?<=^[^:]*\bDMG to (?:a|all|random) foes?\b[^:]*) \/ (?=\D)| to (?=(?:gain|deal|activate|inflict|raise|end cooldown|also gain)\b)|,? (?:and|then) (?=(?:also |immediately |instantly )*(?:removes?|gains?|inflicts?|grants?|raises?|lowers?|restores?|ends? cooldown|extends?|instantly|activates?|deals?|performs?|\d+-turn cut|consumes?|resets?|provides?)\b)|, (?=(?:removes?|gains?|inflicts?|grants?|raises?|restores?|ends? cooldown|activates?) )/i;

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
  [/^uses CA even when CAs? (?:are|is) set to Hold$/i, 'forced'],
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
/** 每用一次多打一下：「Hit number increases upon each cast (Max: 5 hits)」。 */
const EACH_CAST = /^(?:hit number|number of hits) increase[sd]? (?:upon|with) each (?:cast|activation)(?: ⟦\d+⟧)*$/i;
/** 纹章最多 5 个，说明里常常省略。 */
const CRESTS = 5;

/** 威力看什么增加。 */
function growthOf(name, groups, reader) {
  if (/^debuffs?$/i.test(name)) return { count: 'debuffs' };
  if (/^buffs?$/i.test(name)) return { count: 'buffs' };
  if (!/^[A-Z]/.test(name) || / and /.test(name)) return null;
  const { element } = asStatus(name);
  return compact({ status: note(name, groups, reader), element });
}

function grow(sentence, groups, effects, reader) {
  const target = lastOf(effects, isDamage);
  const [, foe, name = ''] = GROW.exec(sentence) ?? [];
  const by = EACH_CAST.test(sentence) && reader.role !== 'ca' ? { count: 'casts' } : growthOf(name, groups, reader);
  if (!target || !by) return false;
  const [, most = by.status === 'crest' ? CRESTS : undefined, unit = ''] = /Max: (\d+)(?: (hits?|times?))?/i.exec(groupsIn(sentence, groups).join('; ')) ?? [];
  const isHits = /^hit/i.test(unit) || (unit === '' && /^(?:hit number|number of hits|increase number of hits)/i.test(sentence));
  if (most === undefined || (unit === '' && !isHits)) return false;
  target.grow = compact({ ...by, foe: foe ? true : undefined, [isHits ? 'hits' : 'times']: Number(most) });
  return true;
}

/** 只是补充、不影响模拟结果的说明。 @type {[RegExp, string][]} */
const REMARKS = [
  [/^does(?:n't| not) work for Plain DMG$/i, '对无属性伤害没用'],
  [/^skills with options will not be cast in Full Auto$/i, 'Full Auto 不会用需要选择的技能'],
];

/** 认得、但没有模拟的说明，翻译出来；{1} 是第一个括号里的内容，空的照原文写。 @type {[RegExp, string][]} */
const SKIPPED = [
  [/^(?:hit number|number of hits|DMG|number of activations) increase[sd]? (?:upon|with) each (?:cast|activation)$/i, '每次使用威力都会提升'],
  [/^(?:boost|boosts) to (?:\w+ )?specs based on number of casts$/i, '用的次数越多效果越强'],
  [/^(?:DMG|damage|hit number|number of (?:hits|activations)|(?:CA |skill )?specs|charge bar|healing|boost to [\w ]+?|effects?|additional effects?|bonus effects?|(?:de)?buffs?|increase number of hits)\b.*\b(?:var(?:y|ies)|increase[sd]?|changes?|boosted|enhanced|based on|for each)\b.*$/i, ''],
  [/^(?:swap|switch|switches|change|changes) (?:in)?to (.+?)(?: (?:form|mode|stance))?$/i, '切换到「{1}」'],
  [/^next use of either linked skill activates both$/i, '下次用其中一个技能时两个都发动'],
  [/^ends upon taking DMG(?: (\d+) times?)?$/i, '受到伤害后消失'],
  [/^gains? \w+ element qualities\b.*$/i, ''],
  [/^.+ does(?:n't| not) reset when .+$/i, ''],
  [/^can(?:'t|not) be reactivated$/i, '一场只发动一次'],
  [/^can recast (?:once|twice) each turn it is cast$/i, '用过的回合可以再用'],
  [/^only substitutes for a selected ally$/i, '只替选定的队友挡'],
  [/^will be knocked out when effect ends$/i, '效果结束时倒下'],
  [/^ends upon recast$/i, '再次使用时结束'],
  [/^(?:copy|replicate) (?:caster's or )?an ally's skill$/i, '复制队友的技能'],
  [/^can only be used (?:when|if|while) .*$/i, ''],
  [/^requires .*$/i, ''],
];

/* ---------- 强化段落 ---------- */

const lastOf = (effects, test) => effects.findLast(test);
const isDamage = ({ type }) => type === 'damage';
/** 连里面的一起摊开。 */
const flat = (effects) => effects.flatMap((effect) => (effect.effects ? [effect, ...flat(effect.effects)] : [effect]));
/** 「Now affects all allies」说的是给人好处的这几种，不包括代价和技能间隔。 */
const isGift = ({ type, amount }) => ['status', 'randomStatus', 'heal', 'cleanse', 'extend'].includes(type) || (type === 'charge' && amount > 0);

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
  [/^(?:Hit number|Number of hits|increase number of hits)(?: further)? (?:is )?(?:increase[sd] )?to (\d+)/i, ([, hits], groups, effects) => {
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
  [/^([A-Z].+?) base accuracy(?: is)? increased to (\d+)%(?: and strength increased)?$/, ([, name, rate], groups, effects) => {
    const read = readStatus(name, groups, 'bad')?.effect;
    const same = read && effects.find(({ type, status }) => type === 'status' && status === read.status);
    if (same) Object.assign(same, read, { rate: Number(rate) });
    return Boolean(same);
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
  [/^Now (restores? .+)$/i, ([, words], groups, effects, reader) => {
    const [healed] = readClause(words, groups, reader) ?? [];
    const before = lastOf(effects, ({ type }) => type === 'heal');
    if (!before || healed?.type !== 'heal') return false;
    effects[effects.indexOf(before)] = healed;
    return true;
  }],
  [/^(?:Now |Also )*(?:targets|affects|hits|deals DMG to) (.+)$/i, ([, who], groups, effects, reader) => {
    const [to] = readTarget(withoutGroups(who), reader) ?? [];
    if (!to) return false;
    // 「Buff increased to … and now affects all allies」说的只是前半句那些。
    const meant = reader.touched?.size > 0 ? [...reader.touched] : effects;
    const hits = meant.filter((effect) => (isOnFoe(to) ? effect.target === 'foe' : ['self', 'ally', 'party'].includes(effect.target) && isGift(effect)));
    for (const effect of hits) Object.assign(effect, to);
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
  /* 写在括号里、说前面那个状态的 */
  [/^excludes 1-turn buffs$/i, (match, groups, effects) => {
    const target = lastOf(effects, ({ type }) => type === 'extend');
    if (target) target.longOnly = true;
    return Boolean(target);
  }],
  [/^counter attacks grant (\d+)% charge bar per hit$/i, ([, gain], groups, effects) => {
    const target = lastOf(flat(effects), ({ status }) => status === 'counter');
    if (target) target.gain = Number(gain);
    return Boolean(target);
  }],
  [/^will be knocked out when effect ends$/i, (match, groups, effects, { own }) => {
    const target = lastOf(flat(effects), ({ type, status, turns }) => type === 'status' && own[status] && turns);
    if (!target) return false;
    const { flags = [], ...kind } = own[target.status];
    own[target.status] = { ...kind, flags: [...new Set([...flags, 'doomed'])] };
    return true;
  }],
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
      // 新的写了多久，就不能再留着原来的时间：一个按回合、一个按秒时会两个都在。
      if (isTimed(effect)) for (const key of ['turns', 'seconds']) delete same[key];
      Object.assign(same, effect, { target: same.target });
      reader.touched?.add(same);
      continue;
    }
    const side = sideOf(effect.status, reader);
    const base = before.find(isSame);
    const { target = side === 'bad' ? (reader.aim ?? 'foe') : 'self', among } = base ?? before.find(({ type, status }) => type === 'status' && effect.type === 'status' && sideOf(status, reader) === side) ?? {};
    // 只写了数值的，持续多久、成功率照原来那个。
    const { turns, seconds, uses, rate } = (effect.type === 'status' && base) || {};
    const added = compact({ uses, rate, ...(!isTimed(effect) && { turns, seconds }), ...effect, target, among });
    effects.push(added);
    reader.touched?.add(added);
    if (effect.type === 'status') reader.placed.set(effect.status, [compact({ target, among })]);
  }
  return true;
}

/* ---------- 一整段 ---------- */

/** 开始读一段说明。 @param {Partial<Reader>} context @returns {Reader} */
export const createReader = (context) => ({ ...context, own: {}, marks: new Set(), placed: new Map(), cost: {}, usage: { needs: [], reuse: [] } });

/** 「When Stun reaches 100, inflict …」：条件后面用的是逗号。 */
const COMMA_HEAD = /^((?:when|while|if|upon|once)\b[^:,]*), (?=(?:(?:all (?:[\w-]+ )?allies|ally|caster) )?(?:also |instantly )*(?:gains?|inflicts?|grants?|restores?|deals?|raises?|ends?|\d+-turn cut)\b)/i;
const LEVEL_HEAD = /^(?:At (?:level|lvl) (\d+)|(?:Additional effects? )?(?:at|after) \d★|After clearing [^:]+): ?(.*)$/i;

/**
 * @param {string} text 整理过的文字，可以是括号里的一段
 * @param {Reader} reader
 * @param {object[]} [effects] 已经读到的效果，强化段落会改动它们
 */
export function readLine(text, reader, effects = []) {
  const { line, groups } = fold(text);
  /** 括号里「条件: 一句。再一句。」的后几句也属于这个条件。group 收着这个条件里的效果，有了才放进去。 */
  let open = null;
  for (const raw of sentences(line)) {
    if (/^(?:⟦\d+⟧\s*)+$/.test(raw)) {
      for (const inside of groupsIn(raw, groups)) readUnder(open, effects, reader, (into) => readAside(inside, reader, into));
      continue;
    }
    const sentence = (LEVEL_HEAD.exec(raw)?.[2] ?? raw).replace(/^\d+: /, '').replace(COMMA_HEAD, '$1: ');
    if (sentence === '') continue;
    const [, head, body = sentence] = CONDITION_HEAD.exec(sentence) ?? [];
    if (head) open = { when: readCondition(head, reader), group: null };
    readUnder(open, effects, reader, (into) => readWidened(body, groups, reader, into));
    if (!reader.isAside) open = null;
  }
  return effects;
}

/**
 * 读某个条件里的一句，读到的收进这个条件的一组里；没有条件时直接放进 effects。
 * @param {{when: object, group: object|null}|null} open
 * @param {(into: object[]) => void} read
 */
function readUnder(open, effects, reader, read) {
  if (!open) {
    read(effects);
    return;
  }
  const { when } = open;
  const group = open.group ?? { type: 'group', when, effects: [] };
  const before = { when: reader.when, outer: reader.outer };
  Object.assign(reader, { when, outer: effects });
  read(group.effects);
  Object.assign(reader, before);

  // 「满足条件时再发动一次」说的是前面的全部效果，不是这一组里的。
  const isEncore = ({ type }) => type === 'encore';
  const encores = group.effects.filter(isEncore);
  group.effects = group.effects.filter((effect) => !isEncore(effect));
  if (group.effects.length > 0 && !open.group) {
    effects.push(...(when.targetHpBelow === undefined ? [group] : eachWith(when, group.effects)));
    // 「某个队员 HP 低于几成时」要一个一个看，不能写在一组上。
    open.group = when.targetHpBelow === undefined ? group : null;
  }
  // 「At 10 Holy Light: Activates twice」：攒够两次的量就连放两次，引擎按 cost 算。
  if (!reader.cost.status || reader.cost.status !== when.status) effects.push(...encores.map((encore) => ({ ...encore, when })));
}
const eachWith = (when, effects) => effects.map((effect) => ({ ...effect, when: { ...effect.when, ...when } }));

/** 条件、时机里的「Also affects all allies」：给自己的效果，其他人也有一份。 */
function readWidened(body, groups, reader, into) {
  const [, who] = /^(?:also |now )*affects (.+)$/i.exec(body) ?? [];
  const more = who && reader.outer && widen(who, reader.outer, reader);
  if (more) into.push(...more);
  else readPart(body, groups, reader, into);
}

/** 其实是两句的：「Buff increased to 30% DEF Up and now affects all allies」「Consumes 6 Lifesap … to increase number of hits to 13」。 */
const TWO_IN_ONE = / and (?=now (?:affects|targets|hits|deals)\b|(?:DMG|Hit|Healing) (?:cap|number) (?:is )?increased to\b)| to (?=increase number of hits to \d)/i;
/** 句尾不影响作用的话。技能名里也有「Flowing Moment」这样的词，所以分大小写。 */
const LOOSE_TAIL = /(?: instead(?: of (?:(?! to )[^,;:])+)?| regardless of [^,;:]+| (?:granting|reducing|caused by) [^,;:]+| for (?!up\b|remaining\b)[a-z]+ing [A-Z][\w ]+)(?=(?: ⟦\d+⟧)*$)/;
/** 奥义不用奥义槽，靠消耗自己的状态：「Consumes 10 Mystic Vortex lvls instead of charge bar to activate」。 */
const PAID_BY = /^consumes? (?:(\d+) )?([A-Z].*?)(?: lvls?)?(?: instead of charge bar)? to activate$/i;

/** 一句话。 */
function readPart(written, groups, reader, into) {
  const [, count = '1', paid] = (reader.role === 'ca' && PAID_BY.exec(withoutGroups(written))) || [];
  if (paid) {
    Object.assign(reader.cost, { ...asStatus(paid), count: Number(count) });
    note(paid, groups, reader);
    return;
  }
  const parts = written.split(TWO_IN_ONE);
  if (parts.length > 1) {
    reader.touched = new Set();
    for (const part of parts) readPart(part, groups, reader, into);
    reader.touched = undefined;
    return;
  }
  const [cut = ''] = LOOSE_TAIL.exec(written) ?? [];
  const before = into.length;
  readSentence(written.replace(cut, ''), groups, reader, into);
  // 没有模拟的照原文显示，去掉的句尾补回去。
  const last = into.at(-1);
  if (cut && into.length > before && last.type === 'note') last.text += unfold(cut, groups);
}

/** 附注、说明、对前面效果的改动，或者新的效果。 */
function readSentence(sentence, groups, reader, into) {
  const words = withoutGroups(sentence);
  const mark = MARKS.find(([pattern]) => pattern.test(words));
  if (mark) {
    if (mark[1]) reader.marks.add(mark[1]);
    return;
  }
  if (readUsage(words, reader) || fade(words, reader, into) || readChoices(sentence, groups, reader, into)) return;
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
  const { when, outer } = reader;
  // 条件里说伤害变高的，写进条件外面那个伤害里。
  if (readTimed(sentence, groups, reader, into) || change(sentence, groups, into, reader) || (when && vary(when, sentence, groups, outer, reader)) || grow(sentence, groups, into, reader)) return;
  const [, body, tail] = /^(?:\d+% )?boost to/i.test(sentence) ? (CONDITION_TAIL.exec(sentence) ?? []) : [];
  if (tail && vary(readCondition(tail, reader), body, groups, into, reader)) return;
  into.push(...(readRemark(sentence, groups) ?? readStatement(sentence, groups, reader)));
}

/** 什么时候才能用、能再用几次、算作哪一类：说的是这个技能怎么用，不是效果。 @returns {boolean} 是不是这种话 */
function readUsage(words, reader) {
  const { usage, marks, when } = reader;
  const [, need, once] = /^(?:can only be used (?:when|if|while)|requires) (.+?)( \/ can't recast)?$/i.exec(words) ?? [];
  if (need) {
    if (once) marks.add('once');
    const needs = readNeeds(need, reader);
    usage.needs.push(...(needs ?? []));
    return needs !== null;
  }
  const [, times] = /^can recast (once|twice) each turn it is cast$/i.exec(words) ?? [];
  if (times && when?.text === undefined) {
    usage.reuse.push(compact({ when, times: /twice/i.test(times) ? 2 : 1 }));
    return true;
  }
  const [, kind] = /^counts as an? (healing|buff|debuff|damage|DMG) skill(?: when cast)?$/i.exec(words) ?? [];
  if (kind) usage.kind = SKILL_KINDS[kind.toLowerCase()];
  return Boolean(kind);
}

/** 受到伤害就消失：「Performance effect ends upon taking DMG」「(Ends upon taking DMG 3 times.)」。写进前面附加的那个状态。 */
function fade(words, { outer = [] }, into) {
  const [all, name, times = '1'] = /^(?:(.+?)(?: effects?)?(?: now)? )?ends? upon taking DMG(?: (\d+) times?)?$/i.exec(words) ?? [];
  if (!all) return false;
  const given = flat([...outer, ...into]).filter((effect) => effect.type === 'status' && !isOnFoe(effect));
  // 没写名字、前面又已经写过的，说的就是那一个。
  if (!name && given.some(({ fragile }) => fragile)) return true;
  const meant = name ? given.filter(({ status }) => status === asStatus(name).status) : given.slice(-1);
  for (const effect of meant) effect.fragile = Number(times);
  return meant.length > 0;
}

/** 看得懂、真的会发生什么的效果。 */
const isReal = ({ type }) => type !== 'note' && type !== 'remark';

/** 时机、前提写在句尾的。看不懂时机的照原文留着，不当场生效。 @returns {boolean} 有没有处理 */
function readTimed(sentence, groups, reader, into) {
  const timed = /^(?:\d+% )?boost to/i.test(sentence) ? null : splitOccasion(sentence, reader, groups);
  if (!timed) return false;
  const { body, when, isEnd } = timed;
  if (!when && !isEnd) {
    readPart(body, groups, reader, into);
    return true;
  }
  if (when && vary(when, body, groups, into, reader)) return true;
  const effects = [];
  const { outer = [] } = reader;
  const before = { when: reader.when, outer: reader.outer };
  Object.assign(reader, { when, outer: [...outer, ...into] });
  readWidened(body, groups, reader, effects);
  Object.assign(reader, before);
  // 写不出数值的伤害，留到回合结束时也没法打。
  const isWhole = effects.every((effect) => isReal(effect) && (effect.type !== 'damage' || effect.multiplier || effect.size || effect.amount));
  if (isEnd ? effects.length > 0 && isWhole : effects.some(isReal)) {
    into.push(...(isEnd ? [{ type: 'repeat', turns: 1, effects }] : when.targetHpBelow === undefined ? [{ type: 'group', when, effects }] : eachWith(when, effects)));
  } else into.push(...(readRemark(sentence, groups) ?? [{ type: 'note', text: unfold(sentence, groups) }]));
  return true;
}

/** 有条件时伤害变高：「When a foe has Foxflame: Hit number doubles」。写进伤害的 variants，后面的优先。 */
function vary(when, body, groups, effects, reader) {
  const base = lastOf(effects, isDamage);
  if (!base || when.text !== undefined || !/^(?:DMG|Damage|Hit number|Number of hits|increase number of hits|Changes to|Becomes|(?:\d+% )?boost to)\b/i.test(body)) return false;
  const { variants = [], ...plain } = base;
  const copy = { ...plain };
  if (!change(body, groups, [copy], reader)) return false;
  const { type: _, target: __, ...changed } = copy;
  const differs = Object.entries(changed).filter(([key, value]) => value !== base[key]);
  if (differs.length === 0) return false;
  base.variants = [...variants, { when, ...Object.fromEntries(differs) }];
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

/** 附注，或者认得但没有模拟的说明；都不是时返回 null。 */
function readRemark(sentence, groups) {
  const words = withoutGroups(sentence);
  const [remark] = REMARKS.filter(([pattern]) => pattern.test(words));
  if (remark) return [{ type: 'remark', text: remark[1] }];
  const [pattern, zh] = SKIPPED.find(([each]) => each.test(words)) ?? [];
  return pattern ? [{ type: 'note', text: zh ? zh.replace('{1}', pattern.exec(words)[1]) : unfold(sentence, groups) }] : null;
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
    const both = (key) => (base[key] || reading[key]) && [...(base[key] ?? []), ...(reading[key] ?? [])];
    read.push(compact({ ...base, ...version, cost: reading.cost ?? base.cost, needs: both('needs'), text: `${base.text} ${version.text}`, effects: [...base.effects, ...reading.effects], own: { ...base.own, ...reading.own }, marks: new Set([...base.marks, ...reading.marks]) }));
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
  const reader = createReader({ ...context, title: context.index && context.skills?.[context.index - 1] });
  const effects = readLine(isTidy ? text : tidy(text), reader);
  const { own, marks, cost, usage } = reader;
  const listed = (items) => (items.length > 0 ? items : undefined);
  return { effects, own, marks, ...compact({ cost: cost.status && cost, needs: listed(usage.needs), reuse: listed(usage.reuse), kind: usage.kind }) };
}
