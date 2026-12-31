/**
 * 从地址或文件路径认出是游戏里的哪张图。
 *
 * 游戏的图片地址长这样：……/assets/img/sp/assets/npc/raid_normal/3040036000_01.jpg，
 * 中间依次是种类、尺寸和编号。`img_mid`、`img_low` 是同一张图的低画质版。
 */

/** 用得到的图片。`folder` 是地址里的位置，后面一定是「尺寸/编号」或者「编号」。 */
const KINDS = [
  { kind: 'npc', folder: 'assets/npc', isSized: true },
  { kind: 'leader', folder: 'assets/leader', isSized: true },
  { kind: 'weapon', folder: 'assets/weapon', isSized: true },
  { kind: 'summon', folder: 'assets/summon', isSized: true },
  { kind: 'enemy', folder: 'assets/enemy', isSized: true },
  { kind: 'ability', folder: 'ui/icon/ability', isSized: true },
  { kind: 'status', folder: 'ui/icon/status', isSized: true, prefix: 'status_' },
  { kind: 'skill', folder: 'ui/icon/skill', isSized: false },
  { kind: 'background', folder: 'raid/bg', isSized: false },
];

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
  const parts = path.split('/').filter(Boolean);
  const name = IMAGE_FILE.exec(parts.at(-1) ?? '')?.[1];
  if (!name) return null;

  const quality = parts.map((part) => QUALITIES[part]).findLast((value) => value !== undefined) ?? QUALITIES.img;
  for (const { kind, folder, isSized, prefix = '' } of KINDS) {
    const folders = folder.split('/');
    const start = parts.length - 1 - (isSized ? 1 : 0) - folders.length;
    if (start < 0 || folders.some((part, i) => parts[start + i] !== part)) continue;
    return toKey(kind, isSized ? parts.at(-2) : '', name.slice(name.startsWith(prefix) ? prefix.length : 0), quality);
  }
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
