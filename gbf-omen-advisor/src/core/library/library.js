/**
 * 资料库：查角色、武器、召唤石，并把它们的英文说明读成数据。读一次就记着。
 *
 * 资料是 gbf.wiki 上的表格，由玩家自己导出，见 ../../data/wiki/LICENSE.md。
 */
import { arrangeSkills } from './arrange.js';
import { readCooldown } from './cooldowns.js';
import { baseName, matchCharacter, nameScore } from './match.js';
import { bestVersion, readCa, readEffects } from './read-effects.js';
import { readPassive } from './read-passives.js';
import { compact } from './read-status.js';
import { readSummon } from './read-summons.js';
import { readWeaponSkill } from './read-weapons.js';

/**
 * 「Close of Dawn / Together as Ever」这样用过之后会变成另一种的技能，拆成几份。
 * @returns {{name: string, text: string}[]} 只有一种时是空的
 */
export function splitStates({ name, text }) {
  const names = name.split(/\s+\/\s+/);
  const heads = names.map((each) => `${each.replace(/ \(.*\)$/, '')}: `);
  const starts = heads.map((head) => text.indexOf(head));
  if (names.length < 2 || starts.some((at, i) => at < 0 || (i > 0 && at <= starts[i - 1]))) return [];
  return names.map((each, i) => ({ name: each, text: text.slice(starts[i] + heads[i].length, starts[i + 1]).trim() }));
}

/**
 * @typedef {import('./read-effects.js').Reading & {name: string, text: string}} Content 一个技能的一种内容
 *
 * @typedef {Content & {
 *   lasts: string, learned: string,
 *   cooldown: ReturnType<typeof readCooldown>,
 *   states?: Content[], choices?: Content[],
 * }} SkillReading states：用过之后依次变成哪几种，第一个和技能本身一样；choices：按下去之后从里面选一种
 *
 * @typedef {ReturnType<typeof readCharacter>} CharacterReading
 */

/** @returns {SkillReading} */
function readSkill(skill, index, context) {
  const read = ({ name, text }) => ({ name, text, ...readEffects(text, { ...context, index }) });
  const states = splitStates(skill).map(read);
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
  const context = { name: baseName(name), skills: skills.map((skill) => skill.name) };
  const versions = readCa(ca.text, context);
  const forms = arrangeSkills(skills).map((form) => {
    const own = { ...context, skills: form.skills.map((skill) => skill.name) };
    return { label: form.label, skills: form.skills.map((skill, i) => readSkill(skill, i + 1, own)) };
  });
  return {
    ca: { name: ca.name, versions, best: versions.length > 0 ? bestVersion(versions) : null },
    /** 每种形态一套技能，只有一种形态时 label 是空的。 */
    forms,
    passives: passives.map((passive) => ({ name: passive.name, learned: passive.learned, text: passive.text, ...readPassive(passive, context) })),
  };
}

const readWeapon = ({ name, ca, skills }) => {
  const versions = ca ? readCa(ca.text, { name }) : [];
  return { ca: ca && { name: ca.name, versions, best: versions.length > 0 ? bestVersion(versions) : null }, skills: skills.map(readWeaponSkill) };
};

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
  const readers = { characters: readCharacter, weapons: readWeapon, summons: (summon) => readSummon(summon, { name: summon.name }) };

  /** 找一件东西，没有是 null。 @param {'characters'|'weapons'|'summons'} kind */
  const find = (kind, id) => books[kind].get(id) ?? null;
  /** 把说明读成数据。 */
  const read = (kind, id) => {
    const entry = find(kind, id);
    return entry && once(`${kind}:${id}`, () => readers[kind](entry));
  };
  /** 对号用的摘要，见 match.js 的 Candidate。 */
  const profileOf = ({ id, name, element, gameId }) => compact({ id, name, element, gameId, forms: read('characters', id).forms.map(({ skills }) => skills.map(outlineOf)) });

  return {
    counts: { characters: books.characters.size, weapons: books.weapons.size, summons: books.summons.size },
    find,
    read,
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
     * @param {{element?: string, limit?: number}} [filter]
     */
    search(kind, text, { element, limit = 60 } = {}) {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      const scoreOf = ({ name }) => {
        if (JAPANESE.test(text)) return kind === 'characters' ? nameScore(text.trim(), name) : 0;
        return hasWords(name, words) ? 1 : 0;
      };
      const found = data[kind]
        .filter((entry) => !element || entry.element === element || entry.element === 'any')
        .map((entry) => ({ entry, score: scoreOf(entry) }))
        .filter(({ score }) => score >= 0.6)
        .sort((a, b) => b.score - a.score);
      return { total: found.length, entries: found.slice(0, limit).map(({ entry }) => entry) };
    },
  };
}
