/**
 * 检查存在本机的战斗动画：哪些能放，哪些缺动作图，哪些读不懂。结果可以复制下来，方便报告问题。
 */
import { sheetKey } from '../core/cache/image-key.js';
import { isMotionName } from '../core/cache/motion-key.js';
import { formatCount } from '../core/labels.js';
import { rehearse } from '../core/motion/rehearse.js';
import { card, h } from '../panel/dom.js';
import { button, controls, copyButton, detail, note } from '../panel/pages/parts.js';

/** 每种最多列这么多，复制出来的是全部。 */
const MOST_SHOWN = 12;
const breathe = () => new Promise((resolve) => setTimeout(resolve));

/** @typedef {{name: string, why: string}} Found */

/** @param {Awaited<ReturnType<typeof import('../images/pictures.js').openPictures>>} pictures @param {string} name */
async function checkOne({ motions, index }, name) {
  const opened = await motions.open(name);
  if (!opened) return { group: 'broken', why: motions.problems.get(name) ?? '打不开' };
  const missing = opened.pictures.filter((sheet) => isMotionName(sheet) && !index.has(sheetKey(sheet)));
  const { labels, frames, problems, isBlank } = rehearse(opened.create);
  const about = labels.length > 0 ? `${labels.length} 个动作，${frames} 格` : `${frames} 格`;
  if (problems.length > 0) return { group: 'strange', why: [about, ...problems].join('；') };
  if (isBlank) return { group: 'strange', why: `${about}，从头到尾什么都没画` };
  if (missing.length > 0) return { group: 'lacking', why: `缺 ${missing.join('、')}` };
  return { group: 'fine', why: about };
}

const GROUPS = {
  fine: '能放',
  lacking: '缺动作图，先不用',
  strange: '能读，有的地方不对',
  broken: '读不懂',
};

/** @param {ReturnType<typeof import('../images/pictures.js').openPictures> extends Promise<infer T> ? T : never} pictures @param {() => void} onChange */
export function createMotionCheck(pictures, onChange) {
  /** @type {Record<string, Found[]>|null} */
  let result = null;
  let isRunning = false;
  const line = h('p', { className: 'note', role: 'status' });

  async function run() {
    isRunning = true;
    result = null;
    onChange();
    const names = [...pictures.motions.names].sort();
    const found = Object.fromEntries(Object.keys(GROUPS).map((group) => [group, []]));
    for (const [i, name] of names.entries()) {
      line.textContent = `正在检查 ${i + 1} / ${names.length}……`;
      const { group, why } = await checkOne(pictures, name);
      found[group].push({ name, why });
      await breathe();
    }
    line.textContent = '';
    isRunning = false;
    result = found;
    onChange();
  }

  const asText = () =>
    [
      `练习场的动画检查，插件 ${chrome.runtime.getManifest().version}`,
      ...Object.entries(result).flatMap(([group, list]) => [`${GROUPS[group]}：${list.length} 个`, ...list.map(({ name, why }) => `  ${name}　${why}`)]),
    ].join('\n');

  const listOf = ([group, list]) =>
    list.length > 0 &&
    h(
      'details',
      { open: group !== 'fine' },
      h('summary', {}, `${GROUPS[group]}：${list.length} 个`),
      h('ul', { className: 'plain' }, list.slice(0, MOST_SHOWN).map(({ name, why }) => h('li', {}, h('code', {}, name), ' ', h('span', { className: 'muted' }, why)))),
      list.length > MOST_SHOWN && note(`还有 ${list.length - MOST_SHOWN} 个，复制出来的是全部。`),
    );

  /** 一个动画都没有时不显示。 */
  return () =>
    pictures.motions.names.size > 0 &&
    card(
      '',
      h('h2', {}, '战斗动画'),
      detail(`有 ${formatCount(pictures.motions.names.size)} 个。战斗画面里有动画的人会动，没有的用立绘、头像代替。画面不对的话，点「检查」，把结果复制给作者看。`),
      controls(button(isRunning ? '正在检查……' : '检查', 'motion-check', run, { disabled: isRunning }), result && copyButton('复制结果', 'motion-copy', asText)),
      line,
      result && Object.entries(result).map(listOf),
    );
}
