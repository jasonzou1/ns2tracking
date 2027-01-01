/**
 * 素材和资料：导入游戏的图片、导入和导出资料包，看看资料库里有多少东西。
 */
import { SAMPLE_PACK } from '../data/practice-samples.js';
import { card, h, replaceContent } from '../panel/dom.js';
import { button, controls, detail, downloadLink, facts, filePicker, note, riskyButton } from '../panel/pages/parts.js';

const IMAGE_LABELS = { npc: '角色', leader: '主角', weapon: '武器', summon: '召唤石', enemy: '敌人', ability: '技能图标', status: '状态图标', skill: '武器技能图标', background: '战斗背景', custom: '自己的图片' };

/* ---------- 选中的文件 ---------- */

const fromInput = (files) => [...files].map((file) => ({ path: file.webkitRelativePath || file.name, blob: file }));

/** 拖进来的文件夹要一层一层打开。 */
async function* fromEntry(entry) {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    yield { path: entry.fullPath.slice(1), blob: file };
    return;
  }
  const reader = entry.createReader();
  // 一次最多给一百个，要读到没有为止。
  for (;;) {
    const entries = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (entries.length === 0) return;
    for (const each of entries) yield* fromEntry(each);
  }
}

async function fromDrop({ items }) {
  const entries = [...items].map((item) => item.webkitGetAsEntry()).filter(Boolean);
  const files = [];
  for (const entry of entries) for await (const file of fromEntry(entry)) files.push(file);
  return files;
}

/* ---------- 页面 ---------- */

export function openMaterials(app) {
  const root = h('main', { className: 'materials' });
  /** 正在导入、或者刚导入完的情况。 */
  let status = '';
  let isBusy = false;
  let problems = [];

  async function importImages(read) {
    if (isBusy) return;
    [isBusy, status] = [true, '正在看有哪些文件……'];
    render();
    try {
      const files = await read();
      await app.pictures.importFrom(files, ({ seen, found, saved, broken }) => {
        status = `看过 ${seen} 项，找到 ${found} 张用得到的图，新存了 ${saved} 张${broken > 0 ? `，${broken} 处读不出来` : ''}。`;
        line.textContent = status;
      });
      if (app.pictures.index && status.startsWith('看过 0')) status = '这里面没有认得的缓存文件或者图片。看看是不是选错了文件夹。';
    } catch (error) {
      status = `没能读完：${error?.message ?? error}`;
    }
    isBusy = false;
    render();
  }

  const line = h('p', { className: 'note', role: 'status' });

  function imagesCard() {
    const counts = app.pictures.index.counts();
    const input = h('input', { type: 'file', webkitdirectory: true, multiple: true, disabled: isBusy, onchange: () => importImages(async () => fromInput(input.files)) });
    const zone = h(
      'div',
      {
        className: 'drop',
        ondragover: (event) => (event.preventDefault(), zone.classList.add('over')),
        ondragleave: () => zone.classList.remove('over'),
        ondrop: (event) => {
          event.preventDefault();
          zone.classList.remove('over');
          const { dataTransfer } = event;
          importImages(() => fromDrop(dataTransfer));
        },
      },
      h('label', { className: 'button file strong' }, '选择文件夹', input),
      h('span', { className: 'muted' }, '或者把文件夹拖到这里'),
    );
    line.textContent = status;
    return card(
      '',
      h('h2', {}, '游戏的图片'),
      detail('浏览器玩游戏时已经把立绘、图标存在你的电脑里了。从那里导入一次，练习场就能显示真的图；没导入也能用，只是用字代替。'),
      h(
        'ol',
        { className: 'steps' },
        h('li', {}, '在游戏里把想用的角色、武器、Boss 的页面看一遍，图片就会存进缓存。'),
        h('li', {}, '关掉浏览器，把缓存文件夹复制一份到桌面。Windows 的 Chrome 在 ', h('code', {}, '%LOCALAPPDATA%\\Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data'), '；Mac 在 ', h('code', {}, '~/Library/Caches/Google/Chrome/Default/Cache/Cache_Data'), '。'),
        h('li', {}, '打开浏览器，在下面选桌面上的那个文件夹。Chrome 会问「要上传这些文件吗」，那是它固定的说法：文件只在这个页面里读，不会发到任何地方。'),
      ),
      zone,
      line,
      Object.keys(counts).length > 0 && [facts(Object.entries(IMAGE_LABELS).flatMap(([kind, label]) => (counts[kind] ? [[label, counts[kind]]] : []))), controls(riskyButton('清空图片', 'images-clear', async () => (await app.pictures.clear(), (status = ''), render())))],
      detail('普通的图片文件夹也可以，只要文件名是游戏的编号，例如 3040036000_01.jpg。图片的版权属于游戏公司，只存在这台电脑上，请不要传给别人。'),
    );
  }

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
    replaceContent(root, imagesCard(), packsCard(), libraryCard());
  }

  return { root, refresh: () => !isBusy && render() };
}
