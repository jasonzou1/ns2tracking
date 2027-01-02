/**
 * 一行提示：这一场还缺哪些图片和动画，点一下就下载。编队页和战斗画面上都有。
 */
import { formatSize } from '../core/cache/download-guide.js';
import { formatCount } from '../core/labels.js';
import { h, replaceContent } from '../panel/dom.js';
import { button } from '../panel/pages/parts.js';

export const THIS_BATTLE = '这一场要用的素材';

/** @param {import('./downloads.js').Missing} missing */
export const describeMissing = ({ left, bytes, bodies }) => `${bodies > 0 ? `有 ${bodies} 个角色或敌人还不会动，一共缺` : '还缺'} ${formatCount(left.length)} 样素材，约 ${formatSize(bytes)}`;

/** @param {object} app 见 store.js */
export function createOffer(app) {
  const root = h('div', { className: 'offer', hidden: true });

  /** 按钮要一直在同一个位置，所以先写按钮。 */
  function contentOf(setup) {
    const { downloads, settings } = app;
    if (downloads.isRunning) return [downloads.view];
    const missing = downloads.missingIn(downloads.wantsFor(setup));
    const isMissing = missing !== null && missing.left.length > 0;
    const download = isMissing && button('下载', 'offer-start', () => downloads.start(THIS_BATTLE, missing), { className: 'strong' });
    if (downloads.ending) return [h('p', { role: 'status' }, downloads.ending), download, button('知道了', 'offer-seen', downloads.dismiss)].filter(Boolean);
    if (!isMissing || settings.hidesOffer) return [];
    const hide = () => {
      settings.hidesOffer = true;
      app.save();
      render(setup);
    };
    return [h('p', {}, `这一场${describeMissing(missing)}。`), download, button('不再提示', 'offer-hide', hide, { title: '以后想下载，去「素材和资料」里的「本地缓存库」' })];
  }

  /** @param {import('../core/practice/setup.js').Setup|null} setup 还没有人上场时是 null */
  function render(setup) {
    const content = setup ? contentOf(setup) : [];
    root.hidden = content.length === 0;
    replaceContent(root, ...content);
  }

  return { root, render };
}
