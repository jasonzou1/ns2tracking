/**
 * 读 CSV：第一行是列名，之后每行一个对象。引号里可以有逗号和换行，两个引号连写表示一个引号。
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function readCsv(text) {
  const [names = [], ...rows] = cells(text.replace(/^\uFEFF/, ''));
  return rows.filter((row) => row.some(Boolean)).map((row) => Object.fromEntries(names.map((name, i) => [name.trim(), row[i] ?? ''])));
}

function cells(text) {
  const rows = [[]];
  // 每次读一格：带引号的整格，或者一直到逗号、换行为止；后面跟着的分隔符决定换不换行。
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|\r|$)/gy;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (!match) throw new SyntaxError(`CSV 第 ${rows.length} 行的引号没有配对`);
    const [, quoted, plain, end] = match;
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end === '') break;
    if (end !== ',') rows.push([]);
  }
  return rows;
}
