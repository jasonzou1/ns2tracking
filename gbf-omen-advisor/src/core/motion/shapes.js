/**
 * 动画里用笔画出来的图形（影子、光圈、遮罩）。脚本用一串很短的名字画，这里记成一步一步，由 draw.js 去画。
 */
import { Open, ScriptError } from './script.js';

/** 路径写成一串字：每个字是一个 0～63 的数。 */
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** 路径里的每一步怎么走，后面跟几个数。 */
const MOVES = [
  ['moveTo', 2],
  ['lineTo', 2],
  ['quadraticCurveTo', 4],
  ['bezierCurveTo', 6],
  ['closePath', 0],
];

/**
 * 每一步开头一个字：高三位说怎么走，第三位说后面每个数占两个字还是三个字。
 * 数是十分之一像素，相对于上一个点；换地方另起一笔时从原点算。
 * @param {string} text
 * @returns {[string, ...number[]][]}
 */
export function decodePath(text) {
  const steps = [];
  const digitAt = (at) => {
    const digit = DIGITS.indexOf(text[at]);
    if (digit < 0) throw new ScriptError('路径写得不对');
    return digit;
  };
  let [x, y, at] = [0, 0, 0];
  while (at < text.length) {
    const head = digitAt(at);
    const [name, count] = MOVES[head >> 3] ?? [];
    if (!name || head & 3) throw new ScriptError('路径写得不对');
    const size = ((head >> 2) & 1) + 2;
    at += 1;
    if (name === 'moveTo') [x, y] = [0, 0];
    const numbers = [];
    for (let i = 0; i < count; i += 1) {
      const first = digitAt(at);
      let value = first & 31;
      for (let more = 1; more < size; more += 1) value = (value << 6) | digitAt(at + more);
      const offset = (first & 32 ? -value : value) / 10;
      at += size;
      numbers.push(i % 2 ? (y += offset) : (x += offset));
    }
    steps.push([name, ...numbers]);
  }
  return steps;
}

const CAPS = ['butt', 'round', 'square'];
const JOINTS = ['miter', 'round', 'bevel'];
/** 可以写名字，也可以写第几个。 */
const choiceOf = (list, value) => list[value] ?? (list.includes(value) ? value : list[0]);
const CIRCLE = 2 * Math.PI;

/**
 * 一种颜色，或者一种渐变。
 * @typedef {string|{kind: 'linear'|'radial', colors: string[], stops: number[], points: number[]}|{kind: 'picture', name: string, repeat: string}} Paint
 *
 * 一块：一段路径，里面涂什么，边上描什么。
 * @typedef {{path: any[][], fill: Paint|null, stroke: Paint|null, line: {width: number, cap: string, joint: string, miter: number}}} Patch
 */

/** 脚本里的 `createjs.Graphics`。 */
export class Pen extends Open {
  static methods = Pen.#named({
    f: ['beginFill', (pen, color) => pen.#paint('fill', color || null)],
    lf: ['beginLinearGradientFill', (pen, colors, stops, ...points) => pen.#paint('fill', { kind: 'linear', colors, stops, points })],
    rf: ['beginRadialGradientFill', (pen, colors, stops, ...points) => pen.#paint('fill', { kind: 'radial', colors, stops, points })],
    bf: ['beginBitmapFill', (pen, name, repeat) => pen.#paint('fill', { kind: 'picture', name, repeat: repeat || 'repeat' })],
    ef: ['endFill', (pen) => pen.#paint('fill', null)],
    s: ['beginStroke', (pen, color) => pen.#paint('stroke', color || null)],
    ls: ['beginLinearGradientStroke', (pen, colors, stops, ...points) => pen.#paint('stroke', { kind: 'linear', colors, stops, points })],
    rs: ['beginRadialGradientStroke', (pen, colors, stops, ...points) => pen.#paint('stroke', { kind: 'radial', colors, stops, points })],
    es: ['endStroke', (pen) => pen.#paint('stroke', null)],
    ss: ['setStrokeStyle', (pen, width, cap, joint, miter) => pen.#paint('line', { width, cap: choiceOf(CAPS, cap), joint: choiceOf(JOINTS, joint), miter: miter ?? 10 })],
    c: ['clear', (pen) => pen.#clear()],
    p: ['decodePath', (pen, text) => pen.#path.push(...decodePath(text))],
    mt: ['moveTo', (pen, x, y) => pen.#path.push(['moveTo', x, y])],
    lt: ['lineTo', (pen, x, y) => pen.#path.push(['lineTo', x, y])],
    qt: ['quadraticCurveTo', (pen, ...points) => pen.#path.push(['quadraticCurveTo', ...points])],
    bt: ['bezierCurveTo', (pen, ...points) => pen.#path.push(['bezierCurveTo', ...points])],
    at: ['arcTo', (pen, ...points) => pen.#path.push(['arcTo', ...points])],
    a: ['arc', (pen, ...points) => pen.#path.push(['arc', ...points])],
    cp: ['closePath', (pen) => pen.#path.push(['closePath'])],
    r: ['rect', (pen, x, y, width, height) => pen.#path.push(['rect', x, y, width, height])],
    dr: ['drawRect', (pen, x, y, width, height) => pen.#path.push(['rect', x, y, width, height])],
    rr: ['drawRoundRect', (pen, x, y, width, height, corner) => pen.#path.push(['roundRect', x, y, width, height, corner])],
    rc: ['drawRoundRectComplex', (pen, x, y, width, height, ...corners) => pen.#path.push(['roundRect', x, y, width, height, corners])],
    dc: ['drawCircle', (pen, x, y, radius) => pen.#path.push(['moveTo', x + radius, y], ['arc', x, y, radius, 0, CIRCLE])],
    de: [
      'drawEllipse',
      (pen, x, y, width, height) => pen.#path.push(['moveTo', x + width, y + height / 2], ['ellipse', x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, CIRCLE]),
    ],
  });

  /** 每种画法有短名和全名，画完都能接着画下一笔。 @returns {Record<string, Function>} */
  static #named(table) {
    const entries = Object.entries(table).map(([short, [long, draw]]) => {
      const method = function (...args) {
        draw(this, ...args);
        return this;
      };
      return { [short]: method, [long]: method };
    });
    return Object.assign({}, ...entries);
  }

  /** @type {Patch[]} */
  #done = [];
  /** @type {any[][]} */
  #path = [];
  #style = { fill: null, stroke: null, line: { width: 1, cap: CAPS[0], joint: JOINTS[0], miter: 10 } };

  /** 换颜色之前画的是一块，之后是另一块。 */
  #paint(part, value) {
    this.#finish();
    this.#style = { ...this.#style, [part]: value };
  }
  #finish() {
    if (this.#path.length > 0) this.#done.push({ path: this.#path, ...this.#style });
    this.#path = [];
  }
  #clear() {
    [this.#done, this.#path] = [[], []];
    this.#style = { ...this.#style, fill: null, stroke: null };
  }

  /** 画好的每一块。 @returns {Patch[]} */
  get patches() {
    return this.#path.length > 0 ? [...this.#done, { path: this.#path, ...this.#style }] : this.#done;
  }
}
