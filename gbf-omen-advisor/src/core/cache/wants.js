/**
 * 练习场用得到服务器上的哪些文件：一场战斗要用的，或者一整类。
 *
 * 一样东西往往有几个文件都行，排在前面的先试，服务器上没有再试下一个。下载见 fetch-all.js。
 */
import { JOBS } from '../../data/game/motions.js';
import { genderOf } from '../motion/files.js';
import { sheetKey, splitKey } from './image-key.js';
import { isMotionName } from './motion-key.js';
import { keysOnServer } from './on-server.js';

/**
 * @typedef {object} Want
 * @property {'motion'|'picture'} type
 * @property {string[]} names  动画的名字，或者图片的键，最合适的在前面
 * @property {string} [weapon]  主角的动画里手上拿着哪把武器，要把它的图也下载下来
 * @property {boolean} [isBody] 是站在台上的人，没有就不会动
 *
 * @typedef {import('../motion/files.js').Clues} Clues
 * @typedef {import('../motion/catalog.js').Catalog} Catalog
 */

/** 最合适的没有时，再试这么多个。 */
const SPARE = 2;

const unique = (list) => [...new Set(list)];
/** 名字有的来自游戏的数据，不是动画的写法就不要。 @param {string[]} names @param {Partial<Want>} [more] @returns {Want[]} */
function motion(names, more = {}) {
  const known = unique(names).filter(isMotionName);
  return known.length > 0 ? [{ type: 'motion', names: known.slice(0, 1 + SPARE), ...more }] : [];
}
const body = (names, weapon) => motion(names, { isBody: true, ...(weapon && { weapon }) });
const picture = (...keys) => (keys.length > 0 ? [{ type: 'picture', names: keys }] : []);
/** 每种尺寸各一张。 */
const pictures = (kind, name, sizes) => sizes.flatMap((size) => picture(...keysOnServer(kind, name, [size]).slice(0, 1)));

/* ---------- 一场战斗 ---------- */

/** 主角的图是另一种，编号里有职业。 */
const portrait = (image) => (/^\d{6}_/.test(image) ? 'leader' : 'npc');

/** @param {Catalog} catalog @param {import('../practice/cast.js').Cast} cast @returns {Want[]} 先是人物，这样最先动起来 */
export function wantsOfBattle({ files }, { people, foes, summons, weapons, statuses }) {
  const images = (clues) => clues.images.slice(0, 1);
  const numbers = (count) => Array.from({ length: count }, (_, i) => i);
  return [
    ...people.flatMap(({ clues }) => body([...(clues.looks ?? []), ...files.character(clues)], genderOf(clues) && clues.weapon)),
    ...foes.flatMap(({ clues }) => body(files.boss(clues))),
    ...people.flatMap(({ clues }) => images(clues).flatMap((image) => pictures(portrait(image), image, ['raid_normal', 's']))),
    ...foes.flatMap(({ clues, background }) => [...images(clues).flatMap((image) => pictures('enemy', image, ['m', 's'])), ...(background ? pictures('background', background, ['']) : [])]),
    ...people.flatMap(({ clues, skills }) => [
      ...motion([...(clues.hits ?? []), ...files.hit(clues)]),
      ...motion([...(clues.charges ?? []), ...files.charge(clues)]),
      ...numbers(skills).flatMap((number) => motion(files.skill(clues, number))),
    ]),
    ...foes.flatMap(({ clues }) => [...motion(files.hit(clues)), ...files.specials(clues).flatMap((name) => motion([name]))]),
    ...summons.flatMap((clues) => [...images(clues).flatMap((image) => pictures('summon', image, ['m'])), ...(files.call(clues)[0] ?? []).flatMap((name) => motion([name]))]),
    ...weapons.flatMap((id, i) => pictures('weapon', id, i === 0 ? ['m', 'ls'] : ['m'])),
    ...people.flatMap(({ icons }) => icons.flatMap((icon) => pictures('ability', icon, ['m']))),
    ...statuses.flatMap((names) => picture(...names.slice(0, 1 + SPARE).flatMap((name) => keysOnServer('status', name)))),
  ];
}

/* ---------- 一整类 ---------- */

/** 角色：SSR 在前，其次是皮肤、SR、R，最后是别的；每种里新的在前。下到一半停了，也是常用的先有。 */
const RANKS = ['304', '371', '303', '302'];
const rankOf = (id) => (RANKS.includes(id.slice(0, 3)) ? RANKS.indexOf(id.slice(0, 3)) : RANKS.length);
const newestFirst = (ids) => unique(ids).sort((a, b) => rankOf(a) - rankOf(b) || Number(b) - Number(a));
/** 武器编号的第五个数字是 6 的是格斗，左右手各一张图，没有合在一起的。 */
const isMelee = (id) => id[4] === '6';
const inHand = (id) => (isMelee(id) ? [`${id}_1`, `${id}_2`] : [id]).flatMap((name) => picture(sheetKey(name)));
/** 进场的动画练习场还没有用到。 */
const isUsed = (name) => !name.startsWith('raid_appear_');
const each = (names) => names.filter(isUsed).flatMap((name) => motion([name]));
const jobOf = Object.fromEntries(Object.entries(JOBS).map(([job, code]) => [code, job]));

/** 主角的动画按职业起名，立绘按职业的编号。 @param {string} name 例如 `pld_sw_0_01` */
const ofLeader = (name) => {
  const [code, ...look] = name.split('_');
  return [...(jobOf[code] ? pictures('leader', [jobOf[code], ...look].join('_'), ['raid_normal', 's']) : []), ...motion([name])];
};

/** 一整类有哪几种。 */
export const GROUPS = ['characters', 'weapons', 'summons', 'bosses', 'enemies'];

/**
 * 一整类要用的文件，一个人的放在一起。
 * @param {Catalog} catalog
 * @param {(typeof GROUPS)[number]} group
 * @param {{weapons: string[], summons: string[], bosses: string[]}} listed 资料库里的武器、召唤石，策略库里的 Boss 是几号
 * @returns {Want[]}
 */
export function wantsOfGroup(catalog, group, listed) {
  const numbered = (kinds, head) => kinds.flatMap(catalog.idsOf).filter((id) => id.length === 10 && id.startsWith(head));
  const ofEnemy = (id) => [...pictures('enemy', id, ['m', 's']), ...each(catalog.motionsOf(id))];
  const bosses = new Set(listed.bosses);
  switch (group) {
    case 'characters':
      return [
        ...newestFirst(numbered(['npc'], '3')).flatMap((id) => [...catalog.artsOf(id).flatMap((art) => pictures('npc', art, ['raid_normal', 's'])), ...each(catalog.motionsOf(id))]),
        ...each(catalog.shared),
      ];
    case 'weapons':
      return [
        ...catalog.leaders.flatMap(ofLeader),
        ...each(catalog.shared),
        ...newestFirst([...listed.weapons, ...numbered(['sp', 'phit'], '10')]).flatMap((id) => [...pictures('weapon', id, ['m', 'ls']), ...inHand(id), ...each(catalog.motionsOf(id))]),
      ];
    case 'summons':
      return newestFirst([...listed.summons, ...numbered(['summon'], '20')]).flatMap((id) => [...pictures('summon', id, ['m']), ...each(catalog.motionsOf(id))]);
    case 'bosses':
      return [...bosses].flatMap(ofEnemy);
    default:
      return newestFirst(catalog.idsOf('enemy').filter((id) => !bosses.has(id))).flatMap(ofEnemy);
  }
}

/* ---------- 有多大 ---------- */

/** 平均一个多少 KB，动画是脚本和动作图加起来。取了一些真的文件量的，只用来估计。 */
const MOTIONS = { npc: 377, nsp: 661, ab_all: 117, ab: 129, phit: 82, sp: 156, summon: 609, enemy: 463, ehit: 78, esp: 149 };
const LEADER = 242;
const PICTURES = { 'npc/raid_normal': 10, 'npc/s': 28, 'leader/raid_normal': 10, 'leader/s': 27, 'weapon/m': 18, 'weapon/ls': 25, 'summon/m': 22, 'enemy/m': 13, 'enemy/s': 3, 'background/': 100 };
const SMALL = 5;

/** 大约要下多少。 @param {Want[]} wants @returns {number} 字节 */
export function sizeOf(wants) {
  const kilobytes = ({ type, names: [name] }) => {
    if (type === 'motion') return MOTIONS[/^(?:ab_all|[a-z]+)(?=_(?:\d{7}|[a-z]{2}_\d{4}))/.exec(name)?.[0]] ?? LEADER;
    const { kind, size } = splitKey(name);
    return PICTURES[`${kind}/${size}`] ?? SMALL;
  };
  return wants.reduce((sum, want) => sum + kilobytes(want), 0) * 1024;
}
