/**
 * 把武器技能的效果量表（一行是一个等级的一个数值）整理成每种技能、每种大小一条。
 *
 * 只收随技能等级变化的数值。按 HP 列出来的那些不收，它们按公式算得出来；不随等级变的写在 skill-kinds.js 里。
 */

import { TABLE_LEVELS } from '../damage/weapon-skills.js';

/** 表格里的乘区 → 受哪种加护增强，见 skill-kinds.js。 */
const FRAMES = { Normal: ['normal'], Omega: ['magna'], 'Normal & Omega': ['normal', 'magna'], EX: ['ex'], Taboo: ['odious'], Odious: ['odious'], '': [] };

/**
 * @typedef {object} SkillRow 一种技能的一种大小
 * @property {string} kind     wiki 上的名字，例如 Might
 * @property {('normal'|'magna'|'ex'|'odious')[]} frames 空的是和乘区无关
 * @property {string} [size]   small、medium、big、big II、massive、unworldly、ancestral
 * @property {(number|null)[][]} [values] 每种效果一行，按 TABLE_LEVELS 的等级；表里没有的是 null，最后的 null 省略
 * @property {number} [coefficient] 浑身公式里的系数
 */

/** 「0.4%Verification needed.」「105,000」这样的写法都有；问号和短横是没有数据。 */
function numberIn(text) {
  const found = /-?\d[\d,]*(?:\.\d+)?/.exec(text ?? '')?.[0];
  return found === undefined ? null : Number(found.replaceAll(',', ''));
}

/** 原表把等级写低了一档的：和它自己按 HP 列出来的数值对不上，往后挪一档就全部吻合。 */
const SHIFTED = new Set(['Bastion']);

/** 某个 HP 时的数值。 */
const isByHp = (notes) => /\bat HP\b|^HP (?:\d|<)/.test(notes);
/** 只有一把武器用的、写法和别的不一样的。 */
const isOddOne = (notes) => /\bvariant\b|\bis not a standard\b/i.test(notes);

/**
 * 一种技能有几种效果时，表格要么先列完第一种的各个等级再列第二种，要么每个等级依次列出每一种。
 * 等级不变是换了一种效果；变高时，交替列的回到第一种；变低就是从头列下一种。
 * @param {[number, number|null][]} cells 第几个等级、数值
 */
function seriesOf(cells) {
  const isAlternate = cells.some(([column], i) => i > 0 && column === cells[i - 1][0]);
  const series = [];
  let at = 0;
  cells.forEach(([column, value], i) => {
    const before = cells[i - 1]?.[0] ?? -1;
    if (column === before || column < before) at += 1;
    else if (isAlternate) at = 0;
    series[at] ??= TABLE_LEVELS.map(() => null);
    series[at][column] = value;
  });
  return series;
}

const trimmed = (values) => values.slice(0, values.findLastIndex((value) => value !== null) + 1);

/**
 * @param {Record<string, string>[]} rows 见 csv.js，要有 skill_name、frame、size、skill_level、value_text、notes
 * @returns {{entries: SkillRow[], problems: string[]}}
 */
export function readSkillRows(rows) {
  const found = new Map();
  const problems = [];
  for (const { skill_name: kind, frame, size, skill_level: level, value_text: text, notes } of rows) {
    if (isByHp(notes) || isOddOne(notes)) continue;
    const frames = FRAMES[frame];
    if (!frames) {
      if (frame !== 'Sephira') problems.push(`${kind}：不认识的乘区「${frame}」`);
      continue;
    }
    const key = [kind, frame, size].join('|');
    if (!found.has(key)) found.set(key, { kind, frames, size: size.replace(/ \(IV\)$/, '').replace(/^\w/, (letter) => letter.toLowerCase()), cells: [], coefficient: undefined });
    const entry = found.get(key);
    if (/^Stamina coefficient/.test(notes)) entry.coefficient = numberIn(text);
    const column = TABLE_LEVELS.indexOf(Number(level || NaN)) + (SHIFTED.has(kind) ? 1 : 0);
    if (TABLE_LEVELS[column] && level) entry.cells.push([column, numberIn(text)]);
  }
  const entries = [...found.values()].flatMap(({ size, cells, coefficient, ...entry }) => {
    const values = seriesOf(cells).map(trimmed);
    if (coefficient === undefined && values.every(({ length }) => length === 0)) return [];
    return { ...entry, ...(size && { size }), ...(coefficient === undefined ? { values } : { coefficient }) };
  });
  return { entries, problems };
}
