/**
 * 数据变了要重新显示时，先等玩家松手：正按着鼠标、拖着东西、在输入框里的时候换掉画面，
 * 点下去的按钮、写到一半的字就没了。
 */
const FIELDS = 'input:not([type="checkbox"]):not([type="radio"]), select, textarea';

/**
 * @param {() => void} work
 * @returns {() => void} 叫它就是「该重新显示了」，能换的时候才换；等的时候叫多少次都只换一次
 */
export function whenCalm(work) {
  /** 正按着还是正拖着，都没有就是空的。拖起来以后不再算按着，所以只记最后一样。 */
  let held = '';
  let isWaiting = false;
  const isBusy = () => held !== '' || Boolean(document.activeElement?.matches(FIELDS));

  function request() {
    isWaiting = isBusy();
    if (!isWaiting) work();
  }
  /** 松手之后还会有点击，等它过去。 */
  const settle = () => setTimeout(() => isWaiting && request());
  const letGo = () => {
    held = '';
    settle();
  };
  const on = (type, work) => addEventListener(type, work, true);
  const hold = (type, what) => on(type, () => (held = what));
  const release = (type, what) => on(type, () => held === what && letGo());

  hold('pointerdown', 'pointer');
  release('pointerup', 'pointer');
  release('pointercancel', 'pointer');
  hold('dragstart', 'drag');
  release('dragend', 'drag');
  // 放下以后，被拖的那一格往往已经换掉了，不在页面上的收不到 dragend。
  release('drop', 'drag');
  // 右键菜单开着的时候松手，有的系统不会告诉页面。鼠标再动的时候没按着，就是已经松手了。
  on('pointermove', ({ buttons }) => held !== '' && buttons === 0 && letGo());
  on('focusout', settle);
  return request;
}
