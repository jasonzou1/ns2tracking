/**
 * 要装上钥匙才有效果的武器技能（终末、天星、究极、职业武器……）。
 *
 * 资料里常常只在说明的后面列出能换成哪几种，写法有十几种，但能换成的就是固定的几组，所以按名字找：
 * 一个名字到下一个名字之间就是它的说明。有的页面只列了名字，说明从写得最全的那一页搬过来，属性换成这把武器的；
 * 有的连名字也没列，同一种格子能装的都一样，也从别的武器搬过来。
 */
import { REAL_ELEMENTS, weakTo } from '../elements.js';
import { headIn, headOf, isGate } from './read-weapons.js';
import { slotsOf } from './weapon-slots.js';

/** @typedef {{name: string, text: string, isAlternate?: true}} Skill isAlternate：能替换前面那个技能 */

const NAMES = [
  // 终末武器
  '[αβγΔ] Revelation',
  "[A-Z][a-z]+(?:'s|s') (?:Stamina|Enmity|Trium|Progression|Celere|Majesty|Glory)(?: (?:III|IV|II))?",
  '(?:Cunning Temptation|Forbidden Fruit|Wicked Conduct|Deceitful Fallacy)',
  "Divine [A-Z][a-z]+'s (?:Ruination|Honing|Fathoms)",
  // 天星武器
  '(?:True Dragon|Vermillion|Azure|Golden|Emerald|White|Black) (?:Barrier|Fortitude|Magnitude)',
  "Strife's God(?:strike|flair|heart)(?: I/II)?",
  // 究极武器
  '[A-Z][a-z]+ (?:Dominion|Parity|Utopia|Plenum|Ultio|Ars)',
  'Scandere (?:Aggressio|Facultas|Arcanum|Catena)',
  'Fulgor (?:Fortis|Sanatio|Impetus|Elatio)',
  // 职业武器
  "(?:[A-Z][a-z]+ )*[A-Z][a-z]+'s (?:Humanity|Divinity|Devilry)",
].join('|');
/** 「Upgraded at level 210 to α Revelation Ruber」说的是升级，不是另一种。 */
const NAME = new RegExp(`(?<!\\b(?:to|of) )(?:${NAMES})(?! Ruber| Albus| Ater| Pallidus)`, 'g');

/** 从这里开始，到包着它的括号结束。 */
function untilClosed(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && --depth < 0) return text.slice(0, i);
  }
  return text;
}

/** 名字后面的一段：「 (Key of Will) - Massive boost …; 」「 (Emblem of Humanity: When main weapon: …), 」。 */
function textIn(segment) {
  const [, before] = /^(.*?)\s*(?:Alternate skill \d+ \([^()]*\):?\s*|\b(?:Humanity|Divinity|Devilry) —\s*)?$/s.exec(segment);
  const inside = before.startsWith(' (') ? untilClosed(before.slice(2)) : null;
  const own = inside === null ? null : /^(?:[^():;%]*[:;] )?(.*\b(?:boost|reduction|[Ii]ncrease|[Aa]mplify|battle|turns?|weapon|DMG)\b.*)$/s.exec(inside)?.[1];
  const text = own ?? (inside === null ? before : before.slice(inside.length + 3));
  const cleaned = text.replace(/^\s*[-—:]\s*/, '').replace(/^(?:via|and)\b.*$/, '').replace(/[\s;,/]+$/, '').trim();
  // 「I/II」写在一起的按 II 算：I 只对主角有效，II 对同属性的队员都有效。
  return cleaned.replace(/^[a-z]/, (letter) => letter.toUpperCase()).replaceAll("MC's/allies'", "allies'").replaceAll('MC/all ', 'all ');
}

/** 说明里列出的能换成的几种，没有就是空的。 @returns {Skill[]} */
export function alternatesIn({ text }) {
  const at = text.search(/\bAlternate/);
  if (at < 0) return [];
  const tail = untilClosed(text.slice(at));
  const found = [...tail.matchAll(NAME)];
  return found.map(({ 0: name, index }, i) => ({ name: name.replace(' I/II', ' II'), text: textIn(tail.slice(index + name.length, found[i + 1]?.index)), isAlternate: true }));
}

/* ---------- 只列了名字的 ---------- */

const capital = (word) => word[0].toUpperCase() + word.slice(1);
/** 名字里和属性有关的部分去掉，六种属性的同一种技能就一样了。 */
function genericName(name) {
  const { head, frame, size } = headOf(name) ?? {};
  if (head) return `${frame} ${size}${name.slice(head.length)}`;
  return name.replace(/^Divine \w+'s /, 'Divine ').replace(/^\w+ (?=Fortitude$|Magnitude$)/, '');
}
/** 减轻某种属性伤害的，属性是它自己的，和武器无关。 */
const isOwnElement = (name) => / Barrier$/.test(name);

/** 说明里的属性从一把武器的换成另一把的，被它克制的属性也跟着换。 */
function inElement(text, from, to) {
  const change = { [capital(from)]: capital(to), [capital(weakTo(from))]: capital(weakTo(to)) };
  return text.replace(new RegExp(`\\b(?:${Object.keys(change).join('|')})\\b`, 'g'), (word) => change[word]);
}

/** 天星武器的技能用颜色代表属性。 */
const COLORS = { fire: 'Vermillion', water: 'Azure', earth: 'Golden', wind: 'Emerald', light: 'White', dark: 'Black' };
/** 名字从一种属性的换成另一种的。 */
function nameIn(name, from, to) {
  if (isOwnElement(name)) return name;
  return headIn(inElement(name, from, to), to).replace(new RegExp(`^${COLORS[from]}\\b`), COLORS[to]);
}

/**
 * @typedef {{id: string, element: string, skills: Skill[]}} Weapon
 *
 * 说明里列出的几种，拆成单独的技能。
 * @param {Weapon[]} weapons
 */
function createSplitter(weapons) {
  const listed = new Map(weapons.flatMap((weapon) => weapon.skills.map((skill) => [skill, alternatesIn(skill)])).filter(([, alternates]) => alternates.length > 0));
  /** 每种技能写得最全的说明。 */
  const fullest = new Map();
  for (const { element, skills } of weapons) {
    if (!REAL_ELEMENTS.includes(element)) continue;
    for (const { name, text } of skills.flatMap((skill) => listed.get(skill) ?? [])) {
      const key = genericName(name);
      if (text.length > (fullest.get(key)?.text.length ?? 0)) fullest.set(key, { text, element });
    }
  }
  return (weapon) => {
    if (!weapon.skills.some((skill) => listed.has(skill))) return weapon;
    const known = new Set(weapon.skills.map(({ name }) => name));
    const complete = (skill) => {
      const best = fullest.get(genericName(skill.name));
      if (!best || best.text.length <= skill.text.length || !REAL_ELEMENTS.includes(weapon.element)) return skill;
      return { ...skill, text: isOwnElement(skill.name) ? best.text : inElement(best.text, best.element, weapon.element) };
    };
    return { ...weapon, skills: weapon.skills.flatMap((skill) => [skill, ...(listed.get(skill) ?? []).filter(({ name }) => !known.has(name)).map(complete)]) };
  };
}

/* ---------- 连名字也没列的 ---------- */

/** 哪一种格子。名字一样的，能装的都一样；只有终末武器分神石和方阵两套。 */
const gateKey = ({ id }, { name }) => `${name}${/_of_Re(?:nunciation|pudiation)$/.exec(id)?.[0] ?? ''}`;
const slotsIn = ({ skills }) => slotsOf(skills.map((skill) => ({ ...skill, isGate: isGate(skill) })));

/** 一种格子能装哪几种，照最多武器写的那样。 @param {Weapon[]} weapons */
function createFiller(weapons) {
  /** 格子 → 能装的几种（不分属性的名字）→ 有几把武器这样写。 */
  const lists = new Map();
  /** 每一种写得最全的说明。 */
  const fullest = new Map();
  for (const weapon of weapons.filter(({ skills }) => skills.some(isGate))) {
    for (const [gate, ...others] of slotsIn(weapon)) {
      if (!gate.isGate || others.length === 0) continue;
      const names = others.map(({ name }) => genericName(name)).join('|');
      const counts = lists.get(gateKey(weapon, gate)) ?? new Map();
      lists.set(gateKey(weapon, gate), counts.set(names, (counts.get(names) ?? 0) + 1));
      for (const { name, text } of others) {
        if (text.length > (fullest.get(genericName(name))?.text.length ?? 0)) fullest.set(genericName(name), { name, text, element: weapon.element });
      }
    }
  }
  const usual = new Map([...lists].map(([key, counts]) => [key, [...counts].sort((a, b) => b[1] - a[1])[0][0].split('|')]));
  const borrow = (generic, element) => {
    const { name, text, element: from } = fullest.get(generic);
    return { name: nameIn(name, from, element), text: isOwnElement(name) ? text : inElement(text, from, element) };
  };

  return (weapon) => {
    const choices = (gate) => usual.get(gateKey(weapon, gate)) ?? [];
    const isBlank = ([gate, ...others]) => gate.isGate && others.length === 0 && choices(gate).length > 0;
    if (!REAL_ELEMENTS.includes(weapon.element) || !weapon.skills.some(isGate) || !slotsIn(weapon).some(isBlank)) return weapon;
    // 有的页面把两格的都写在后一格，所以每一格都重新分。
    const own = new Map(weapon.skills.map((skill) => [genericName(skill.name), skill]));
    const all = new Set(weapon.skills.filter(isGate).flatMap(choices));
    const complete = (generic) => ({ ...(own.get(generic) ?? borrow(generic, weapon.element)), isAlternate: true });
    return { ...weapon, skills: weapon.skills.flatMap((skill) => (isGate(skill) ? [skill, ...choices(skill).map(complete)] : all.has(genericName(skill.name)) ? [] : skill)) };
  };
}

/** @param {Weapon[]} weapons @returns {(weapon: Weapon) => Weapon} 把能换成的几种接在原来的技能后面 */
export function createSpreader(weapons) {
  const split = createSplitter(weapons);
  const fill = createFiller(weapons.map(split));
  return (weapon) => fill(split(weapon));
}
