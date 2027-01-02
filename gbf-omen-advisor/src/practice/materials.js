/**
 * 素材和资料：下载、导入游戏的图片和动画，导入和导出资料包，看看资料库里有多少东西。
 */
import { SAMPLE_PACK } from '../data/practice-samples.js';
import { createImportCard } from '../images/import-card.js';
import { card, h, replaceContent } from '../panel/dom.js';
import { button, controls, detail, downloadLink, facts, filePicker, note, riskyButton } from '../panel/pages/parts.js';
import { createCacheCard } from './cache-card.js';
import { createMotionCheck } from './motion-check.js';

export function openMaterials(app) {
  const root = h('main', { className: 'materials' });
  let problems = [];
  const cacheCard = createCacheCard(app, render);
  const imagesCard = createImportCard(app.pictures, () => {
    app.downloads.refresh();
    render();
  });
  const motionsCard = createMotionCheck(app.pictures, render);

  const readJson = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };

  function packsCard() {
    const packs = app.packs();
    const add = async (text) => {
      const json = readJson(text);
      problems = json === null ? ['这个文件不是 JSON，或者写错了格式（多了或少了逗号、引号、括号）。'] : await app.addPack(json);
      render();
    };
    return card(
      '',
      h('h2', {}, '资料包'),
      detail('资料库里没有的角色、武器、召唤石、Boss，或者想改成别的数值，写成一个 JSON 文件导进来。格式在插件文件夹的 docs/practice-pack.md 里，也可以从示例改起。'),
      controls(filePicker('导入资料包', 'pack-add', '.json,application/json', add), downloadLink('下载示例', 'pack-sample', 'practice-pack-sample.json', () => JSON.stringify(SAMPLE_PACK, null, 2))),
      problems.length > 0 && h('div', { className: 'problems', role: 'alert' }, h('p', {}, '没有导入，先改好这些地方：'), h('ul', { className: 'plain' }, problems.slice(0, 20).map((text) => h('li', {}, text))), problems.length > 20 && note(`还有 ${problems.length - 20} 处。`)),
      packs.length > 0 &&
        h(
          'ul',
          { className: 'saved' },
          packs.map(({ pack }) => {
            const { name, characters, weapons, summons, bosses } = pack;
            const parts = [[characters, '个角色'], [weapons, '把武器'], [summons, '个召唤石'], [bosses, '个 Boss']].flatMap(([items, unit]) => (items.length > 0 ? `${items.length} ${unit}` : []));
            return h('li', {}, h('span', {}, h('strong', {}, name), ' ', h('span', { className: 'muted' }, parts.join('、'))), riskyButton('删除', `pack-remove:${name}`, async () => (await app.removePack(name), render())));
          }),
        ),
    );
  }

  function libraryCard() {
    const counts = app.library?.counts;
    return card(
      '',
      h('h2', {}, '资料库'),
      counts ? facts([['角色', counts.characters], ['武器', counts.weapons], ['召唤石', counts.summons]]) : detail('正在读取……'),
      detail('全部是 SSR，整理自 gbf.wiki（CC BY-NC-SA 4.0）。英文说明由程序读成效果，读不懂的地方会写「没模拟」；没写倍率的按常见的算。'),
      button('重新读取页面', 'reload', () => location.reload(), { hidden: Boolean(counts) }),
    );
  }

  function render() {
    replaceContent(root, ...[cacheCard(), imagesCard(), motionsCard(), packsCard(), libraryCard()].filter(Boolean));
  }

  return {
    root,
    /** 下载的时候一直有新的图片，进度自己会动，这一页用不着跟着重新显示。 */
    refresh() {
      const { isRunning, view } = app.downloads;
      if (!isRunning || !root.contains(view)) render();
    },
  };
}
