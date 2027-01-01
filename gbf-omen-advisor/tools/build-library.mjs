/**
 * 把 wiki 导出的表格做成扩展自带的资料库。
 *
 *   node tools/build-library.mjs characters.csv weapons.csv summons.csv weapon_skill_multipliers.csv
 *
 * 结果写在 src/data/wiki/，每个条目一行，方便看出每次更新改了什么。
 * 数据的出处和许可见 src/data/wiki/LICENSE.md。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readCsv } from '../src/core/library/csv.js';
import { readRows } from '../src/core/library/entries.js';

const OUT = new URL('../src/data/wiki/', import.meta.url);
const TITLES = { characters: 'SSR 角色', weapons: 'SSR 武器', summons: 'SSR 召唤石', skills: '武器技能的效果量' };

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('用法：node tools/build-library.mjs <CSV 文件…>');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
for (const file of files) {
  const { kind, entries, problems } = readRows(readCsv(readFileSync(file, 'utf8')));
  for (const problem of problems) console.log(`· ${problem}`);
  if (!kind) continue;
  const header = `/** ${TITLES[kind]}，整理自 gbf.wiki（CC BY-NC-SA 4.0，见 LICENSE.md）。由 tools/build-library.mjs 生成，不要手改。 */\n`;
  const body = entries.map((entry) => `  ${JSON.stringify(entry)},\n`).join('');
  writeFileSync(new URL(`${kind}.js`, OUT), `${header}export const ${kind.toUpperCase()} = [\n${body}];\n`);
  console.log(`${TITLES[kind]}：${entries.length} 条，发现 ${problems.length} 个问题`);
}
