/**
 * 导入缓存里的图片时给玩家看的说明：该选哪个文件夹，导入的结果，不行时怎么办。
 * 插件自己打不开那个文件夹，也不知道玩家有没有改过位置，写的是默认的地方。
 */

/** 浏览器报的名字 → 每种系统里的文件夹。别的浏览器也都说自己是 Chromium，所以它单独处理。 */
const BROWSERS = {
  'Google Chrome': { windows: 'Google\\Chrome', mac: 'Google/Chrome', linux: 'google-chrome' },
  'Microsoft Edge': { windows: 'Microsoft\\Edge', mac: 'Microsoft Edge', linux: 'microsoft-edge' },
  Brave: { windows: 'BraveSoftware\\Brave-Browser', mac: 'BraveSoftware/Brave-Browser', linux: 'BraveSoftware/Brave-Browser' },
  Chromium: { windows: 'Chromium', mac: 'Chromium', linux: 'chromium' },
};

/** 让浏览器的缓存放得更多的启动参数，这是它认得的最大值，约 2 GB。 */
const LARGER = '--disk-cache-size=2147483647';

/**
 * 每种系统：缓存在哪，怎么在选文件夹的窗口里填进去，怎么复制一份出来；
 * 缓存最多放多少，Windows 上太小，要教怎么放大。
 */
const SYSTEMS = {
  Windows: {
    most: '320 MB',
    larger: LARGER,
    folderOf: ({ windows }) => `%LOCALAPPDATA%\\${windows}\\User Data\\Default\\Cache\\Cache_Data`,
    paste: '粘贴到窗口最上面的地址栏，按回车，再点右下角的按钮',
    commandOf: ({ windows }) => `robocopy "%LOCALAPPDATA%\\${windows}\\User Data\\Default\\Cache\\Cache_Data" "%USERPROFILE%\\Downloads\\gbf-cache" /R:0 /W:0`,
    run: '按 Win + R，粘贴，按回车',
  },
  macOS: {
    most: '1.25 GB',
    folderOf: ({ mac }) => `~/Library/Caches/${mac}/Default/Cache/Cache_Data`,
    paste: '按 ⌘ ⇧ G，粘贴，按回车，再点右下角的按钮',
    commandOf: ({ mac }) => `cp -R "$HOME/Library/Caches/${mac}/Default/Cache/Cache_Data" "$HOME/Downloads/gbf-cache"`,
    run: '打开「终端」，粘贴，按回车',
  },
  Linux: {
    most: '1.25 GB',
    folderOf: ({ linux }) => `~/.cache/${linux}/Default/Cache/Cache_Data`,
    paste: '按 Ctrl + L，粘贴，按回车',
    commandOf: ({ linux }) => `cp -R "$HOME/.cache/${linux}/Default/Cache/Cache_Data" "$HOME/Downloads/gbf-cache"`,
    run: '打开终端，粘贴，按回车',
  },
};

/** 浏览器会在名单里混进一个假的名字，例如 `Not;A=Brand`。 */
const FAKE_BRAND = /not.*brand/i;

/**
 * @param {{platform?: string, brands?: {brand: string}[]}} [agent] navigator.userAgentData
 * @returns {{folder: string, paste: string, command: string, run: string, most: string, larger?: string}|null} 不认得这个浏览器或者系统时是 null
 */
export function cacheFolderOf({ platform = '', brands = [] } = {}) {
  const names = brands.map(({ brand }) => brand).filter((brand) => !FAKE_BRAND.test(brand));
  const name = names.find((brand) => brand !== 'Chromium') ?? names[0];
  if (!Object.hasOwn(SYSTEMS, platform) || !Object.hasOwn(BROWSERS, name ?? '')) return null;
  const { folderOf, commandOf, ...rest } = SYSTEMS[platform];
  const browser = BROWSERS[name];
  return { ...rest, folder: folderOf(browser), command: commandOf(browser) };
}

/** @typedef {import('./read-cache.js').Progress & {saved: number, savedMotions: number, unsaved?: number}} Imported 找到几个、新存了几个、几个没存进去 */

/** @param {{found: number, motions: number}} progress */
const countsOf = ({ found, motions }) => [`${found} 张图`, motions > 0 && `${motions} 个动画`].filter(Boolean).join('、');

/** @param {Imported} progress */
export const describeProgress = (progress) => `看过 ${progress.seen} 项，找到 ${countsOf(progress)}……`;

/**
 * 导入完说明结果；一张都没有时说明最可能的原因。
 * @param {Imported} progress
 * @returns {{text: string, isLocked: boolean}} isLocked 是文件多半正被浏览器占用，要先复制一份
 */
export function describeResult(progress) {
  const { seen, found, motions, saved, savedMotions, broken, unsaved = 0 } = progress;
  const isLocked = broken > found + motions;
  const missed = broken > 0 ? `，${broken} 处读不出来` : '';
  if (isLocked) return { isLocked, text: `找到 ${countsOf(progress)}${missed}。文件可能正被浏览器占用，照下面说的先复制一份再选。` };
  if (seen === 0) return { isLocked, text: '这个文件夹里没有浏览器的缓存，也没有图片，看看是不是选错了。' };
  if (found + motions === 0) return { isLocked, text: `看过 ${seen} 项，没有游戏的图${missed}。可能是别的浏览器用户的文件夹，或者还没在游戏里看过。` };
  const left = unsaved > 0 ? `，${unsaved} 个没存进去，再导入一次会补上` : '';
  if (saved + savedMotions + unsaved === 0) return { isLocked, text: `找到 ${countsOf(progress)}${missed}，都是以前导入过的，没有新的。` };
  return { isLocked, text: `导入好了：找到 ${countsOf(progress)}，新存了 ${countsOf({ found: saved, motions: savedMotions })}${missed}${left}。` };
}
