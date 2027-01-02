/**
 * 把 GBFAP 公开的资料做成扩展自带的两张表：服务器上有哪些战斗动画，资料库里的东西在游戏里是几号。
 *
 *   node tools/build-files.mjs GBFAP/json/data.json
 *
 * GBFAP 在 https://github.com/MizaGBF/GBFAP（MIT 许可），结果写在 src/data/game/，出处和许可见那里的 LICENSE.md。
 * 表里写着哪些名字，由 src/core/motion/catalog.js 来读。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createFiles } from '../src/core/motion/files.js';
import { CHARACTERS } from '../src/data/wiki/characters.js';
import { SUMMONS } from '../src/data/wiki/summons.js';
import { WEAPONS } from '../src/data/wiki/weapons.js';

const OUT = new URL('../src/data/game/', import.meta.url);
const SOURCE = '整理自 GBFAP（MIT 许可，见 LICENSE.md）。由 tools/build-files.mjs 生成，不要手改。';
/** 武器编号的第五个数字是种类。 */
const WEAPON_KINDS = ['sw', 'kn', 'sp', 'ax', 'wa', 'gu', 'me', 'bw', 'mc', 'kt'];
const NONE = '-';
/** 没有普攻特效时写的是这个，服务器上没有这个文件。 */
const NOTHING = 'phit_0000000000';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('用法：node tools/build-files.mjs <GBFAP 的 json/data.json>');
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, 'utf8'));
mkdirSync(OUT, { recursive: true });

/* ---------- 有哪些动画 ---------- */

/** 每一行是 [说明, 人物, 奥义动作, 普攻特效, [奥义]]。 */
const people = ['characters', 'partners', 'skins', 'styles'].flatMap((kind) => Object.entries(data[kind]));
const names = new Set();
const add = (name) => name && name !== NOTHING && names.add(name);
for (const [, { v, ab }] of [...people, ...Object.entries(data.job), ...Object.entries(data.weapons)]) {
  for (const [, look, , hit, charges] of v) [look, hit, ...charges].forEach(add);
  ab?.forEach(add);
}
// 召唤石的每一行也写着主角的动画，前面已经有了。
for (const [, { v }] of Object.entries(data.summons)) for (const [, , , , calls] of v) calls.forEach(add);
for (const [, { v, ra = [] }] of Object.entries(data.enemies)) [...v.flatMap(([, look, , hit, specials]) => [look, hit, ...specials]), ...ra].forEach(add);

const NUMBERED = /^(ab_all|raid_appear|[a-z]+)_(\d{7,10})(?:_(\w+))?$/;
const LEADER = /^([a-z][a-z\d]{2})_([a-z]{2})_([01]_\d\d)$/;
/** 编号 → 种类 → 编号后面的部分 */
const book = new Map();
const leaders = new Map();
const others = [];
const pushTo = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
for (const name of [...names].sort()) {
  const [, kind, id, rest = NONE] = NUMBERED.exec(name) ?? [];
  const [, job, weapon, look] = LEADER.exec(name) ?? [];
  if (kind) {
    if (!book.has(id)) book.set(id, new Map());
    pushTo(book.get(id), kind, rest);
  } else if (job) pushTo(leaders, `${job}_${weapon}`, look);
  else others.push(name);
}

/* ---------- 用的不是自己那一份的 ---------- */

const files = createFiles(names);
/** 没有写的、写着没有特效的，都不用比。 */
const same = (found, wanted) => !wanted || wanted === NOTHING || found === wanted;
const borrowed = [];
/** 按编号找出来的和资料里写的不一样时才记下来。 */
function compare(key, found, hit, charge) {
  if (same(found.hit, hit) && same(found.charge, charge)) return;
  borrowed.push([key, same(found.hit, hit) ? NONE : hit, ...(same(found.charge, charge) ? [] : [charge])].join(' '));
}
for (const [id, { v }] of people) {
  for (const [, look, , hit, charges] of v) {
    const clues = { images: [look.replace(/^npc_/, '')], looks: [look] };
    if (!look.startsWith(`npc_${id}`)) borrowed.push([`npc_${id}_01`, NONE, NONE, look].join(' '));
    compare(look, { hit: files.hit(clues)[0], charge: files.charge(clues)[0] }, hit, charges[0]);
  }
}
/** 武器：古兰和姬塔各一行，后面还有的是升到 200 级以后的样子，和第一次的一样处理。 */
for (const [id, { v }] of Object.entries(data.weapons)) {
  const kind = WEAPON_KINDS[Number(id[4])];
  v.slice(0, 2).forEach(([, , , hit, charges], gender) => {
    const clues = { images: [`${id}_01`], looks: [`any_${kind}_${gender}_01`], weapon: id };
    compare(`${id}_${gender}`, { hit: files.hit(clues)[0] ?? `phit_${kind}_0001`, charge: files.charge(clues)[0] ?? `sp_${kind}_01210001` }, hit, charges[0]);
  });
}

/* ---------- 写成文件 ---------- */

const KIND_ORDER = ['npc', 'nsp', 'phit', 'sp', 'ab_all', 'ab', 'summon', 'enemy', 'ehit', 'esp', 'raid_appear'];
const inOrder = (kinds) => [...kinds].sort(([a], [b]) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b));
const numbered = [...book].sort(([a], [b]) => Number(a) - Number(b)).map(([id, kinds]) => [id, ...inOrder(kinds).flatMap(([kind, rests]) => [kind, ...rests])].join(' '));
const jobs = Object.entries(data.job).flatMap(([id, { v }]) => LEADER.exec(v[0]?.[1] ?? '')?.[1] ? [`  ${id}: '${LEADER.exec(v[0][1])[1]}',`] : []);
writeFileSync(
  new URL('motions.js', OUT),
  `/** 游戏的图片服务器上有哪些战斗动画，${SOURCE} */

/** 一行一个编号，后面是每种动画的名字里编号以后的部分，\`${NONE}\` 是后面没有了：\`npc_3040036000_01\`、\`phit_3040036000\`。 */
export const NUMBERED = \`
${numbered.join('\n')}
\`;

/** 主角：职业和武器，后面是古兰（0）或姬塔（1）、配色。 */
export const LEADERS = \`
${[...leaders].map(([head, looks]) => [head, ...looks].join(' ')).join('\n')}
\`;

/** 几个人共用的。 */
export const SHARED = \`
${others.join('\n')}
\`;

/** 用的不是自己那一份的：人物的动画（或者武器和性别）、普攻特效、奥义、代替人物的动画，\`${NONE}\` 是按编号找。 */
export const BORROWED = \`
${[...new Set(borrowed)].join('\n')}
\`;

/** 职业 → 主角的动画名开头三个字。 */
export const JOBS = {
${jobs.join('\n')}
};
`,
);
console.log(`动画 ${names.size} 个，${numbered.length} 个编号；借用别人的 ${new Set(borrowed).size} 行；职业 ${jobs.length} 个`);

/* ---------- 资料库里的东西是几号 ---------- */

/** GBFAP 给每个编号写了一行检索用的字，\`/w\` 后面是 gbf.wiki 的页面名。 */
const pageOf = (id) => /^\/w (\S+)/.exec(data.lookup[id] ?? '')?.[1];
const LISTS = [
  ['characters', CHARACTERS, [data.characters, data.partners]],
  ['weapons', WEAPONS, [data.weapons]],
  ['summons', SUMMONS, [data.summons]],
];
const lists = LISTS.map(([kind, entries, sources]) => {
  const byPage = new Map();
  // 一页上有好几件的（例如六种属性的同名武器），编号小的在前。
  for (const id of sources.flatMap(Object.keys).sort()) if (pageOf(id)) pushTo(byPage, pageOf(id), id);
  const found = entries.flatMap(({ id }) => (byPage.has(id.replaceAll(' ', '_')) ? [[id, byPage.get(id.replaceAll(' ', '_'))]] : []));
  const several = found.filter(([, ids]) => ids.length > 1);
  console.log(`${kind}：资料库 ${entries.length} 个，对上 ${found.length} 个；一页有好几件的 ${several.length} 个；没对上：${entries.filter(({ id }) => !byPage.has(id.replaceAll(' ', '_'))).map(({ id }) => id).join('、') || '没有'}`);
  return `  ${kind}: {\n${found.map(([id, ids]) => `    ${JSON.stringify(id)}: '${ids.join(' ')}',\n`).join('')}  },\n`;
});
writeFileSync(new URL('ids.js', OUT), `/** 资料库里的编号（gbf.wiki 的页面名）→ 游戏里的编号，有好几件时用空格隔开。${SOURCE} */\nexport const GAME_IDS = {\n${lists.join('')}};\n`);
