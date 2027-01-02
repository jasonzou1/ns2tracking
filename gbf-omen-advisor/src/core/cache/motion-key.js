/**
 * 从地址或文件路径认出战斗动画：一个脚本（怎么动）加上一到几张动作图（画面拆成的碎片）。
 *
 * 游戏的地址是 ……/assets/<版本>/js/cjs/npc_3040036000_01.js 和 ……/assets/img/sp/cjs/npc_3040036000_01.png。
 * 别的网站（例如中文 wiki 的动画播放器）用的也是这些文件，文件名不变，所以不看是哪个网站的，只看名字。
 */

/** 人物、奥义、敌人、特殊技、命中、技能、召唤、连锁的动画怎么起名。照着游戏里两万多个文件名核对过。 */
const NAMES = [
  /^(?:npc|nsp|sp|summon)_\d{10}(?:_\w+)?$/,
  // 没有专属奥义的武器，同一种共用一个，例如 `sp_ax_01210001`。
  /^sp_[a-z]{2}_\d+(?:_\w+)?$/,
  /^(?:enemy|esp|ehit|raid_appear)_\d{7}(?:_\w+)?$/,
  /^ab_(?:all_)?(?:\d+|enemy_action)(?:_\w+)?$/,
  /^(?:phit|burst|raid_effect)_\w+$/,
  // 主角：三个字的职业（例如 `war`、`mu1`）、武器种类、古兰或姬塔、配色。
  /^[a-z][a-z\d]{2}_(?:sw|kn|sp|ax|wa|gu|me|bw|mc|kt)_[01]_\d\d(?:_\w+)?$/,
];
const SCRIPT_FILE = /^(\w+)\.js$/i;
/** 地址里的版本是上线时间，越大越新。 */
const VERSION = /^\d{10}$/;
/** 同名的清单文件，只写着要哪些图。 */
const LISTS = 'manifest';

/** 维基会把文件名的第一个字母变成大写。 */
export const lowerFirst = (name) => name.slice(0, 1).toLowerCase() + name.slice(1);

/** @param {string} name 不带扩展名 */
export const isMotionName = (name) => NAMES.some((pattern) => pattern.test(name));

/**
 * @param {string} address
 * @returns {{name: string, version: number}|null} 不是动画的脚本时是 null；地址里没写版本的算最旧
 */
export function motionOf(address) {
  const [path] = String(address).replaceAll('\\', '/').split(/[?#]/);
  const parts = path.split('/');
  const name = lowerFirst(SCRIPT_FILE.exec(parts.at(-1))?.[1] ?? '');
  if (!isMotionName(name) || parts.includes(LISTS)) return null;
  return { name, version: Number(parts.find((part) => VERSION.test(part)) ?? 0) };
}
