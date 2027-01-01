/**
 * 状态的名字：拆出写在名字里的数值，查出是练习场状态表里的哪一种。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { CRESTS, ELEMENT_WORDS, STATUS_WORDS } from './status-words.js';
import { withoutGroups } from './tokens.js';

/** 角色自己的状态，编号是这个加上英文名。 */
const OWN = 'w:';
export const ownStatusId = (name) => OWN + name;

/** 去掉没有值的项目。 */
export const compact = (value) => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined));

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
  const release = /^bonus (?:superior )?(?:(\w+) )?ca dmg$/.exec(key);
  if (release) return compact({ status: 'caEcho', element: REAL_ELEMENTS.find((element) => element === release[1]) });
  const bonus = /^bonus (?:superior )?(\w+) dmg$/.exec(key)?.[1];
  if (bonus) return REAL_ELEMENTS.includes(bonus) ? { status: 'echo', element: bonus } : bonus === 'elemental' || bonus === 'plain' ? { status: 'echo' } : null;
  return null;
}
