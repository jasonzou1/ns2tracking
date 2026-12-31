/**
 * 把 wiki 上的武器技能换成练习场和计算器能用的加成。
 *
 * wiki 的角色武器页只写「Big boost to fire allies' ATK」，不写具体数值；数值在另一张效果量表里。
 * 这里用 ../../data/weapon-skills.js 里已有的「大」的数值，其他大小按比例折算，折算的都标上 isGuess。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { readBoosts } from './read-boosts.js';
import { KIND_WORDS } from './read-effects.js';
import { compact } from './read-status.js';
import { fold, sentences, tidy, withoutGroups } from './tokens.js';

/** 各种大小相对于「大」的比例。中 = 0.8 和方阵攻刃（中）的 12 / 14.5 / 16 吻合，其余是估计。 */
const SIZES = { small: 0.67, medium: 0.8, big: 1, massive: 1.2, unworldly: 1.5 };

/** 「大」的数值，技能等级 10、15、20。和 ../../data/weapon-skills.js 是同一批数据。 */
const at = (sl10, sl15, sl20) => ({ 10: sl10, 15: sl15, 20: sl20 });
const MIGHT = at(15, 18, 20);
/** 英文的项目 → 哪几项加成、各多少。键见 ../damage/bonuses.js；攻刃、浑身、背水要再看是哪个乘区。 */
const STATS = {
  atk: [['might', MIGHT]],
  'max hp': [['hp', MIGHT]],
  hp: [['hp', MIGHT]],
  'critical hit rate': [['crit', at(8, 10, 11)]],
  'multiattack rate': [['da', at(5, 7, 8)], ['ta', at(5, 7, 8)]],
  'double attack rate': [['da', at(5, 7, 8)]],
  'triple attack rate': [['ta', at(5, 7, 8)]],
  'ca dmg': [['caDamage', at(10, 12.5, 14.5)]],
  'ca dmg cap': [['caCap', at(4.8, 6.8, 7.8)]],
  'ca specs': [['caDamage', at(10, 12.5, 14.5)], ['caCap', at(4.8, 6.8, 7.8)]],
  'chain burst specs': [['chainDamage', at(10, 12.5, 14.5)]],
  'skill dmg cap': [['skillCap', at(10, 15, 20)]],
  'dmg cap': [['cap', at(5.5, 7, 8)]],
};
/** 攻刃、浑身、背水在三个乘区里各叫什么。 */
const FRAMES = {
  normal: { might: 'normal', stamina: 'normalStamina', enmity: 'normalEnmity' },
  magna: { might: 'magna', stamina: 'magnaStamina', enmity: 'magnaEnmity' },
  ex: { might: 'ex', stamina: 'exStamina', enmity: 'exEnmity' },
};
const STAMINA = 56.4;
const ENMITY = at(10, 12.5, 13.5);

/** 技能名开头的词 → 受哪种加护增强。来自神石和方阵召唤石的加护说明。 */
const NORMAL = 'Fire|Hellfire|Inferno|Water|Tsunami|Hoarfrost|Earth|Mountain|Terra|Wind|Whirlwind|Ventosus|Light|Thunder|Zion|Dark|Hatred|Oblivion';
const MAGNA = 'Ironflame|Oceansoul|Lifetree|Stormwyrm|Knightcode|Mistfall';
const auraOf = (name) => (new RegExp(`^(?:${NORMAL})'s? `).test(name) ? 'normal' : new RegExp(`^(?:${MAGNA})'s? `).test(name) ? 'magna' : 'ex');

/** 说明里直接写了数值的几种，括号里是出处的写法。 */
const EXACT = {
  Arts: [['skillCap', at(10, 15, 20)]],
  Excelsior: [['caCap', at(10, 15, 20)]],
  Discipline: [['cap', at(5.5, 7, 8)]],
};

/** 终末、奥义系等等：同一把武器里按钥匙选的，以及只在主手有用的。 */
const MAIN_ONLY = /^When main weapon/i;

/**
 * @typedef {object} GridSkill
 * @property {string} name
 * @property {string} text       整理过的英文
 * @property {'normal'|'magna'|null} aura
 * @property {{key: string, values?: object, stamina?: number, enmity?: object}[]} effects 同 weapon-skills.js
 * @property {boolean} [isGuess]    数值按大小折算，不是实测
 * @property {boolean} [isMainOnly] 只在当主手时有用
 * @property {string[]} [among]     对谁有用，要同时符合这几条，写法见 ../practice/effects.js 的 AMONG；
 *   空的是全队，没写就是和武器同属性的队员
 */

const EL = REAL_ELEMENTS.join('|');
/** 对谁有用。 */
function whoGets(text) {
  if (/\bMC only\b/i.test(text)) return ['leader'];
  const [, kind, element] = new RegExp(`\\b(\\w+)-specialty (?:(${EL}) )?allies\\b`, 'i').exec(text) ?? [];
  if (kind) return [KIND_WORDS[kind.toLowerCase()], element?.toLowerCase()].filter(Boolean);
  return new RegExp(`\\b(?:${EL}) allies\\b`, 'i').test(text) ? undefined : [];
}

const listOf = (words) => words.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map((each) => each.trim()).filter(Boolean);
const BOOST = /^(small|medium|big|massive|unworldly) boost to (?:(?:all )?(?:[a-z]+-specialty )?(?:[a-z]+ )?allies' )?(.+?)(?: for [a-z]+ allies)?(?: when superior element)?$/i;

/** @returns {{effects: object[], isGuess: boolean}|null} */
function readSized(sentence, frame) {
  const [, size, rest] = BOOST.exec(withoutGroups(sentence).replace(/\.$/, '')) ?? [];
  if (!size) return null;
  const scale = SIZES[size.toLowerCase()];
  const names = FRAMES[frame];
  const isGuess = scale !== 1;
  if (/^ATK based on how high HP is$/i.test(rest)) return { effects: [{ key: names.stamina, stamina: STAMINA / Math.sqrt(scale) }], isGuess };
  if (/^ATK based on how low HP is$/i.test(rest)) return { effects: [{ key: names.enmity, enmity: scaled(ENMITY, scale) }], isGuess };
  // 只在特定地方、特定时间有用的不算。
  if (/\b(?:in Arcarum|on \w+days|from \d+ [ap]\.m\.)/i.test(rest)) return null;
  const effects = [];
  for (const stat of listOf(rest)) {
    const found = STATS[stat.toLowerCase()] ?? [];
    for (const [key, values] of found) effects.push({ key: names[key] ?? key, values: scaled(values, scale) });
  }
  return effects.length > 0 ? { effects, isGuess } : null;
}
const scaled = (values, scale) => Object.fromEntries(Object.entries(values).map(([level, value]) => [level, Math.round(value * scale * 10) / 10]));

/** 句首说怎么得到的：「Alternate skill 1 (use Gauph Key of Will): …」「Unlocks at level 110: …」。 */
const ORIGIN = /^(?:Alternate skill(?: \d+)?(?: \([^()]*\))?|(?:Unlocks|Upgraded) at (?:level|awakening lvl) \d+(?:, when main weapon)?)(?:[.:] |$)/i;

/**
 * @param {{name: string, text: string}} skill
 * @returns {GridSkill}
 */
export function readWeaponSkill({ name, text }) {
  const [first] = tidy(text).replace(ORIGIN, '').split(/\bAlternate skills?\b/i);
  const { line, groups } = fold(first);
  const frame = auraOf(name);
  const base = compact({ name, text: first.trim(), aura: frame === 'ex' ? null : frame, among: whoGets(first) });
  const type = /([A-Z][a-z]+)(?: [IVX]+)?$/.exec(name)?.[1];
  if (EXACT[type] && !/^(?:small|medium|big|massive)/i.test(line)) return { ...base, effects: EXACT[type].map(([key, values]) => ({ key, values })) };

  const effects = [];
  let isGuess = false;
  let isMainOnly = false;
  for (const sentence of sentences(line).flatMap((each) => each.split(/ \/ (?=\D)/))) {
    if (/^(?:⟦\d+⟧\s*)+$/.test(sentence)) continue;
    const isMain = MAIN_ONLY.test(sentence);
    const body = sentence.replace(/^When main weapon(?: ⟦\d+⟧)?: /i, '');
    const sized = readSized(body, frame);
    if (sized) {
      effects.push(...sized.effects);
      isGuess ||= sized.isGuess;
      isMainOnly ||= isMain;
      continue;
    }
    const exact = readBoosts(body, groups);
    if (!exact) continue;
    for (const [key, value] of Object.entries(exact.mods)) {
      const into = key === 'attack' ? FRAMES[frame].might : key;
      effects.push({ key: into, values: at(value, value, value) });
    }
    isMainOnly ||= isMain;
  }
  return compact({ ...base, effects, isGuess: isGuess || undefined, isMainOnly: isMainOnly || undefined });
}
