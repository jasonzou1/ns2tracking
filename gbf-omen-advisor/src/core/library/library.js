/**
 * 资料库：查角色、武器、召唤石，并把它们的英文说明读成数据。读一次就记着。
 *
 * 资料是 gbf.wiki 上的表格，由玩家自己导出，见 ../../data/wiki/LICENSE.md。
 */
import { createSpreader } from './alternates.js';
import { arrangeSkills } from './arrange.js';
import { readCooldown } from './cooldowns.js';
import { baseName, matchCharacter, nameScore } from './match.js';
import { bestVersion, createReader, readCa, readEffects } from './read-effects.js';
import { readPassive } from './read-passives.js';
import { compact } from './names.js';
import { readSummon } from './read-summons.js';
import { readWeaponSkill } from './read-weapons.js';
import { readCondition } from './who-when.js';

/** 会变的技能，名字写成「Close of Dawn / Together as Ever」，或者「Ziggurat (After Lvl 90 and Wasteland Crest 3+: Eunir)」。 */
function namesOf(name) {
  const [, first, second] = /^(.+?) \([^()]*: ([^():]+)\)$/.exec(name) ?? [];
  return second ? [first, second] : name.split(/\s+\/\s+/);
}

/**
 * 会变成另一种的技能，拆成几份。
 * @returns {{name: string, text: string, occasion?: string}[]} 只有一种时是空的；occasion 是什么时候变成它，没写就是用过之后
 */
export function splitStates({ name, text }) {
  const names = namesOf(name);
  const heads = names.map((each) => `${each.replace(/ \(.*\)$/, '')}: `);
  // 「When charge bar is 120% or above: Skill changes to Y」里的也是名字，后面不接说明。
  const starts = [];
  for (const head of heads) starts.push(text.indexOf(head, starts.at(-1) ?? 0));
  if (names.length < 2 || starts.some((at, i) => at < 0 || (i > 0 && at <= starts[i - 1]))) return [];
  return names.map((each, i) => {
    const [, occasion] = new RegExp(`((?:When|While|If) [^:.]*): (?:Skill )?changes to ${each.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').exec(text) ?? [];
    return compact({ name: each, text: text.slice(starts[i] + heads[i].length, starts[i + 1]).trim(), occasion });
  });
}

/**
 * @typedef {import('./read-effects.js').Reading & {name: string, text: string}} Content 一个技能的一种内容
 *
 * @typedef {Content & {
 *   lasts: string, learned: string,
 *   cooldown: ReturnType<typeof readCooldown>,
 *   states?: (Content & {when?: object})[], choices?: Content[],
 * }} SkillReading states：会变成哪几种，第一个和技能本身一样；写了 when 的满足条件时变，没写的用过之后依次变。
 *   choices：按下去之后从里面选一种
 *
 * @typedef {ReturnType<typeof readCharacter>} CharacterReading
 */

/** 技能名里的逗号、感叹号、冒号会被当成句子断开，换成看起来一样的字。 */
const SOFT = { ',': '‚', '!': '！', '?': '？', ';': '；', ':': '：' };
const soften = (name) => name.replace(/[,!?;:]/g, (mark) => SOFT[mark]);

/** @param {string[]} names 这个角色的技能名 @returns {(text: string) => string} */
function softener(names) {
  const marked = names.flatMap((name) => name.split(/\s+\/\s+/)).filter((name) => /[,!?;:]/.test(name)).sort((a, b) => b.length - a.length);
  // 名字后面接着新的一句时，要补上句号。
  return (text) => marked.reduce((result, name) => result.replaceAll(name, soften(name)), text).replace(/([！？]) (?=[A-Z][a-z]+ )/g, '$1. ');
}

/** @returns {SkillReading} */
function readSkill(skill, index, { calm, ...context }) {
  const read = ({ name, text }) => ({ name, text, ...readEffects(calm(text), { ...context, index }) });
  const states = splitStates(skill).map(({ occasion, ...state }) => {
    const reader = createReader(context);
    return occasion ? { ...read(state), when: readCondition(calm(occasion), reader) } : read(state);
  });
  const { name, lasts, learned, recast, choices } = skill;
  return compact({
    ...(states[0] ?? read(skill)),
    name,
    lasts,
    learned,
    cooldown: readCooldown(recast),
    states: states.length > 0 ? states : undefined,
    choices: choices?.map(read),
  });
}

function readCharacter({ name, ca, skills, passives }) {
  const calm = softener(skills.map((skill) => skill.name));
  const context = { name: baseName(name), skills: skills.map((skill) => soften(skill.name)) };
  const versions = readCa(calm(ca.text), context);
  const forms = arrangeSkills(skills).map((form) => {
    const own = { ...context, calm, skills: form.skills.map((skill) => soften(skill.name)) };
    return { label: form.label, skills: form.skills.map((skill, i) => readSkill(skill, i + 1, own)) };
  });
  return {
    ca: { name: ca.name, versions, best: versions.length > 0 ? bestVersion(versions) : null },
    /** 每种形态一套技能，只有一种形态时 label 是空的。 */
    forms,
    passives: passives.map((passive) => ({ name: passive.name, learned: passive.learned, text: passive.text, ...readPassive({ text: calm(passive.text) }, context) })),
  };
}

const readWeapon = ({ name, element, ca, skills }) => {
  const versions = ca ? readCa(ca.text, { name }) : [];
  return { ca: ca && { name: ca.name, versions, best: versions.length > 0 ? bestVersion(versions) : null }, skills: skills.map((skill) => compact({ ...readWeaponSkill(skill, element), isAlternate: skill.isAlternate })) };
};

/** 按擅长的武器起作用、和属性无关的武器，六种属性的技能是一样的，但资料里往往只有一页写全了。 */
const ELEMENT_TAIL = /_\((?:Fire|Water|Earth|Wind|Light|Dark)\)$/;
const ANY_ELEMENT = /\b(?:fire|water|earth|wind|light|dark)\b/i;

/** @param {{id: string, skills: {name: string, text: string}[]}[]} weapons @returns {(weapon: object) => object} 从写得最全的那一页补上技能 */
function completer(weapons) {
  const fullest = new Map();
  for (const { id, skills } of weapons) {
    if (!ELEMENT_TAIL.test(id) || skills.some(({ text }) => ANY_ELEMENT.test(text))) continue;
    const family = id.replace(ELEMENT_TAIL, '');
    if (skills.length > (fullest.get(family)?.length ?? 0)) fullest.set(family, skills);
  }
  return (weapon) => {
    const skills = fullest.get(weapon.id.replace(ELEMENT_TAIL, '')) ?? [];
    const isSame = skills.length > weapon.skills.length && weapon.skills.every(({ name }) => skills.some((other) => other.name === name));
    return isSame ? { ...weapon, skills } : weapon;
  };
}

/** 没有条件的伤害一共打几下；不打伤害是 0。 */
export const hitsIn = (effects) =>
  effects.reduce((sum, { type, target, when, hits = 1, effects: inner = [] }) => {
    if (type === 'group') return when === undefined ? sum + hitsIn(inner) : sum;
    return type === 'damage' && target !== 'self' ? sum + hits : sum;
  }, 0);

/** 对号用的技能摘要，见 match.js。 @param {SkillReading} skill */
export const outlineOf = ({ cooldown, effects, choices = [] }) => ({ recasts: cooldown.all, hits: Math.max(hitsIn(effects), ...choices.map((choice) => hitsIn(choice.effects))) });

const hasWords = (name, words) => words.every((word) => name.toLowerCase().includes(word));
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

/**
 * @param {{characters: object[], weapons: object[], summons: object[]}} data 格式见 entries.js
 */
export function createLibrary(data) {
  const memo = new Map();
  const once = (key, make) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
  };
  const index = (kind) => new Map(data[kind].map((entry) => [entry.id, entry]));
  const books = { characters: index('characters'), weapons: index('weapons'), summons: index('summons') };
  const spread = createSpreader(data.weapons);
  const complete = completer(data.weapons.map(spread));
  const readers = { characters: readCharacter, weapons: (weapon) => readWeapon(complete(spread(weapon))), summons: (summon, stage) => readSummon(summon, { name: summon.name }, stage) };

  /** 找一件东西，没有是 null。 @param {'characters'|'weapons'|'summons'} kind */
  const find = (kind, id) => books[kind].get(id) ?? null;
  /** 把说明读成数据。召唤石的加护和召唤随突破变，可以写明到了哪个阶段，见 read-summons.js。 @param {number} [stage] */
  const read = (kind, id, stage) => {
    const entry = find(kind, id);
    return entry && once([kind, id, stage ?? ''].join(':'), () => readers[kind](entry, stage));
  };
  /** 一个页面上写着几个版本的，几个游戏编号都是它。 */
  const numbers = (kind) => once(`numbers:${kind}`, () => new Map(data[kind].flatMap(({ id, gameId, gameIds = [gameId] }) => gameIds.flatMap((number) => (number ? [[number, id]] : [])))));
  /** 对号用的摘要，见 match.js 的 Candidate。 */
  const profileOf = ({ id, name, element, gameId }) => compact({ id, name, element, gameId, forms: read('characters', id).forms.map(({ skills }) => skills.map(outlineOf)) });

  return {
    counts: { characters: books.characters.size, weapons: books.weapons.size, summons: books.summons.size },
    find,
    read,
    /** 游戏里的编号是哪一条，没有是 null。 @param {'characters'|'weapons'|'summons'} kind @param {string} number */
    byGameId: (kind, number) => find(kind, numbers(kind).get(number)),
    /** 资料库里的哪个角色，见 match.js。 */
    match: (seen) =>
      matchCharacter(
        seen,
        data.characters.filter(({ name, gameId }) => (gameId && gameId === seen.id) || nameScore(seen.name, name) >= 0.5).map(profileOf),
      ),
    /**
     * 按名字查。角色也能用日文名查，按对照表和读音比。
     * @param {'characters'|'weapons'|'summons'} kind
     * @param {string} text
     * @param {{element?: string, weapon?: string, limit?: number}} [filter] weapon 是武器的种类，查角色时是擅长的武器
     */
    search(kind, text, { element, weapon, limit = 60 } = {}) {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const scoreOf = ({ name }) => {
        if (JAPANESE.test(text)) return kind === 'characters' ? nameScore(text.trim(), name) : 0;
        return hasWords(name, words) ? 1 : 0;
      };
      const found = data[kind]
        .filter((entry) => (!element || entry.element === element || entry.element === 'any') && (!weapon || entry.kind === weapon || entry.kinds?.includes(weapon)))
        .map((entry) => ({ entry, score: scoreOf(entry) }))
        .filter(({ score }) => score >= 0.6)
        .sort((a, b) => b.score - a.score);
      return { total: found.length, entries: found.slice(0, limit).map(({ entry }) => entry) };
    },
  };
}
