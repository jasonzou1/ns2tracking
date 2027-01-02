/**
 * 变化的快慢。给它走过的比例（0～1），算出变到几成。
 * 名字和算法照 CreateJS 的，动画文件里写的就是这些名字。
 */
import { Open } from './script.js';

/** @typedef {(ratio: number) => number} Curve */

/** 只有前半段的写法不一样：倒过来是后半段，两段拼起来是先慢后快再慢。 @param {string} name @param {Curve} start */
const family = (name, start) => ({
  [`${name}In`]: start,
  [`${name}Out`]: (t) => 1 - start(1 - t),
  [`${name}InOut`]: (t) => (t < 0.5 ? start(2 * t) / 2 : 1 - start(2 - 2 * t) / 2),
});
const power = (exponent) => (t) => t ** exponent;
const back = (amount) => (t) => t * t * ((amount + 1) * t - amount);
const elastic = (period) => (t) => (t === 0 || t === 1 ? t : -(2 ** (10 * (t - 1))) * Math.sin(((t - 1 - period / 4) * 2 * Math.PI) / period));
/** 弹起来的每一下：[从哪里开始, 中点, 起点高度]，单位是 1/2.75。 */
const BOUNCES = [
  [0, 0, 0],
  [1, 1.5, 0.75],
  [2, 2.25, 0.9375],
  [2.5, 2.625, 0.984375],
];
const bounceOut = (t) => {
  const [, middle, height] = BOUNCES.findLast(([from]) => t * 2.75 >= from) ?? BOUNCES[0];
  return 7.5625 * (t - middle / 2.75) ** 2 + height;
};

/** 变化的加减速都用它：负数先慢后快，正数先快后慢。 @param {number} amount -1～1 @returns {Curve} */
function bend(amount) {
  const by = Math.min(1, Math.max(-1, Number(amount) || 0));
  return by < 0 ? (t) => t * (t * -by + 1 + by) : (t) => t * ((2 - t) * by + (1 - by));
}

/** 脚本里的 `createjs.Ease`。 */
export class Ease extends Open {
  static methods = { get: bend };
  constructor() {
    super();
    const straight = (t) => t;
    Object.assign(
      this,
      { linear: straight, none: straight },
      family('quad', power(2)),
      family('cubic', power(3)),
      family('quart', power(4)),
      family('quint', power(5)),
      family('sine', (t) => 1 - Math.cos((t * Math.PI) / 2)),
      family('circ', (t) => 1 - Math.sqrt(1 - t * t)),
      family('bounce', (t) => 1 - bounceOut(1 - t)),
      family('back', back(1.7)),
      { backInOut: family('', back(1.7 * 1.525)).InOut },
      family('elastic', elastic(0.3)),
      { elasticInOut: family('', elastic(0.45)).InOut },
    );
  }
}
