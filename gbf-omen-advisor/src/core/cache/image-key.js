/**
 * 从地址或文件路径认出是游戏里的哪张图。
 *
 * 游戏的图片地址长这样：……/assets/img/sp/assets/npc/raid_normal/3040036000_01.jpg，
 * 中间依次是种类、尺寸和编号。`img_mid`、`img_low` 是同一张图的低画质版。
 */

/**
 * 用得到的图片。`folder` 是地址里的位置，后面一定是「尺寸/编号」或者「编号」。
 * 写了 `prefix` 的，文件名要以它开头，编号里去掉它。
 * @type {{kind: string, label: string, folder: string, isSized: boolean, prefix?: string}[]}
 */
const KINDS = [
  { kind: 'npc', label: '角色', folder: 'assets/npc', isSized: true },
  { kind: 'leader', label: '主角', folder: 'assets/leader', isSized: true },
  { kind: 'weapon', label: '武器', folder: 'assets/weapon', isSized: true },
  { kind: 'summon', label: '召唤石', folder: 'assets/summon', isSized: true },
  { kind: 'enemy', label: '敌人', folder: 'assets/enemy', isSized: true },
  { kind: 'sheet', label: '敌人的动作图', folder: 'cjs', isSized: false, prefix: 'enemy_' },
  { kind: 'quest', label: '副本', folder: 'quest/assets', isSized: true },
  { kind: 'background', label: '战斗背景', folder: 'raid/bg', isSized: false },
  { kind: 'ability', label: '技能图标', folder: 'ui/icon/ability', isSized: true },
  { kind: 'status', label: '状态图标', folder: 'ui/icon/status', isSized: true, prefix: 'status_' },
  { kind: 'skill', label: '武器技能图标', folder: 'ui/icon/skill', isSized: false },
  { kind: 'total', label: '武器盘合计的图标', folder: 'ui/icon/weapon_skill_label', isSized: false },
  { kind: 'augment', label: '禁祸技能图标', folder: 'ui/icon/augment_skill', isSized: false },
  { kind: 'bonus', label: '神器技能图标', folder: 'ui/icon/bonus', isSized: false },
  { kind: 'artifact', label: '神器', folder: 'assets/artifact', isSized: true },
  { kind: 'job', label: '职业图标', folder: 'ui/icon/job', isSized: false },
];
/** 道具又分很多类，编号会重复，所以类也算进编号里：`assets/item/article/s/215.jpg` 是 `article/215`。 */
const ITEM = { kind: 'item', label: '道具', folder: ['assets', 'item'] };
/** 种类 → 中文名。 @type {Record<string, string>} */
export const IMAGE_LABELS = Object.fromEntries([...KINDS, ITEM].map(({ kind, label }) => [kind, label]));
/** 皮肤的立绘多套一层文件夹。 */
const SKIN_FOLDER = 'skin';

/** 单独一张图没有文件夹可看时，靠编号开头认：30 角色、10 武器、20 召唤石、七位数字是敌人。 */
const NAMED = [
  { kind: 'npc', pattern: /^30[1-4]0\d{6}(?:_|$)/ },
  { kind: 'weapon', pattern: /^10[1-4]0\d{6}(?:_|$)/ },
  { kind: 'summon', pattern: /^20[1-4]0\d{6}(?:_|$)/ },
  { kind: 'enemy', pattern: /^\d{7}(?:_|$)/ },
];

const QUALITIES = { img: 2, img_mid: 1, img_low: 0 };
const IMAGE_FILE = /^(.+)\.(?:jpe?g|png|webp|gif)$/i;
const GAME_HOST = /granbluefantasy|\bgbf\b/i;

/**
 * @typedef {object} ImageKey
 * @property {string} key     `种类/尺寸/编号`，存图和找图都用它
 * @property {string} kind
 * @property {string} size    没有尺寸的是空字符串
 * @property {string} name    编号，角色带着立绘，例如 `3040036000_01`
 * @property {number} quality 0～2，同一张图留画质最高的
 */

/** @returns {ImageKey|null} 不是游戏的图片，或者用不到 */
export function imageKeyOf(address) {
  const [path] = String(address).replaceAll('\\', '/').split(/[?#]/);
  const host = /^[a-z]+:\/\/([^/]+)/i.exec(path)?.[1];
  if (host && !GAME_HOST.test(host)) return null;
  const parts = path.split('/').filter((part) => part && part !== SKIN_FOLDER);
  const name = IMAGE_FILE.exec(parts.at(-1) ?? '')?.[1];
  if (!name) return null;

  const quality = parts.map((part) => QUALITIES[part]).findLast((value) => value !== undefined) ?? QUALITIES.img;
  for (const { kind, folder, isSized, prefix = '' } of KINDS) {
    const folders = folder.split('/');
    const start = parts.length - 1 - (isSized ? 1 : 0) - folders.length;
    if (start < 0 || !name.startsWith(prefix) || folders.some((part, i) => parts[start + i] !== part)) continue;
    return toKey(kind, isSized ? parts.at(-2) : '', name.slice(prefix.length), quality);
  }
  const item = parts.findIndex((part, i) => part === ITEM.folder[0] && parts[i + 1] === ITEM.folder[1]);
  const group = item < 0 ? '' : parts.slice(item + ITEM.folder.length, -2).join('/');
  if (group) return toKey(ITEM.kind, parts.at(-2), `${group}/${name}`, quality);
  // 从网页上一张一张存下来的图，只剩文件名。
  const found = host ? null : NAMED.find(({ pattern }) => pattern.test(name));
  return found ? toKey(found.kind, '', name, quality) : null;
}

const toKey = (kind, size, name, quality) => ({ key: `${kind}/${size}/${name}`, kind, size, name, quality });

const SIGNATURES = [
  { type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { type: 'image/gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { type: 'image/webp', bytes: [0x52, 0x49, 0x46, 0x46] },
];

/** 看开头几个字节是不是图片，返回类型。扩展名不可信，游戏里 .jpg 的内容可能是 webp。 */
export const imageTypeOf = (bytes) => SIGNATURES.find((signature) => signature.bytes.every((byte, i) => bytes[i] === byte))?.type ?? null;
