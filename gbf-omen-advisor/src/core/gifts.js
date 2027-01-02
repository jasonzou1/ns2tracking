/**
 * 一个技能（或召唤石）用出来，会给我方什么。
 *
 * 说明文字写着给谁、给什么；技能详情里另有一份清单，写着状态的编号和持续几回合，和身上的状态是同一套编号，
 * 有没有、是不是同一种，一比就知道。两份要对起来用：清单里的哪一条，是说明里的哪一句。
 * 主角自己选的技能、召唤石没有清单，只能比种类和名字。看不懂的句子原样留着，不当作没有。
 */
import { isGuard, kindsIn } from './buff-kinds.js';
import { readProtection } from './protection.js';
import { ANYONE } from './skill-notes.js';
import { chainGaugeIn, chargeIn, clausesOf, mentionsExtraAttack, mentionsHeal, multiAttackIn } from './skill-parser.js';
import { digitizeKanji, nameKey, normalizeText } from './text.js';

/**
 * @typedef {object} Gift 一样东西
 * @property {'status'|'charge'|'chain'|'heal'|'clear'|'ready'|'cool'|'extend'} type
 *   状态 / 奥义槽 / FC 槽 / 回复 HP / 清弱体 / 其他技能立即可用 / 缩短冷却 / 延长强化
 * @property {import('./skill-parser.js').Reach} reach 给谁
 * @property {number} element   只给这个属性的人，0 是不限
 * @property {number} amount    奥义槽、FC 槽涨多少，缩短、延长几回合；再攻击一共出手几次；减伤百分之几。没有数值的是 0
 * @property {boolean} isSure   说得准；带条件、不知道满不满足的是 false
 *
 * 下面的只有状态才有：
 * @property {string} id        编号，不知道是空的
 * @property {string} name      专有的状态叫什么，普通的增益、不知道名字的是空的
 * @property {boolean} isSpecial 某个角色专有的状态
 * @property {string[]} kinds   有哪些作用，见 buff-kinds.js；认不出来是空的
 * @property {string} text      原文，什么都认不出来时用它代替名字
 * @property {number|null} turns 持续几回合；用掉为止的、不知道的是 null
 * @property {number} max       最多几层，没有层数是 0
 * @property {boolean} isStacking 「累積」：再用一次会往上加
 *
 * @typedef {{gifts: Gift[], unread: string[], attacks: boolean}} Gifts unread 是看不懂的；attacks 是顺带不花回合地打一轮普攻
 */

const ELEMENTS = '火水土風光闇';
const SIMPLIFIED = { 风: '風', 暗: '闇' };
const ENGLISH = ['fire', 'water', 'earth', 'wind', 'light', 'dark'];
const ONLY_FOR = /([火水土風风光闇暗])属性(?:キャラ|角色|队友)|\b(fire|water|earth|wind|light|dark) (?:allies|characters)/i;

/** 「水属性キャラ」是 2，没有限制是 0。 */
function elementFor(clause) {
  const [, word, english] = ONLY_FOR.exec(clause) ?? [];
  if (english) return ENGLISH.indexOf(english.toLowerCase()) + 1;
  return word ? ELEMENTS.indexOf(SIMPLIFIED[word] ?? word) + 1 : 0;
}

/* ---------- 说明文字 ---------- */

/** 专有的状态只写名字：「自分に神気煥発効果」「自分に犬焔を3つ付与(最大3)」「主人公に他化自在」「紅之舞・躍に転じる」。 */
const NAMED = [
  /(?:^|[にはが、])([^にはが、]{2,}?)(?:効果|状態|效果|状态)(?:\([^)]*\))?(?:を?(?:付与|得る|获得))?$/,
  /(?:^|[にはが、])([^にはが、]{2,}?)を(?:\d+(?:つ|個|段階)?)?付与(?:\([^)]*\))?$/,
  /^(?:自分|自身|主人公|味方全体|[火水土風光闇]属性キャラ)に([^\p{Script=Hiragana}]{2,})$/u,
  /^([^にはが、]{2,}?)(?:に転じる|を舞う)$/,
];
/** 「Lvに応じた追加効果」说的不是名字。 */
const NOT_A_NAME = /応じ|追加|ランダム/;
function nameIn(text) {
  const name = NAMED.map((words) => words.exec(text)?.[1]).find(Boolean) ?? '';
  return NOT_A_NAME.test(name) ? '' : name;
}

/** 「◆効果中、火属性攻撃力UP/…」是在说前面那个状态有什么用，不是另外给的。 */
const DESCRIBES = /(?:^|\/)[^/]*?(?:中|期间)(?:[、,は]|に|$)/;

/** 「付与する刻印の種類は自属性によって変化」：解释前面那一句。 */
const EXPLAINS = /種類は|种类/;
/** 只是说明怎么用的句子。 */
const NOT_A_GIFT = /使用(?:可能|不可|でき)|発動(?:可能|後)|元のアビリティに戻る|で解除$|消費|変化して|^\d+ターンの間$|(?:仅|只)能?[^/]*使用|\bcan't be recast|\bone-time use/i;
const CLEAR = /弱体(?:効果)?(?:を)?(?:\d+つ|全て|すべて|全)?(?:回復|解除)|(?:清除|解除|消除)[^/]*弱体|\bremove [^/]*debuff|\bclear\b/i;
const READY = /(?:アビリティ|技能)[^/]{0,4}(?:即時使用可能|立即可用|即时可用)|即座にアビリティ(?:発動|使用)可能/;
const COOL = /(?:アビリティ|技能)[^/]{0,12}(?:間隔|ターン|冷却|CD)[^/]{0,8}(?:短縮|缩短|减少)[^/]{0,4}/;
const EXTEND = /強化効果[^/]{0,4}?\d+ターン延長|强化(?:效果)?[^/]{0,4}?延长\d+回合/;

/** 「2ターン短縮」是 2，没写是 1。 */
const turnsIn = ([words]) => Number(/(\d+)(?:ターン|回合)/.exec(words)?.[1] ?? 1);

/**
 * @typedef {object} Line 说明里给我方的一句
 * @property {string} text
 * @property {import('./skill-parser.js').Reach} reach
 * @property {number} element
 * @property {boolean|null} holds 条件满足没有，说不准是 null
 * @property {string} note        出自哪一段「◆」后面的补充，正文是空的
 * @property {string[]} kinds
 * @property {string} name
 */

/** @returns {Line[]} */
function readLines(rawText, iconType, user) {
  let element = 0;
  return clausesOf(rawText, iconType, user).flatMap(({ clause: text, side, mentioned, holds, note }) => {
    if (!text || EXPLAINS.test(text)) return [];
    if (mentioned) element = elementFor(text);
    const kinds = kindsIn(text);
    // 「敵の全ての攻撃を回避」说的是我方；打完敌人之后没说给谁的增益，是给自己的。
    const isOurs = side !== 'enemy' || isGuard(kinds) || (mentioned === null && kinds.length > 0);
    if (!isOurs) return [];
    return { text, reach: side === 'enemy' ? 'self' : side, element: side === 'enemy' ? 0 : element, holds, note, kinds, name: kinds.length > 0 ? '' : nameIn(text) };
  });
}

/* ---------- 状态以外的 ---------- */

/** 奥义槽、回复之类，一句话里可能有好几样。 @returns {Gift[]} */
function plainGifts({ text, kinds, reach, element, holds }) {
  const gift = (type, amount = 0) => ({ type, reach, element, amount, isSure: holds === true });
  const [charge, chain] = [chargeIn(text), chainGaugeIn(text)];
  return [
    charge > 0 && gift('charge', charge),
    chain > 0 && gift('chain', chain),
    kinds.length === 0 && mentionsHeal(text) && gift('heal'),
    CLEAR.test(text) && gift('clear'),
    READY.test(text) && gift('ready'),
    COOL.test(text) && gift('cool', turnsIn(COOL.exec(text))),
    EXTEND.test(text) && gift('extend', turnsIn(EXTEND.exec(text))),
  ].filter(Boolean);
}

/* ---------- 状态 ---------- */

/** 「リンクアビリティ」，不是增益。 */
const LINK = '1047';
/** 有好几种作用、有层数、驱散不掉的，是某个角色专有的状态，说明里只写它的名字。 */
const isSpecial = ({ details }) => /消去不可|最大(?:Lv)?\d/.test(details[0]) || new Set(details.map((text) => kindsIn(text).join())).size > 1;
/** 「(最大5/消去不可)」「(最大Lv10)」。「最大15000」说的是护盾多厚，不是层数。 */
const maxIn = (text) => Number(/最大(?:Lv)?(\d{1,2})(?!\d)/.exec(text)?.[1] ?? 0);
const isStacking = (text) => text.includes('累積') || text.includes('累积');

/** 刻印按使用者的属性给其中一种，清单里六种都列着。 */
function dropOtherElements(gives, element) {
  const elementOf = ({ details }) => ELEMENTS.indexOf(/^([火水土風光闇])の魔力/.exec(details[0])?.[1] ?? ' ') + 1;
  const kept = gives.filter((item) => elementOf(item) === 0 || elementOf(item) === element);
  return gives.filter((item) => elementOf(item) > 0).length > 1 ? kept : gives;
}

/** 名字后面紧跟着「・」或者别的字，就是另一个更长的名字。 */
const mentions = (text, name) => text.split(name).slice(1).some((rest) => !/^[・\p{Script=Han}\p{Script=Katakana}ー]/u.test(rest));

const sharesKind = (kinds) => (line) => line.kinds.some((kind) => kinds.includes(kind));

/** 清单里的一条对应说明里的哪一句；说明里没提的，是别的形态才给的，不算。 @param {Line[]} free 还没对上的 */
function lineFor(item, kinds, knownName, lines, free) {
  const byKind = lines.find(sharesKind(kinds));
  if (!isSpecial(item)) return byKind;
  const isUnread = (line) => !line.note && line.kinds.length === 0 && !NOT_A_GIFT.test(line.text) && plainGifts(line).length === 0;
  if (knownName) return lines.find(({ name }) => name && nameKey(name) === nameKey(knownName)) ?? lines.find(({ text }) => mentions(text, knownName)) ?? byKind;
  return free.find(({ name, note }) => name && !note) ?? byKind ?? free.find(isUnread);
}

function amountIn(kinds, texts) {
  if (kinds.includes('again')) return texts.map(multiAttackIn).find((times) => times > 0) ?? 0;
  if (kinds.every((kind) => kind === 'cut' || kind === 'elementCut')) return texts.map((text) => readProtection({ name: text, detail: '' })?.percent).find(Boolean) ?? 0;
  return 0;
}

/** 「乱撃効果(1回)」：用掉为止。 */
const UNTIL_USED = /\(\d+(?:回|次)\)/;

/** @param {Line} line @param {{item?: import('./battle-state.js').Gives, name?: string, isSpecial?: boolean, turns?: number|null}} found item 是清单里对应的那一条 @returns {Gift} */
function statusGift(line, { item, name = line.name, isSpecial: special = name !== '', turns = null }) {
  const details = (item?.details ?? []).map(digitizeKanji).join('\n');
  const kinds = item ? kindsIn(details) : line.kinds;
  const words = `${details}\n${line.text}`;
  return {
    type: 'status',
    reach: line.reach,
    element: line.element,
    amount: amountIn(kinds, [line.text, details]),
    isSure: line.holds === true,
    id: item?.id ?? '',
    name,
    isSpecial: special,
    kinds,
    text: line.text,
    // 没有清单时只知道整个技能持续几回合，刻印这种一直都在的不算。
    turns: item ? item.turns : UNTIL_USED.test(line.text) || kinds.includes('crest') ? null : turns,
    max: maxIn(words),
    isStacking: isStacking(words),
  };
}

/** 补充里说的是哪个状态：前面最后提到的那个。 @param {Gift[]} specials */
function ownerOf({ text, note }, specials) {
  const before = note.slice(0, note.indexOf(text));
  const at = ({ name }) => (name ? before.lastIndexOf(name) : -1);
  return specials.toSorted((a, b) => at(b) - at(a))[0];
}

/** 去掉次数、层数。 */
const plainName = (name = '') => normalizeText(name).replace(/\([^)]*\)|Lv\.?\d+/gi, '').trim();

/**
 * @param {{text: string, iconType: number, gives?: import('./battle-state.js').Gives[], turns?: number|null}} skill 技能或召唤石
 * @param {object} [context]
 * @param {import('./skill-notes.js').SkillUser} [context.user] 使用者现在的样子
 * @param {number} [context.element] 使用者的属性
 * @param {import('./status-names.js').StatusNames} [context.names]
 * @returns {Gifts}
 */
export function giftsOf({ text, iconType, gives = [], turns = null }, { user = ANYONE, element = 0, names = {} } = {}) {
  const lines = readLines(text, iconType, user).filter(({ holds }) => holds !== false);
  const free = new Set(lines);

  const statuses = [];
  for (const item of dropOtherElements(gives.filter(({ id }) => id !== LINK), element)) {
    const known = plainName(names[item.id]?.name);
    const line = lineFor(item, kindsIn(item.details.map(digitizeKanji).join('\n')), known, lines, [...free]);
    if (!line) continue;
    free.delete(line);
    const special = isSpecial(item);
    statuses.push(statusGift(line, { item, isSpecial: special, name: special ? known || line.name : '' }));
  }
  const take = (line, name) => {
    free.delete(line);
    statuses.push(statusGift(line, { name, turns }));
  };
  for (const line of free) if (line.name && !line.note) take(line);

  const specials = statuses.filter((gift) => gift.isSpecial);
  const plain = [];
  const unread = [];
  for (const line of lines) {
    const gifts = plainGifts(line);
    plain.push(...gifts);
    if (!free.has(line) || gifts.length > 0) continue;
    if (DESCRIBES.test(line.note) && specials.length > 0) {
      const owner = ownerOf(line, specials);
      if (!owner.id) owner.kinds = [...new Set([...owner.kinds, ...line.kinds])];
    } else if (line.kinds.length > 0) {
      take(line, '');
    } else if (!line.note && !NOT_A_GIFT.test(line.text) && !mentionsExtraAttack(line.text)) {
      unread.push(line.text);
    }
  }
  return { gifts: [...statuses, ...plain], unread, attacks: lines.some((line) => mentionsExtraAttack(line.text)) };
}
