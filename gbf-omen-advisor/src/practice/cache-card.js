/**
 * 本地缓存库的卡片：这一场要用的，或者一整类，从游戏的文件服务器下载到这台电脑。
 */
import { formatSize } from '../core/cache/download-guide.js';
import { formatCount } from '../core/labels.js';
import { card, foldable, h } from '../panel/dom.js';
import { button, controls, detail, note } from '../panel/pages/parts.js';
import { RISKS } from './consent.js';
import { describeMissing, THIS_BATTLE } from './offer.js';

/** 见 core/cache/wants.js 的 GROUPS。 @type {[string, string, string][]} */
const GROUPS = [
  ['characters', '角色', '每套立绘和皮肤的图、动作、奥义和技能特效'],
  ['weapons', '主角和武器', '主角每个职业的动作，武器的图、普攻和奥义特效'],
  ['summons', '召唤石', '图和召唤时的动画'],
  ['bosses', '策略库里的 Boss', '练习场能选的那些'],
  ['enemies', '其他敌人', '自己写资料包才用得到，很占地方'],
];
const DEFAULT = ['characters', 'weapons', 'summons', 'bosses'];

/** @param {object} app 见 store.js @param {() => void} onChange 勾选改了，要重新显示 @returns {() => HTMLElement} 每次重新显示时调用 */
export function createCacheCard(app, onChange) {
  const { downloads, pictures } = app;
  const sections = { openSections: new Set() };
  const picked = new Set(DEFAULT);

  /** 存了多少，占多少地方；占的地方要问一下浏览器。 */
  function stored() {
    const count = Object.values(pictures.index.counts()).reduce((sum, each) => sum + each, pictures.motions.names.size);
    const size = h('span', {});
    navigator.storage.estimate().then(({ usage }) => (size.textContent = `，占 ${formatSize(usage)}`));
    return count > 0 && h('span', { className: 'muted' }, `已经有 ${formatCount(count)} 个`, size);
  }

  const amount = (missing) => (missing.left.length === 0 ? h('span', { className: 'good' }, '✓ 都有了') : h('span', { className: 'muted' }, `缺 ${formatCount(missing.left.length)} 样，约 ${formatSize(missing.bytes)}`));

  function battleRow() {
    if (!app.canStart) return null;
    const missing = downloads.missingIn(downloads.wantsFor(app.setup()));
    const isWhole = missing.left.length === 0;
    return h(
      'div',
      { className: 'cache-battle' },
      h('div', {}, h('strong', {}, '这一场要用的'), h('p', { className: isWhole ? 'good' : 'muted' }, isWhole ? '✓ 都有了' : `现在的编队和 Boss：${describeMissing(missing)}。`)),
      !isWhole && button('下载这一场要用的', 'cache-battle', () => downloads.start(THIS_BATTLE, missing), { className: 'strong' }),
    );
  }

  function groupRows() {
    const groups = GROUPS.map(([id, label, about]) => ({ id, label, about, missing: downloads.missingIn(downloads.wantsOf(id)) }));
    const chosen = groups.filter(({ id, missing }) => picked.has(id) && missing.left.length > 0);
    const left = chosen.flatMap(({ missing }) => missing.left);
    const bytes = chosen.reduce((sum, { missing }) => sum + missing.bytes, 0);
    const pick = (id, isOn) => {
      picked[isOn ? 'add' : 'delete'](id);
      onChange();
    };
    return [
      h('h3', {}, '一次下全'),
      h(
        'ul',
        { className: 'cache-groups' },
        groups.map(({ id, label, about, missing }) =>
          h('li', {}, h('label', {}, h('input', { type: 'checkbox', checked: picked.has(id), dataset: { focusKey: `cache:${id}` }, onchange: ({ target }) => pick(id, target.checked) }), h('span', {}, label, h('small', {}, about))), amount(missing)),
        ),
      ),
      controls(button(left.length > 0 ? `下载勾选的，约 ${formatSize(bytes)}` : '下载勾选的', 'cache-groups', () => downloads.start(chosen.map(({ label }) => label).join('、'), { left, bytes, bodies: 0 }), { disabled: left.length === 0 })),
      note('大小是估计的。下载的时候这个页面要开着，可以切到别的标签页去玩；随时能停，下次从停下的地方接着下。'),
    ];
  }

  return () => {
    const { isRunning, ending } = downloads;
    return card(
      'cache',
      h('div', { className: 'title' }, h('h2', {}, '本地缓存库'), stored()),
      detail('练习场用的图片和战斗动画都存在这台电脑里。没有的可以从游戏的文件服务器下载，存下来以后就不用再联网。'),
      ending && h('p', { className: 'cache-ending', role: 'status' }, ending),
      isRunning ? downloads.view : downloads.isReady ? [battleRow(), groupRows()] : detail('正在看已经有哪些……'),
      foldable(sections, 'risks', '下载会有什么风险？', h('ul', { className: 'plain' }, RISKS.map((text) => h('li', {}, text)))),
    );
  };
}
