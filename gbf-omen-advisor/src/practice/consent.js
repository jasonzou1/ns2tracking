/**
 * 第一次下载之前，说清楚会发生什么，同意了才开始。
 */
import { formatSize } from '../core/cache/download-guide.js';
import { h } from '../panel/dom.js';
import { button, controls, detail } from '../panel/pages/parts.js';

/** 下载会有什么风险，素材页上也列出来。 */
export const RISKS = [
  '只下载图片和动画文件，来自放这些文件的服务器，和发战斗数据的不是同一个。不带你的账号，不碰游戏的接口，也不发任何战斗资料。',
  '服务器看得到你的 IP 和要了哪些文件。短时间要很多，和平常玩游戏不一样，是看得出来的；插件不假装成游戏，也不会想办法隐藏。',
  '没有人能保证完全没有后果。介意的话不要下载，照「游戏的图片」那样从浏览器缓存里导入，一样能用。想下载的话，先只下「这一场要用的」，比一整类少得多。',
];

/**
 * @param {{label: string, bytes: number, onAgree: () => void}} about onAgree 就在点按钮的时候叫，浏览器才肯弹窗问
 */
export function askConsent({ label, bytes, onAgree }) {
  const dialog = h(
    'dialog',
    { className: 'consent', ariaLabel: '下载之前', onclose: () => dialog.remove() },
    h('h2', {}, `下载${label}，约 ${formatSize(bytes)}`),
    h('ul', { className: 'plain' }, RISKS.map((text) => h('li', {}, text))),
    detail('点「同意，开始下载」以后，浏览器还会问一次，说插件要「读取和更改」那个服务器上的数据。那是它固定的说法，这里只用来下载。'),
    controls(button('同意，开始下载', 'consent-yes', () => (dialog.close(), onAgree()), { className: 'strong' }), button('不下载', 'consent-no', () => dialog.close())),
  );
  document.body.append(dialog);
  dialog.showModal();
}
