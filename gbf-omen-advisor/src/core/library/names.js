/**
 * 状态的名字：拆出写在名字里的数值，查出是练习场状态表里的哪一种。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { CRESTS, ELEMENT_WORDS, STATUS_WORDS } from './status-words.js';
import { withoutGroups } from './tokens.js';

/** 角色自己的状态，编号是这个加上英文名。「The Devil's Bride」前面的 The 有时不写。 */
const OWN = 'w:';
export const ownStatusId = (name) => OWN + name.replace(/^The (?=[A-Z])/, '');

/** 去掉没有值的项目。 */
export const compact = (value) => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined));

/** 名字前后不算名字的字：「small ATK Up」「Guts effect」「Riflery lvl by 1」。 */
const LOOSE = [/^(?:an?|the) (?=[A-Z])/, /^(?:small|medium|big|huge|slight) (?=[A-Z])/, /[.:,]+$/, / effects?$/, / lvl by \d+$/, / (?:lvls?|stacks?)$/];

/**
 * 「100% / 20% Critical Hit Rate Up」「+10% DA Up」「Charge Bar +20%」「2 Fil」「Electrical Storage lvl 10」拆成数值和名字。
 * @returns {{name: string, value?: number, amount?: number, count?: number, about?: string, isRange?: true}} isRange：只写了从多少到多少
 */
export function readName(line) {
  let name = LOOSE.reduce((text, pattern) => text.replace(pattern, ''), withoutGroups(line).trim()).trim();
  let about;
  const described = /^([^:]{2,48}): (.+)$/.exec(name);
  // 「Power of the Boundary: 20% ATK Up」：冒号前面只是这一招的名字。
  if (described && /^\d+% [A-Z]/.test(described[2])) [, , name] = described;
  // 有的写成「Shield: Next ATK received will be ineffective」。
  else if (described && (/^[A-Z]/.test(described[2]) || knownStatus(described[1]))) [, name, about] = described;
  const [, value, isPercent, amount, rest] = /^\+?(\d+(?:\.\d+)?|\?+)(%?)(?:\s*\/\s*(\d+)%)?(?:-\d+%)? (.+)$/.exec(name) ?? [];
  if (rest) {
    const number = Number(value);
    const known = Number.isNaN(number) ? {} : isPercent ? { value: number } : { count: number };
    return compact({ name: rest, ...known, amount: amount === undefined ? undefined : Number(amount), about });
  }
  const [, leveled, level] = /^(.+?) (?:lvl|level) (\d+)$/.exec(name) ?? [];
  if (leveled) return compact({ name: leveled, count: Number(level), about });
  const [, ranged] = /^(.+?) ?[+-] ?\d+%?[-–~]\d+%$/.exec(name) ?? [];
  if (ranged) return { name: ranged, isRange: true };
  const [, base, change, percent] = /^(.+?) ?(?:([+-] ?\d+)%?(?: \w+)?| (\d+)%)$/.exec(name) ?? [];
  if (base) return compact({ name: base, value: Number(percent ?? change.replace(' ', '')), about });
  return compact({ name, about });
}

const lookUp = (words, name) => (Object.hasOwn(words, name) ? words[name] : undefined);

/** 一种作用有两个叫法的写成「Wind DMG Lowered / Wind DEF Up」，认得一个就行。 @returns {{status: string, element?: string}|null} */
export const knownStatus = (name) => name.split(' / ').map(knownAs).find(Boolean) ?? null;

function knownAs(name) {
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
  const release = /^bonus (?:superior )?(?:(\w+) )?ca dmg$/.exec(key);
  if (release) return compact({ status: 'caEcho', element: REAL_ELEMENTS.find((element) => element === release[1]) });
  const bonus = /^bonus (?:superior )?(\w+) dmg$/.exec(key)?.[1];
  if (bonus) return REAL_ELEMENTS.includes(bonus) ? { status: 'echo', element: bonus } : bonus === 'elemental' || bonus === 'plain' ? { status: 'echo' } : null;
  return null;
}
