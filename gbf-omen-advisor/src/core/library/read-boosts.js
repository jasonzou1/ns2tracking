/**
 * 读「10% boost to Fire allies' ATK (Multiplier: Perpetuity) and max HP」这样的常驻加成：
 * 被动技能、召唤石加护和一部分武器技能都这样写。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { compact } from './read-status.js';
import { groupsIn, listItems, withoutGroups } from './tokens.js';

/** 英文的项目 → 加成的键，见 ../practice/status-book.js 的 EXTRA_MODS 和 ../damage/bonuses.js。 */
const STATS = {
  atk: ['attack'],
  def: ['defense'],
  'atk and def': ['attack', 'defense'],
  hp: ['hp'],
  'max hp': ['hp'],
  'dmg cap': ['cap'],
  'na dmg cap': ['attackCap'],
  'normal attack dmg cap': ['attackCap'],
  'ca dmg': ['caDamage'],
  'ca dmg cap': ['caCap'],
  'special ca dmg cap': ['specialCaCap'],
  'skill dmg': ['skillDamage'],
  'skill dmg cap': ['skillCap'],
  'chain burst dmg': ['chainDamage'],
  'chain burst dmg cap': ['chainCap'],
  'da rate': ['da'],
  'double attack rate': ['da'],
  'ta rate': ['ta'],
  'triple attack rate': ['ta'],
  'multiattack rate': ['da', 'ta'],
  'multiattack rates': ['da', 'ta'],
  'critical hit rate': ['crit'],
  'dodge rate': ['evade'],
  'charge bar gain': ['chargeGain'],
  'charge bar gained upon taking dmg': [],
  'debuff resistance': ['resist'],
  'debuff success rate': ['success'],
  'healing cap': ['healingCap'],
  hostility: ['hostility'],
};
/** 攻击写明了乘区的，不算进通常攻刃那一项。 */
const FRAMES = { Perpetuity: 'others', Unique: 'others', EX: 'ex', Assassin: 'others' };

/** 去掉「all allies'」「Fire allies'」，剩下项目名；顺便认出是谁的。 */
export function readOwner(words) {
  const text = words.trim();
  const [, owner, rest] = /^(all (?:other )?(?:[\w-]+ )?allies'|(?:[\w-]+ )?allies'|[A-Z][\w-]*(?: and [A-Z][\w-]*)?'s|caster's|[\w-]+-specialty allies') (.+)$/i.exec(text) ?? [];
  const tail = / (?:for|to) (all (?:[\w-]+ )?allies|[\w-]+ allies)$/i.exec(text);
  const who = owner ?? tail?.[1];
  return { who, stat: (rest ?? (tail ? text.slice(0, tail.index) : text)).trim() };
}

const amongOf = (words) => {
  const element = new RegExp(`\\b(${REAL_ELEMENTS.join('|')})\\b`, 'i').exec(words)?.[1].toLowerCase();
  const kind = /\b([\w]+)-specialty\b/i.exec(words)?.[1].toLowerCase();
  const race = /\b(human|erune|draph|harvin|primal|unknown)\b/i.exec(words)?.[1].toLowerCase();
  return { sabre: 'sword' }[kind] ?? kind ?? race ?? element;
};
/** 「all Fire allies'」→ {target:'party', among:'fire'}；没写就是自己。 */
export function targetOf(who) {
  if (!who || !/allies/i.test(who)) return { target: 'self' };
  return compact({ target: /\bother\b/i.test(who) ? 'others' : 'party', among: amongOf(who) });
}

/**
 * 一句里的加成合计。
 * @param {string} sentence 折叠后的一句，例如「50% boost to ATK ⟦0⟧ and 25% hit to DEF」
 * @param {string[]} groups
 * @returns {{target: string, among?: string, mods: Record<string, number>}|null} 有一项看不懂就是 null
 */
export function readBoosts(sentence, groups) {
  const mods = {};
  let whom = null;
  let percent = null;
  let sign = 1;
  for (const item of listItems(sentence.replace(/^(?:also )?/i, ''))) {
    const bonus = new RegExp(`^(\\d+)% Bonus (?:${REAL_ELEMENTS.join('|')}|Elemental|Superior Elemental) DMG(?: effect)?$`, 'i').exec(withoutGroups(item))?.[1];
    if (bonus) {
      mods.echo = (mods.echo ?? 0) + Number(bonus);
      whom ??= { target: 'self' };
      continue;
    }
    // 「+3% boost … (Max: 30% at 10 turns)」会越来越多，不是固定的加成。
    if (groupsIn(item, groups).some((note) => /\bmax\b|\bper\b/i.test(note))) return null;
    const [, value, verb, rest] = /^[+~]?(\d+(?:\.\d+)?)%? (boost|hit|cut) to (.+)$/i.exec(item) ?? [];
    if (rest) [percent, sign] = [Number(value), /^boost/i.test(verb) ? 1 : -1];
    else if (percent === null) return null;
    const { who, stat } = readOwner(withoutGroups(rest ?? item));
    if (who || !whom) whom = targetOf(who);
    const [, element, base] = new RegExp(`^(${REAL_ELEMENTS.join('|')}) (?:\\(Elemental\\) |Elemental )?(atk|max hp|hp)$`, 'i').exec(stat) ?? [];
    if (element) {
      if (/hp/i.test(base)) mods.hp = (mods.hp ?? 0) + sign * percent;
      else mods.element = (mods.element ?? 0) + sign * percent;
      if (!who) whom = { target: 'party', among: element.toLowerCase() };
      continue;
    }
    const keys = STATS[stat.toLowerCase().replace(/^(?:the )/, '')];
    if (!keys) return null;
    const frame = /Multiplier: ?(\w+)|\b(\w+) modifier/.exec(groupsIn(rest ?? item, groups).join('; '))?.slice(1).find(Boolean);
    for (const key of keys) {
      const into = key === 'attack' && FRAMES[frame] ? FRAMES[frame] : key;
      mods[into] = (mods[into] ?? 0) + sign * percent;
    }
  }
  return Object.keys(mods).length > 0 ? { ...whom, mods } : null;
}
