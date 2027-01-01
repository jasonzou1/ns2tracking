/**
 * 鼠标停在上面、或者用键盘选中时冒出来的说明。内容到要显示时才生成。
 */
import { h } from '../panel/dom.js';

const MARGIN = 8;
/** @type {WeakMap<Element, () => Node[]>} */
const contents = new WeakMap();
const box = h('div', { id: 'tip', className: 'tip', role: 'tooltip', hidden: true });
let owner = null;

/** @param {() => (Node|string)[]} render @returns 传进来的元素 */
export function withTip(element, render) {
  contents.set(element, render);
  return element;
}

/** 重新显示页面之后，原来的元素没了，说明也要跟着收起来。 */
export function hideTip() {
  owner?.removeAttribute('aria-describedby');
  owner = null;
  box.hidden = true;
}

const ownerOf = (target) => {
  for (let element = target; element instanceof Element; element = element.parentElement) if (contents.has(element)) return element;
  return null;
};

function show(element) {
  if (element === owner) return;
  hideTip();
  if (!element) return;
  owner = element;
  box.replaceChildren(...contents.get(element)().flat(Infinity).filter(Boolean));
  box.hidden = false;
  element.setAttribute('aria-describedby', box.id);
  place(element.getBoundingClientRect());
}

/** 下面放得下就放下面，不然放上面，再不然贴着边。 */
function place(around) {
  const { width, height } = box.getBoundingClientRect();
  const [maxLeft, maxTop] = [innerWidth - width - MARGIN, innerHeight - height - MARGIN];
  const below = around.bottom + MARGIN;
  const above = around.top - height - MARGIN;
  const top = below <= maxTop ? below : above >= MARGIN ? above : maxTop;
  // 上下都放不下时挪到旁边，免得盖住正在看的东西。
  const beside = around.left - width - MARGIN >= MARGIN ? around.left - width - MARGIN : around.right + MARGIN;
  const left = top === below || top === above ? around.left : beside;
  box.style.left = `${Math.max(MARGIN, Math.min(left, maxLeft))}px`;
  box.style.top = `${Math.max(MARGIN, top)}px`;
}

export function openTips() {
  document.body.append(box);
  document.addEventListener('pointerover', ({ target, pointerType }) => pointerType !== 'touch' && show(ownerOf(target)));
  document.addEventListener('focusin', ({ target }) => target.matches(':focus-visible') && show(ownerOf(target)));
  document.addEventListener('focusout', hideTip);
  document.addEventListener('scroll', hideTip, true);
  document.addEventListener('keydown', ({ key }) => key === 'Escape' && hideTip());
}
