/**
 * 文本预处理：游戏文本可能是日文、英文，也可能是汉化插件翻译后的中文，
 * 还夹着 HTML 标签和全角字符。这里统一成便于匹配的形式，并把数字解析出来。
 */

const ENTITIES = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&amp;': '&' };

/** 去标签、全角转半角、合并空白；`<br>` 会变成换行。 */
export function normalizeText(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:nbsp|lt|gt|quot|amp|#0?39);/gi, (entity) => ENTITIES[entity.toLowerCase()] ?? ' ')
    .normalize('NFKC')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

/** 名字只留下字母、假名、汉字和数字，用来对上不同的写法（全角、间隔号、`Lv200` 前缀）。 */
export function nameKey(text) {
  return normalizeText(text)
    .toLowerCase()
    .replace(/^lv\.?\s*\d+/, '')
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

const KANJI_DIGITS = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

/** 把「一つ」「两次」这类量词前的汉字数字换成阿拉伯数字，其余汉字不动。 */
export function digitizeKanji(text) {
  return text.replace(/[一两二三四五六七八九十](?=(?:回|つ|個|个|次|种|種|ヒット))/g, (char) => KANJI_DIGITS[char]);
}

const UNITS = [
  { pattern: '億|亿', scale: 1e8 },
  { pattern: '千万', scale: 1e7 },
  { pattern: '百万', scale: 1e6 },
  { pattern: '万|萬', scale: 1e4 },
  { pattern: '(?:million|mil|m)(?![a-z])', scale: 1e6 },
  { pattern: '(?:billion|bil|b)(?![a-z])', scale: 1e9 },
  { pattern: '(?:thousand|k)(?![a-z])', scale: 1e3 },
];
const UNIT_SOURCE = UNITS.map((unit) => unit.pattern).join('|');
const NUMBER_SOURCE = `((?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)(?:\\s?(${UNIT_SOURCE}))?`;

function scaleOf(unit) {
  if (!unit) return 1;
  return UNITS.find(({ pattern }) => new RegExp(`^(?:${pattern})$`, 'i').test(unit)).scale;
}

/**
 * 找出文本里的所有数字，连同位置。`1億2000万` 会合并成一个数。
 * @returns {{value: number, start: number, end: number}[]}
 */
export function findNumbers(text) {
  const found = [];
  for (const match of text.matchAll(new RegExp(NUMBER_SOURCE, 'gi'))) {
    const value = Math.round(Number(match[1].replaceAll(',', '')) * scaleOf(match[2]) * 1000) / 1000;
    const start = match.index;
    const end = start + match[0].length;
    const previous = found.at(-1);
    if (previous?.scaled && previous.end === start && match[2] && value < previous.value) {
      previous.value += value;
      previous.end = end;
    } else {
      found.push({ value, start, end, scaled: Boolean(match[2]) });
    }
  }
  return found.map(({ value, start, end }) => ({ value, start, end }));
}

/** 数字抹成 `#` 后的文本，用来认出「同一条件、不同进度」。 */
export function textPattern(text) {
  return normalizeText(text)
    .replace(new RegExp(NUMBER_SOURCE, 'gi'), '#')
    .replace(/#+/g, '#')
    .toLowerCase();
}
