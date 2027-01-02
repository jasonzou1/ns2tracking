/** 练习场里什么时候重新显示：正按着、正拖着、正在打字的时候先等着。 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { whenCalm } from '../src/practice/calm.js';

const names = ['addEventListener', 'document'];
const real = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
let page;
let field = null;
beforeEach(() => {
  page = new EventTarget();
  field = null;
  globalThis.addEventListener = page.addEventListener.bind(page);
  globalThis.document = { get activeElement() { return { matches: () => field !== null }; } };
});
afterEach(() => Object.assign(globalThis, real));

const fire = (...types) => types.forEach((type) => page.dispatchEvent(new Event(type)));
const pause = () => new Promise((resolve) => setTimeout(resolve, 2));
/** 数一数重新显示了几次。 */
function counter() {
  let count = 0;
  const request = whenCalm(() => (count += 1));
  return { request, get count() { return count; } };
}

describe('重新显示', () => {
  it('没人在动的时候马上换', () => {
    const shown = counter();
    shown.request();
    shown.request();
    assert.equal(shown.count, 2);
  });

  it('按着的时候先等，松手之后只换一次；没有要换的就不换', async () => {
    const shown = counter();
    fire('pointerdown', 'pointerup');
    await pause();
    assert.equal(shown.count, 0);
    fire('pointerdown');
    shown.request();
    shown.request();
    await pause();
    assert.equal(shown.count, 0);
    fire('pointerup');
    await pause();
    assert.equal(shown.count, 1);
  });

  it('拖起来以后，按着的那一下被取消了也还在拖', async () => {
    const shown = counter();
    fire('pointerdown', 'dragstart', 'pointercancel');
    shown.request();
    await pause();
    assert.equal(shown.count, 0);
    fire('dragend');
    await pause();
    assert.equal(shown.count, 1);
  });

  it('放下以后，被拖的那一格已经换掉了，收不到 dragend，也不会一直等', async () => {
    const shown = counter();
    fire('pointerdown', 'dragstart', 'pointercancel', 'drop');
    shown.request();
    await pause();
    assert.equal(shown.count, 1);
  });

  it('没有收到松手的，鼠标再动的时候没按着就算松手了', async () => {
    const shown = counter();
    const move = (buttons) => page.dispatchEvent(Object.assign(new Event('pointermove'), { buttons }));
    fire('pointerdown');
    shown.request();
    move(1);
    await pause();
    assert.equal(shown.count, 0);
    move(0);
    await pause();
    assert.equal(shown.count, 1);
    move(0);
    await pause();
    assert.equal(shown.count, 1);
  });

  it('正在打字的时候等到离开输入框', async () => {
    const shown = counter();
    field = {};
    shown.request();
    assert.equal(shown.count, 0);
    field = null;
    fire('focusout');
    await pause();
    assert.equal(shown.count, 1);
  });
});
