/**
 * 量一个动画现在画到了哪里。敌人有大有小，要知道画出来多大，才能摆进画面里。
 */
const START = [1, 0, 0, 1, 0, 0];
/** 太淡的看不见，不算。 */
const VISIBLE = 0.05;
/** 图片的大小不知道，当作足够大，脚本写着取多大就是多大。 */
const PICTURE = { width: Infinity, height: Infinity };
const nothing = () => {};

/** 代替画布：不画，只记下图片盖住的范围。影子、光圈这些用笔画的不算。 */
class Ruler {
  matrix = START;
  globalAlpha = 1;
  #stack = [];
  /** @type {{left: number, top: number, right: number, bottom: number}|null} */
  box = null;

  save() {
    this.#stack.push([this.matrix, this.globalAlpha]);
  }
  restore() {
    [this.matrix, this.globalAlpha] = this.#stack.pop();
  }
  getTransform() {
    return this.matrix;
  }
  setTransform(matrix) {
    this.matrix = matrix;
  }
  transform(a, b, c, d, e, f) {
    const [g, h, i, j, x, y] = this.matrix;
    this.matrix = [g * a + i * b, h * a + j * b, g * c + i * d, h * c + j * d, g * e + i * f + x, h * e + j * f + y];
  }
  drawImage(_, left, top, width, height, x, y) {
    if (this.globalAlpha < VISIBLE || !Number.isFinite(width + height)) return;
    const [a, b, c, d, e, f] = this.matrix;
    const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([right, down]) => [a * right + c * down + e, b * right + d * down + f]);
    const [across, along] = [corners.map(([value]) => value), corners.map(([, value]) => value)];
    const box = this.box ?? { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    this.box = { left: Math.min(box.left, ...across), top: Math.min(box.top, ...along), right: Math.max(box.right, ...across), bottom: Math.max(box.bottom, ...along) };
  }
}
for (const step of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'clip', 'fill', 'stroke']) Ruler.prototype[step] = nothing;
for (const paint of ['createLinearGradient', 'createRadialGradient', 'createPattern']) Ruler.prototype[paint] = () => ({ addColorStop: nothing });

/** @param {import('./read-motion.js').Motion} motion @returns {Ruler['box']} 什么都没画是 null */
export function boundsOf(motion) {
  const ruler = new Ruler();
  motion.draw(/** @type {any} */ (ruler), () => /** @type {any} */ (PICTURE));
  return ruler.box;
}
