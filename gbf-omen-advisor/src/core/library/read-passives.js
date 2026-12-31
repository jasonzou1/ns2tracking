/**
 * 把角色的被动技能读成练习场能用的样子：常驻的加成，或者在某个时刻发动的效果。
 * 读不懂的句子记进 unread，界面上照原文显示，并说明没有模拟。
 */
import { readBoosts } from './read-boosts.js';
import { readCondition, readLine } from './read-effects.js';
import { fold, groupsIn, sentences, tidy, unfold, withoutGroups } from './tokens.js';

/** @typedef {{on?: string, when?: object, target?: string, among?: string, mods?: object, flags?: string[], effects?: object[], sub?: boolean}} Trait 有 on 的在那个时刻发动 effects；没有的是常驻的 mods 和 flags */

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
  [/upon (?:activating )?(?:an? )?chain bursts?/i, 'chain'],
  [/(?:when|upon) (?:an(?:other)?|a \w+) ally(?:'s| uses(?: an?)?) (?:CA|charge attack)/i, 'allyCa'],
];
const START = /^((?:[\w ]+? )?(?:all(?:y|ies) )?)(?:starts?|begins?) battle (?:with|at) (.+)$/i;
const EVERY = /^every (\d+) turns: (.+)$/i;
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
  [/^debuff immunity$/i, { flags: ['immune'] }],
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
const AMPLIFY = /^amplify(?: ⟦\d+⟧)? (?:(NA|skill|CA) )?DMG(?: against (\w+) foes)? by (\d+)%$/i;
const AMPLIFIED = { na: 'attackAmplify', skill: 'skillAmplify', ca: 'caAmplify' };

/** @returns {Omit<Trait, 'on'|'when'>|null} */
function readConstant(sentence, groups) {
  const bare = withoutGroups(sentence);
  const fixed = FIXED.find(([pattern]) => pattern.test(bare))?.[1];
  if (fixed) return { target: 'self', ...fixed };
  const [, kind, foe, percent] = AMPLIFY.exec(sentence) ?? [];
  if (percent && !foe) return { target: 'self', mods: { [AMPLIFIED[kind?.toLowerCase()] ?? 'amplify']: Number(percent) } };
  return readBoosts(sentence, groups);
}

/** 「Gain these effects in order based on Azure Fist lvl: 1: … 2: …」：每一级多一项。 */
const LADDER = /^(?:gains?|receives?)(?: these| the following)? effects in (?:this )?order based on (?:the )?(?:number of )?(.+?)(?: ⟦\d+⟧)*(?:: (.+))?$/i;

/** 去掉句子里的时刻，剩下要做的事。 */
function takeEvent(sentence) {
  for (const [pattern, on] of EVENTS) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const before = sentence.slice(0, match.index).replace(/[ ,:]+$/, '');
    const after = sentence.slice(match.index + match[0].length).replace(/^[ ,:]+/, '');
    // 前后都有内容时，后面的多半是另外的条件，先不猜。
    if (before && after && !/^(?:⟦\d+⟧\s*)+$/.test(after)) return { on, rest: null };
    return { on, rest: (before || after).trim() };
  }
  return null;
}

/**
 * @param {{text: string}} passive
 * @param {{name?: string, skills?: string[]}} [context]
 * @returns {{traits: Trait[], own: object, unread: string[], chargeMax?: number}}
 */
export function readPassive({ text }, context = {}) {
  const reader = { ...context, own: {}, marks: new Set() };
  const traits = [];
  const unread = [];
  let chargeMax;
  /** 正在读的「每一级多一项」按什么算：状态的编号，或者回合数。 */
  let ladder = null;

  /** 读一句，结果放进 traits。 */
  const read = (raw, groups, outer) => {
    const sentence = raw.replace(/[ .]+$/, '');
    const skip = () => unread.push(unfold(sentence, groups));
    const [, by, firstStep] = LADDER.exec(sentence) ?? [];
    if (by) {
      const name = withoutGroups(by).replace(/ (?:lvl|effect)s?$/i, '');
      const when = /^turns passed/i.test(name) ? {} : /^[A-Z]/.test(name) && !/\b(?:allies|equipped|party)\b/.test(name) ? readCondition(`when ${name} is in effect`, reader) : null;
      ladder = when && when.text === undefined ? when : null;
      if (!ladder) skip();
      else if (firstStep) read(firstStep, groups, outer);
      return;
    }
    const [, step, gained] = /^(\d+): (.+)$/.exec(sentence) ?? [];
    if (gained && ladder && !outer.when) {
      const when = ladder.status ? { ...ladder, level: { min: Number(step) } } : { from: Number(step) };
      return void read(gained, groups, { ...outer, when });
    }
    const max = /^has a maximum charge bar limit of (\d+)%$/i.exec(sentence)?.[1];
    if (max) {
      chargeMax = Number(max);
      return;
    }
    const [, head, body] = /^((?:when|while|if|against|during|at level \d+|below|above)\b[^:]*): (.+)$/i.exec(sentence) ?? [];
    if (head && !EVENTS.some(([pattern]) => pattern.test(head))) {
      if (/^at level/i.test(head)) return void read(body, groups, outer);
      if (/^when sub ally$/i.test(head)) return void read(body, groups, { ...outer, sub: true });
      const when = readCondition(head.replace(/^(?=below|above)/i, 'when '), reader);
      if (when.text !== undefined || outer.when) return void skip();
      return void read(body, groups, { ...outer, when });
    }
    const [, times, regular] = EVERY.exec(sentence) ?? [];
    if (times) return void act(regular, groups, { ...outer, on: 'turnEnd', when: { ...outer.when, every: Number(times) } }, skip);
    const [, who, items] = START.exec(sentence) ?? [];
    if (items) {
      const charge = /^(\d+)% charge bar$/i.exec(items)?.[1];
      const words = charge ? `Gain Charge Bar +${charge}%` : `${who.trim() ? `${who.trim()} gain` : 'Gain'} ${items}`;
      return void act(words, groups, { ...outer, on: 'battleStart' }, skip);
    }
    const fixed = readConstant(sentence, groups);
    if (fixed?.flags) {
      traits.push({ ...outer, ...fixed });
      return;
    }
    const event = takeEvent(sentence);
    if (event) return void (event.rest ? act(event.rest, groups, { ...outer, on: event.on }, skip) : skip());
    if (/^(?:can't be reactivated|\(.*\)|.*\brank\b.*%|1★: .*)$/i.test(sentence)) return;
    // 句尾的条件：「10% boost to DEF when HP is 50% or below」。
    const [, main, tail] = /^(.+?) ((?:when|while|if|against foes with) .+)$/i.exec(sentence) ?? [];
    if (main) {
      const when = readCondition(tail, reader);
      const constant = when.text === undefined && !outer.when && readConstant(main, groups);
      if (constant) traits.push({ ...outer, when, ...constant });
      else skip();
      return;
    }
    const uplift = /^(\d+)% uplift(?:ed)?(?: effect)?$/i.exec(withoutGroups(sentence))?.[1];
    if (uplift) {
      traits.push({ ...outer, on: 'turnEnd', effects: [{ type: 'charge', target: 'self', amount: Number(uplift) }] });
      return;
    }
    const constant = readConstant(sentence, groups);
    if (constant) traits.push({ ...outer, ...constant });
    else skip();
  };

  /** 在某个时刻做的事。 */
  const act = (words, groups, outer, skip) => {
    let rest = words.replace(/^[a-z]/, (letter) => letter.toUpperCase());
    let when = outer.when;
    const [, percent, more] = /^(\d+)% chance (?:to|of|for) (?:an? )?(.+)$/i.exec(rest) ?? [];
    const guess = CHANCES.find(([pattern]) => pattern.test(rest));
    if (percent) [rest, when] = [more, { ...when, chance: Number(percent) }];
    else if (guess) [rest, when] = [rest.replace(guess[0], '').replace(/^an? (?=\d)/, ''), { ...when, chance: guess[1] }];
    rest = rest.replace(/^gaining /i, 'Gain ').replace(/^[a-z]+/, (verb) => mainVerb[verb] ?? verb);
    const effects = readLine(`${unfold(rest, groups)}.`, reader);
    const isRead = effects.length > 0 && !effects.some(({ type, when: inner }) => type === 'note' || inner?.text !== undefined);
    if (isRead) traits.push({ ...outer, ...(when && { when }), effects });
    else skip();
  };

  const { line, groups } = fold(tidy(text));
  for (const sentence of sentences(line)) {
    if (/^(?:⟦\d+⟧\s*)+$/.test(sentence)) {
      for (const inside of groupsIn(sentence, groups)) {
        const { line: inner, groups: deeper } = fold(inside);
        for (const each of sentences(inner)) if (!/^(?:⟦\d+⟧\s*)+$/.test(each)) read(each, deeper, {});
      }
    } else read(sentence, groups, {});
  }
  return { traits, own: reader.own, unread, ...(chargeMax && { chargeMax }) };
}
