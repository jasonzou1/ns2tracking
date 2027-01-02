/**
 * 导入游戏图片的卡片，侧边栏和练习场共用，样式在 import-card.css。
 * 图片从玩家自己选的缓存文件夹里读，不联网；缺的要不要向服务器要，是最下面的开关。整批下载在练习场，见 practice/cache-card.js。
 */
import { cacheFolderOf, describeProgress, describeResult } from '../core/cache/guide.js';
import { IMAGE_LABELS } from '../core/cache/image-key.js';
import { describeFailure } from '../core/cache/save.js';
import { formatCount } from '../core/labels.js';
import { CUSTOM } from '../core/practice/faces.js';
import { card, foldable, h } from '../panel/dom.js';
import { controls, copyButton, detail, facts, note, riskyButton } from '../panel/pages/parts.js';

const MOTION = 'motion';
const LABELS = { ...IMAGE_LABELS, [CUSTOM]: '自己的图片', [MOTION]: '战斗动画' };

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

/* ---------- 说明 ---------- */

/** 要原样粘贴的一行字。 */
const copyable = (text, label, focusKey) => h('div', { className: 'import-copy' }, h('code', {}, text), copyButton(label, focusKey, () => text));

const UPLOAD = '浏览器会问「将……文件上传到此网站？」，点「上传」。那是它固定的说法：文件只在这个页面里读，不会发到任何地方。';

const renderSteps = (where) =>
  h(
    'ol',
    { className: 'import-steps' },
    h('li', {}, '在游戏里把想看到的角色、武器、Boss 的页面看一遍，图片就会存进缓存；战斗动画要打一场才有。'),
    where
      ? h('li', {}, '复制缓存的位置：', copyable(where.folder, '复制', 'import-folder'))
      : h('li', {}, '找到缓存的位置：在地址栏打开 chrome://version，看「个人资料路径」，缓存通常是那个文件夹里的 Cache。'),
    h('li', {}, `点下面的「选择文件夹」${where ? `，在打开的窗口里${where.paste}` : ''}。${UPLOAD}`),
  );

/** 一行命令跑完就有一份，不用到处找文件夹。 */
const renderHelp = (where) =>
  h(
    'ul',
    { className: 'import-help' },
    h(
      'li',
      {},
      h('strong', {}, '缺很多图：'),
      `缓存里只有看过的图，而且所有网站合用${where ? `，最多约 ${where.most}` : ''}，满了就删旧的。每次导入会累加，玩一阵再导入一次，会慢慢变全。`,
      where?.larger && ['想让浏览器多留一些：右键它的快捷方式，选「属性」，在「目标」最后加一个空格和下面这段；完全关掉浏览器，再从这个快捷方式打开。最多会占 2 GB 硬盘。', copyable(where.larger, '复制', 'import-larger')],
    ),
    h('li', {}, h('strong', {}, '在用 ACGPower、岛风GO 这类缓存工具：'), '直接选它的缓存文件夹，例如 acgpower\\cache\\gbf\\https。它存下来的不会像浏览器那样被删，所以全得多。有几万个文件的话，点了「上传」以后要等十几秒才有反应。'),
    h('li', {}, h('strong', {}, '战斗动画：'), '别的网站放过的，文件名还是游戏里的样子就认得。可以试试中文 wiki 角色页的「动画」：在这个浏览器里看一遍，再导入。'),
    where &&
      h('li', {}, h('strong', {}, '文件被占用：'), `先复制下面这行，再关掉浏览器，${where.run}。跑完打开浏览器，在这里选「下载」里的 gbf-cache。`, copyable(where.command, '复制命令', 'import-command')),
    h('li', {}, h('strong', {}, '不在那个位置：'), '浏览器里有几个用户的话，「Default」可能是「Profile 1」「Profile 2」。在地址栏打开 chrome://version，看「个人资料路径」最后一截是什么，把位置里的「Default」换成它。'),
    h('li', {}, h('strong', {}, '图片已经另外存好了：'), '普通的图片文件夹也可以，只要文件名是游戏的编号，例如 3040036000_01.jpg。'),
  );

/* ---------- 缺的图 ---------- */

/** 打开之前要说清楚会发生什么。 */
const serverSwitch = (pictures) =>
  h(
    'div',
    { className: 'import-server' },
    h('label', {}, h('input', { type: 'checkbox', checked: pictures.isOnDemand, dataset: { focusKey: 'import-server' }, onchange: ({ target }) => pictures.turnOnDemand(target.checked) }), '缺的图向游戏的图片服务器要'),
    detail('本机没有的图，看到哪张要哪张。插件只有这里和练习场的「本地缓存库」会联网：服务器看得到你的 IP 和要了哪张图，也看得出不是游戏页面要的；账号和战斗资料不会发出去。Tarou 也是这样取图的，但是没有人能保证完全没事，介意的话不要打开。'),
    detail('这样来的图先放在浏览器的缓存里，把卡片存成图片的时候画不进去，战斗动画也不能这样要。想一次下全、存在这台电脑上，用练习场「素材和资料」里的「本地缓存库」。'),
  );

/* ---------- 卡片 ---------- */

/**
 * @param {Awaited<ReturnType<typeof import('./pictures.js').openPictures>>} pictures
 * @param {() => void} onChange 图片多了、少了，要重新显示
 * @returns {() => HTMLElement} 每次重新显示时调用
 */
export function createImportCard(pictures, onChange) {
  const sections = { openSections: new Set() };
  const line = h('p', { className: 'note', role: 'status' });
  // 一直用同一个输入框：选文件夹的窗口还开着时页面可能会重新显示，换掉了就收不到结果。
  const input = h('input', { type: 'file', webkitdirectory: true, multiple: true, dataset: { focusKey: 'import-files' }, onchange: fromPicker });

  async function run(read) {
    if (input.disabled) return;
    input.disabled = true;
    line.textContent = '正在看有哪些文件……';
    let last;
    try {
      await pictures.importFrom(await read(), (progress) => {
        last = progress;
        line.textContent = describeProgress(progress);
      });
      const { text, isLocked } = describeResult(last);
      line.textContent = text;
      if (isLocked) sections.openSections.add('help');
    } catch (error) {
      line.textContent = describeFailure(error, (last?.saved ?? 0) + (last?.savedMotions ?? 0));
    }
    input.disabled = false;
    onChange();
  }

  function fromPicker() {
    const files = fromInput(input.files);
    // 不清空的话，再选同一个文件夹时浏览器不会通知。
    input.value = '';
    run(async () => files);
  }

  const zone = h(
    'div',
    {
      className: 'import-zone',
      ondragover: (event) => (event.preventDefault(), zone.classList.add('over')),
      ondragleave: () => zone.classList.remove('over'),
      ondrop: (event) => {
        event.preventDefault();
        zone.classList.remove('over');
        const { dataTransfer } = event;
        run(() => fromDrop(dataTransfer));
      },
    },
    h('label', { className: 'button file strong' }, '选择文件夹', input),
    h('span', { className: 'muted' }, '或者把文件夹拖到这里'),
  );

  async function clear() {
    await pictures.clear();
    line.textContent = '';
    onChange();
  }

  return () => {
    const counts = Object.entries({ ...pictures.index.counts(), [MOTION]: pictures.motions.names.size }).filter(([, count]) => count > 0);
    const total = counts.reduce((sum, [, count]) => sum + count, 0);
    const where = cacheFolderOf(navigator.userAgentData);
    const steps = renderSteps(where);
    return card(
      '',
      h('h2', {}, '游戏的图片'),
      total > 0
        ? detail(`这台电脑上已经有 ${formatCount(total)} 个，导入的和下载的都算。拿到了新角色，或者有的地方还是字，先在游戏里看一遍，再导入一次。`)
        : detail('玩游戏的时候，浏览器已经把头像、图标存在你的电脑里了。从那里导入一次，侧边栏和练习场就能显示真的图；没导入也能用，只是用字代替。'),
      total > 0 ? foldable(sections, 'steps', '怎么导入', steps) : steps,
      zone,
      line,
      foldable(sections, 'help', '读不出来、找不到图？', renderHelp(where)),
      serverSwitch(pictures),
      total > 0 && foldable(sections, 'counts', '都有哪些', facts(counts.map(([kind, count]) => [LABELS[kind] ?? kind, count])), controls(riskyButton('清空图片和动画', 'import-clear', clear))),
      note('图片的版权属于游戏公司，只存在这台电脑上，请不要传给别人。'),
    );
  };
}
