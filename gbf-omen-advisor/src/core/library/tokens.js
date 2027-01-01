/**
 * wiki 的英文说明先整理成好认的样子：统一写法，把括号折叠起来，再拆成句子和列表。
 *
 * 说明里的括号会套好几层，例如「10% ATK Down (Stackable / Max: 40%) (Strength: 10%, Duration: 180 seconds)」。
 * 折叠之后变成「10% ATK Down ⟦0⟧ ⟦1⟧」，逗号和句号就不会和括号里的混在一起。
 */

const [OPEN, CLOSE] = ['⟦', '⟧'];
const GROUP = /⟦(\d+)⟧/g;

const SPELLINGS = [
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"],
  // 名字里的「...」和音符不是句子的结尾。
  [/\.{3,}/g, '…'],
  [/ ?[♪☆★♡♥](?=[\s.,)]|$)(?<!\d[★☆])/g, ''],
  // 带句点的缩写会被当成句子结束，先去掉句点。
  [/\bC\.\s?A\./g, 'CA'],
  [/\bN\.\s?A\./g, 'NA'],
  [/\bS\.\s?A\./g, 'SA'],
  [/\bC\.\s?B\./g, 'CB'],
  [/\bD\.\s?A\./g, 'DA'],
  [/\bT\.\s?A\./g, 'TA'],
  [/\bSupp\./g, 'Supplemental'],
  [/\bRes\./g, 'Res'],
  [/\b([Ll]vl|vs|[Aa]pprox|[Mm]in|[Mm]ax)\. (?=[a-z\d])/g, '$1 '],
  [/\bNo\. ?(?=\d)/g, 'No '],
  // 千位分隔的逗号。
  [/(\d),(?=\d{3}(?!\d))/g, '$1'],
  [/\[/g, '('],
  [/\]/g, ')'],
  // 同一样东西的几种叫法。
  [/\b(?:the )?main character\b/gi, 'MC'],
  [/\bcharge attack\b/gi, 'CA'],
  [/\bdamage\b/gi, 'DMG'],
  [/\bnormal attack DMG\b/gi, 'NA DMG'],
  [/\bspecial attack DMG\b/gi, 'SA DMG'],
  [/ until (?:the )?end of (?:the )?turn\b/gi, ' (Duration: 1 turn)'],
  // 上限写在句子最后的，挪到它说的那一项后面：「300% DMG to a foe upon normal attacks (DMG cap: 290000)」。
  [/(\bDMG to (?:a|all|random) foes?)((?: (?:and|upon|when|at|if|after)\b)[^().;:/]*) (\(DMG cap: [^()]*\))/gi, '$1 $3$2'],
  [/(\brestore HP)( [^().;:/]*) (\(Healing cap: [^()]*\))/gi, '$1 $3$2'],
  // 护盾的量写在名字后面的：「Shield worth 70% of caster's max HP (Max: 4000)」；括号里写过的不再写一遍。
  [/(\)) worth \d+% of [\w' ]+? max HP(?: \(Max: \d+\))?/gi, '$1'],
  [/\b(?:an? )?shield(?: effect)? worth (\d+(?:% of [\w' ]+? max HP)?)(?: \((Max: \d+)\))?/gi, (_, amount, most) => `Shield (Strength: ${amount}${most ? `, ${most}` : ''})`],
  // 说明写在破折号后面的：「Erwachen — ATK is boosted; Strength: 50%; Duration: 1 turn」。
  [/ — ([A-Z][^.—()]*\bDuration: [^.—()]*)/g, ' ($1)'],
];
/** wiki 自己加的注解，和效果无关。 */
const REMARKS = [
  /;?\s*["']*\w+["']* is an unofficial name used by the wiki[^.)]*\.?/gi,
  /\s*Its actual in-game name is [^.)]*\.?["']?/gi,
  /\s*Applied during the attack phase\s*[;.,]?/gi,
  /\s*[;.,]?\s*on (?:the|your|his|her) next turn, (?:it|they)'?(?:ll| will) have [\w./ -]+ turns? remaining\s*\.?/gi,
];

/** 漏了句号的，强化说明会和前一句粘在一起。去掉注解之后再看。 */
const UNFINISHED = /(?<=[^\s.:;,/(]) (?=Additional effects? at \d★:|At (?:\d★|level \d+|lvl \d+):|Reset [A-Z][\w' -]*? lvl\b)/g;

export function tidy(text) {
  let result = text;
  for (const [pattern, better] of SPELLINGS) result = result.replace(pattern, better);
  for (const pattern of REMARKS) result = result.replace(pattern, '');
  return result.replace(/\s+/g, ' ').replace(UNFINISHED, '. ').trim();
}

/** @returns {{line: string, groups: string[]}} groups 是最外层括号里的文字，里面可能还有括号 */
export function fold(text) {
  let line = '';
  let inside = '';
  let depth = 0;
  const groups = [];
  const close = () => {
    line += `${OPEN}${groups.length}${CLOSE}`;
    groups.push(inside.trim());
    inside = '';
  };
  for (const char of text) {
    if (char === '(') {
      if (depth > 0) inside += char;
      depth += 1;
    } else if (char === ')') {
      // 多出来的右括号不管它。
      if (depth === 0) continue;
      depth -= 1;
      if (depth === 0) close();
      else inside += char;
    } else if (depth > 0) inside += char;
    else line += char;
  }
  // 抄漏了右括号，剩下的都算括号里的。
  if (depth > 0) close();
  return { line, groups };
}

/** 折叠的反操作，显示原文用。 */
export const unfold = (line, groups) => line.replace(GROUP, (_, index) => `(${groups[index]})`);

/** 这一段用到了哪几个括号。 */
export const groupsIn = (line, groups) => [...line.matchAll(GROUP)].map(([, index]) => groups[index]);
export const withoutGroups = (line) => line.replace(GROUP, ' ').replace(/\s+/g, ' ').replace(/ (?=[,.;:'])/g, '').trim();

/**
 * 折叠好的文字拆成句子。单独成句的括号自己算一句，例如「(Can't recast.)」。
 * @returns {string[]}
 */
export const sentences = (line) =>
  line
    // 「Inflict Blinded ⟦0⟧ Gain 10% Uplifted ⟦1⟧」：漏了句号。
    .replace(/(?<=[^\s.!?:;,/] ?⟦\d+⟧) (?=(?:(?:Also )?(?:gain|inflict|restore|remove|deal)|All (?:\w+ )?allies (?:gain|restore)) )/gi, (gap, at, all) => (/^[A-Z]/.test(all.slice(at + 1)) ? '. ' : gap))
    // 句号后面的括号自成一句，和下一句之间也要断开。
    .replace(/(^|[.!?])\s*((?:⟦\d+⟧[.\s]*)+)(?=[A-Z"+\d~]|$)/g, (all, before, marks) => `${before} ${marks.replace(/⟦\d+⟧/g, '$&.').replace(/\.[.\s]*\./g, '.')} `)
    .split(/(?<=[.!?])\s+|\s+\|\s+/)
    .map((sentence) => sentence.replace(/[.!?;]+$/, '').trim())
    .filter((sentence) => sentence && sentence !== '-');

/** 「A, B, and C」「A; B」拆成几项。 */
export const listItems = (line) =>
  line
    .split(/\s*[,;]\s*(?:and\s+(?:also\s+)?|then\s+|or\s+)?|\s+(?:and|or|plus)\s+(?:also\s+)?(?=[A-Z0-9+?"~]|a random |random |one |additional )/)
    .map((item) => item.trim())
    .filter(Boolean);
