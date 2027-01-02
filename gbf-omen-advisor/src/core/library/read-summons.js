/**
 * 召唤石的加护和召唤效果。没说突破到哪一步时，取练到最高时的样子。
 *
 * 同一段里各个阶段写在一起：「0★: … 3★: … Sub Aura - 5★: …」；没有变化的阶段写着「same as 0★」或者空着。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { readBoosts } from './read-boosts.js';
import { readEffects } from './read-effects.js';
import { compact } from './names.js';
import { fold, groupsIn, sentences, tidy, unfold } from './tokens.js';

/** 受神石、方阵、禁祸加护增强的武器技能，按开头的词认属性。 */
const SERIES = {
  fire: { normal: 'Inferno', magna: 'Ironflame', odious: 'Taboo Doomfire' },
  water: { normal: 'Hoarfrost', magna: 'Oceansoul', odious: 'Taboo Allowater' },
  earth: { normal: 'Terra', magna: 'Lifetree', odious: 'Taboo Famishgold' },
  wind: { normal: 'Ventosus', magna: 'Stormwyrm', odious: 'Taboo Dreadwind' },
  light: { normal: 'Zion', magna: 'Knightcode', odious: 'Taboo Banelight' },
  dark: { normal: 'Oblivion', magna: 'Mistfall', odious: 'Taboo Netherfell' },
};

const EL = REAL_ELEMENTS.join('|');
const HEAD = /((?:Main |Sub )?Aura)?(?:(?!Main Aura|Sub Aura)[^.|:★()]){0,60}?:? ?(\d)★(?: ?(?:Stage \d+ ?)?\((?:Level|lvl|Lv\.?) ?(\d+)\))?(?: Stage \d+(?: \(Level (\d+)\))?)?: ?/gi;
const EMPTY = /^\(?(?:blank|same as|no (?:additional|separate|0★|main|sub)|not listed|obtained at|none)\b[^)]*\)?\.?$/i;

/**
 * 超越之后每 10 级一段：210 级是第 1 段。突破的阶段接着往下数，5★ 是 5，超越 1 段是 6。
 * @param {number} stars 6 是超越
 * @param {number|null} [level]
 * @param {number} [from] 几级之后开始超越，召唤石是 200，角色是 100
 */
export const stageAt = (stars, level, from = 200) => (stars < 6 ? stars : 5 + Math.min(5, Math.max(1, Math.floor(((level ?? 0) - from) / 10))));

/** 拆成各个阶段：{part: 'main'|'sub', stage, text}，stage 见 stageAt。 */
export function splitStages(text) {
  const clean = text.replace(/\s*\n\s*/g, ' | ');
  const heads = [...clean.matchAll(HEAD)];
  if (heads.length === 0) return clean.trim() ? [{ part: 'main', stage: 0, text: clean.trim() }] : [];
  let part = 'main';
  return heads.map((head, i) => {
    const from = i === 0 ? 0 : heads[i - 1].index + heads[i - 1][0].length;
    const before = clean.slice(from, head.index) + head[0];
    if (/Sub Aura/i.test(before)) part = 'sub';
    else if (/Main Aura/i.test(before)) part = 'main';
    const body = clean.slice(head.index + head[0].length, heads[i + 1]?.index).replace(/[\s|]*(?:(?:Main|Sub) Aura(?: ?-)?)?[\s|]*$/i, '').trim();
    return { part, stage: stageAt(Number(head[2]), Number(head[3] ?? head[4] ?? 0)), text: body };
  });
}

/** 到了某个阶段的。一个都还没到的（资料从 3★ 写起），用最早的那个。 */
const reached = (stages, most) => {
  const found = stages.filter(({ stage }) => stage <= most);
  return found.length > 0 ? found : stages.slice(0, 1);
};

/** 练到最高时的说明；写着和前面一样的往回找。 @param {number} most 最多到哪个阶段 */
function topOf(stages, part, most) {
  const own = reached(stages.filter((stage) => stage.part === part && stage.text !== '' && !EMPTY.test(stage.text)), most);
  const top = own.at(-1);
  if (!top) return '';
  const [, more] = /^Same (?:as|effects)[^,.]*(?:, plus|,) (.+)$/i.exec(top.text) ?? [];
  if (more === undefined && !/^Same /i.test(top.text)) return top.text;
  const base = own.slice(0, -1).findLast(({ text }) => !/^Same /i.test(text))?.text ?? '';
  return more ? `${base} ${/^\d/.test(more) ? 'All allies gain ' : ''}${more}` : base;
}

/** 加护的一句。 @returns {import('../practice/grid.js').AuraLine[]|null} */
function readAuraLine(sentence, groups) {
  const [, percent, series] = /^(\d+(?:\.\d+)?)% boost to (.+?) weapon skills$/i.exec(sentence) ?? [];
  if (series) {
    return REAL_ELEMENTS.flatMap((element) =>
      Object.entries(SERIES[element]).flatMap(([kind, head]) => (new RegExp(`\\b${head}'s?`).test(series) ? { element, [kind]: Number(percent) } : [])),
    );
  }
  const several = new RegExp(`^(.+? boost to )(?:(all)|(${EL})(?:,? (?:and )?(${EL}))+) (?:Elemental )?(ATK|HP)$`, 'i').exec(sentence);
  if (several) {
    const [, , all, , , stat] = several;
    const key = /hp/i.test(stat) ? 'hp' : 'element';
    const elements = all ? ['any'] : REAL_ELEMENTS.filter((element) => new RegExp(`\\b${element}\\b`, 'i').test(sentence));
    return elements.map((element) => ({ element, mods: { [key]: Number.parseFloat(sentence) } }));
  }
  const chain = new RegExp(`^(\\d+)% boost to (${EL}) chain burst DMG$`, 'i').exec(sentence);
  if (chain) return [{ element: chain[2].toLowerCase(), mods: { chainDamage: Number(chain[1]) } }];
  // 「25%/60% boost to Wind Normal ATK」：满 HP 时的数值写在后面。
  const plain = sentence.replace(/^(\d+)%\/(\d+)% /, (_, low, high) => `${Math.max(low, high)}% `).replace(/\bNormal ATK\b/g, 'ATK').replace(/\bElemental ATK\b/g, 'ATK');
  const isNormal = /\bNormal ATK\b/.test(sentence);
  const read = readBoosts(plain, groups);
  if (!read) return null;
  const { attack, element: share, ...mods } = read.mods;
  const strength = (attack ?? 0) + (share ?? 0);
  const element = REAL_ELEMENTS.includes(read.among) ? read.among : 'any';
  return [{ element, mods: { ...mods, ...(strength && { [isNormal || (attack && !share) ? 'normal' : 'element']: strength }) } }];
}

/** 括号里写着还会变强的，例如禁祸石按祓除等级提升。用的是写在外面的、一定会有的数值。 */
const GROWS = /^Boost to specs based on/i;

/** @returns {{lines: import('../practice/grid.js').AuraLine[], text: string, unread: string[]}} */
function readAura(text) {
  const { line, groups } = fold(tidy(text));
  const lines = [];
  const unread = [];
  for (const sentence of sentences(line)) {
    unread.push(...groupsIn(sentence, groups).filter((group) => GROWS.test(group)));
    if (/^(?:⟦\d+⟧\s*)+$/.test(sentence)) continue;
    const read = readAuraLine(sentence, groups);
    if (read?.length > 0) lines.push(...read);
    else unread.push(unfold(sentence, groups));
  }
  return { lines, text, unread };
}

const COOLDOWN = /\bCooldown(?: on call)?:? ?(\d+) ?(?:turns?|T)\b\.?/i;
const OPENING = /\b(?:Initial cooldown|Ready in):? ?(\d+) ?(?:turns?|T)\b[^.]*\.?/i;

/**
 * @param {{aura: string, call: string}} summon
 * @param {{name?: string}} [context]
 * @param {number} [most] 突破到了哪个阶段，见 stageAt；没写就是练到最高
 */
export function readSummon({ aura, call }, context = {}, most = Infinity) {
  const auras = splitStages(aura);
  const calls = splitStages(call);
  const callText = topOf(calls, 'main', most);
  const all = reached(calls, most).map(({ text }) => text).join(' ');
  const last = (pattern) => [...all.matchAll(new RegExp(pattern, 'gi'))].at(-1)?.[1];
  const opening = last(OPENING);
  const recast = last(COOLDOWN);
  const body = [OPENING, COOLDOWN].reduce((words, pattern) => words.replace(new RegExp(pattern, 'gi'), ''), callText).replace(/\bHidden Effect: /gi, '').trim();
  const reading = readEffects(body, context);
  return {
    aura: readAura(topOf(auras, 'main', most)),
    // 副加护要突破到一定阶段才有。
    subAura: readAura(auras.some(({ part, stage }) => part === 'sub' && stage <= most) ? topOf(auras, 'sub', most) : ''),
    call: compact({
      ...reading,
      text: body,
      recast: /only be (?:summoned|called|used) once/i.test(all) ? null : recast ? Number(recast) : undefined,
      opening: opening ? Number(opening) : undefined,
    }),
  };
}

