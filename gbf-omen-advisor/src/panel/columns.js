/**
 * 面板拉宽之后，把卡片分成几栏，每张放到最短的那一栏。
 *
 * 展开折叠区、数字变了的时候，卡片都留在原来那一栏，不会跳来跳去；
 * 卡片多了少了、换了筛选、拉宽拉窄了，才重新分。
 */
import { h, keepFocus } from './dom.js';

/** 多宽分成两栏、三栏，以字的大小计，和样式里写的一样。 */
const STEPS = [46, 72];

/** 现在该分几栏，变了的时候调用 `onChange`。 @param {() => void} onChange @returns {() => number} */
export function watchColumns(onChange) {
  let count = 1;
  new ResizeObserver(([{ contentRect, target }]) => {
    const size = Number.parseFloat(getComputedStyle(target).fontSize);
    const next = 1 + STEPS.filter((step) => contentRect.width >= step * size).length;
    if (next === count) return;
    count = next;
    onChange();
  }).observe(document.body);
  return () => count;
}

/** 占满整个宽度的：不是卡片的，切换用的，自己里面会分栏的。 */
const isWhole = (node) => !node.matches('.card:not(.switch, .wide)');

/** @param {number[]} heights @param {number} columns @returns {number[]} 每张放在第几栏 */
function share(heights, columns) {
  const totals = Array(columns).fill(0);
  return heights.map((height) => {
    const shortest = totals.indexOf(Math.min(...totals));
    totals[shortest] += height;
    return shortest;
  });
}

/** @param {HTMLElement} root */
export function createColumns(root) {
  let [known, places] = ['', []];

  /** @param {Element[]} nodes @param {number} columns @param {string} state 变了就重新分 */
  return function show(nodes, columns, state) {
    const first = nodes.findIndex((node) => !isWhole(node));
    const last = nodes.findLastIndex((node) => !isWhole(node));
    const cards = nodes.slice(first, last + 1);
    const count = Math.min(columns, cards.length);
    if (first < 0 || count < 2) return keepFocus(root, () => root.replaceChildren(...nodes));

    const stacks = Array.from({ length: count }, () => h('div', {}));
    keepFocus(root, () => {
      root.replaceChildren(...nodes.slice(0, first), h('div', { className: 'columns' }, stacks), ...nodes.slice(last + 1));
      const key = `${count}/${cards.length}/${state}`;
      if (key !== known) {
        // 先全部放进第一栏，量出这么宽的时候各有多高。
        stacks[0].append(...cards);
        [known, places] = [key, share(cards.map((card) => card.offsetHeight), count)];
      }
      stacks.forEach((stack, i) => stack.append(...cards.filter((_, at) => places[at] === i)));
    });
  };
}
