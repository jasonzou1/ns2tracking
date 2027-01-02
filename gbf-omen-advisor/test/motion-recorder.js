/** 代替画布：不真的画，只记下画了什么、画在哪里。 */

const round = (value) => Math.round(value * 100) / 100 + 0;
const multiply = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
const START = { matrix: [1, 0, 0, 1, 0, 0], globalAlpha: 1, globalCompositeOperation: 'source-over', clips: 0 };

export class Recorder {
  #stack = [];
  /** 每画一块记一行：[哪一块, 位置, 透明度, 混合方式, 遮了几层] @type {any[][]} */
  drawn = [];
  constructor() {
    Object.assign(this, START);
  }
  save() {
    const { matrix, globalAlpha, globalCompositeOperation, clips } = this;
    this.#stack.push({ matrix, globalAlpha, globalCompositeOperation, clips });
  }
  restore() {
    Object.assign(this, this.#stack.pop());
  }
  getTransform() {
    return this.matrix;
  }
  setTransform(matrix) {
    this.matrix = matrix;
  }
  transform(...matrix) {
    this.matrix = multiply(this.matrix, matrix);
  }
  clip() {
    this.clips += 1;
  }
  #record(what) {
    this.drawn.push([what, this.matrix.map(round), round(this.globalAlpha), this.globalCompositeOperation, this.clips]);
  }
  drawImage(_, x, y, width, height) {
    this.#record([x, y, width, height].join(' '));
  }
  fill() {
    this.#record('fill');
  }
  stroke() {
    this.#record('stroke');
  }
  createRadialGradient() {
    return { addColorStop() {} };
  }
  createLinearGradient() {
    return { addColorStop() {} };
  }
  beginPath() {}
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
  bezierCurveTo() {}
  closePath() {}
}
