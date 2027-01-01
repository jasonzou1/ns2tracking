/**
 * 武器的技能分成几格。一把武器最多三格，资料里有时把升级前后的、能更换的都列了出来，要归到同一格里。
 */

const MAX_SLOTS = 3;
/** 「II」「III」「: Decimation」是升级之后的名字。 */
const NUMERAL = / (?:I|II|III|IV|V)$/;
const baseOf = ({ name }) => name.replace(/ \(.*\)$/, '').replace(/: Decimation$/, '').replace(NUMERAL, '');
/** 写着「alternate」的几种互相替换；用钥匙换的，替换的是前面那个。 */
const isAlternate = ({ name, text }) => /\(alternate\b/i.test(name) || /^Alternate skill\b/i.test(text);
const isSubstitute = ({ text }) => /^Alternate skill[^:]*\bGauph Key\b/i.test(text);
/** 说明最后写着「(Alternate skill 1 of Four Orbs' Judgment, use Endurance Teluma)」，属于前面那一格。 */
const isNoted = ({ text }) => /\(Alternate skill \d+(?: of [^(),]+)?, use [^()]+\)$/.test(text);
/** 名字开头或结尾一样的有这么多，就都是能更换的。 */
const MANY = 4;
/** 职业武器的技能名字开头也一样：前两格是固定的，后面的才是能更换的。 */
const SET_HEADS = /(?:Nature|Apex|Calling|Sapience)$/;

/**
 * @template {{name: string, text: string, isGate?: boolean, isAlternate?: boolean}} Skill isAlternate 的见 alternates.js
 * @param {Skill[]} skills
 * @returns {Skill[][]} 每格里能选的几种，第一个是默认的
 */
export function slotsOf(skills) {
  /** @type {Skill[][]} */
  const slots = [];
  for (const skill of skills) {
    const last = slots.at(-1);
    if (last && skill.isAlternate) {
      last.push(skill);
      continue;
    }
    const sibling = slots.find(([first]) => baseOf(first) === baseOf(skill));
    // 升级之后的排在前面，默认用它。
    if (sibling) sibling.unshift(skill);
    else if (last && !skill.isGate && (isSubstitute(skill) || (isAlternate(skill) && isAlternate(last[0])) || last[0].isGate || (isNoted(skill) && isNoted(last.at(-1))))) last.push(skill);
    else slots.push([skill]);
  }
  const merged = joinFamilies(slots);
  return merged.length <= MAX_SLOTS ? merged : [...merged.slice(0, MAX_SLOTS - 1), merged.slice(MAX_SLOTS - 1).flat()];
}

const wordsOf = ([skill]) => baseOf(skill).split(' ');

/** 连着好几个名字开头或结尾一样的，合成一格。 */
function joinFamilies(slots) {
  const joined = [];
  for (const slot of slots) {
    const last = joined.at(-1);
    const isSame = last && !slot[0].isGate && !last[0][0].isGate && [0, -1].some((at) => wordsOf(slot).at(at) === wordsOf(last.at(-1)).at(at));
    if (isSame) last.push(slot);
    else joined.push([slot]);
  }
  const isOneSlot = (family) => (family.length >= MANY || family.some(isMixed)) && !SET_HEADS.test(wordsOf(family[0]).at(-1));
  return joined.flatMap((family) => (family.length > 1 && isOneSlot(family) ? [family.flat()] : family));
}

/** 里面已经有好几种能更换的，不只是升级前后。 */
const isMixed = (slot) => new Set(slot.map(baseOf)).size > 1;
