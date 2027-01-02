/**
 * 动画里的东西：图片、图形、装东西的盒子、会动的片段。脚本里 `createjs` 提供的就是这些，
 * 做法和名字照 CreateJS 的，只留动画文件用得到的。这里只记住它们的样子，画出来在 draw.js。
 */
import { Ease } from './ease.js';
import { Open } from './script.js';
import { Pen } from './shapes.js';
import { FOREVER, Timeline, Tween } from './timeline.js';

class Stage extends Open {
  canvas = null;
}

/** 看得见的东西。属性名是脚本里写的那些，不能改。 */
class Node extends Open {
  static methods = {
    /** 没写的是原来的大小、不转不斜。 */
    setTransform(x = 0, y = 0, scaleX = 1, scaleY = 1, rotation = 0, skewX = 0, skewY = 0, regX = 0, regY = 0) {
      return Object.assign(this, { x, y, scaleX, scaleY, rotation, skewX, skewY, regX, regY });
    },
    set(values) {
      return Object.assign(this, values);
    },
    // 原来是先画好存着，为了画得快；这里每次照画。
    cache() {},
    uncache() {},
    updateCache() {},
    /** 整个画面。脚本只拿它去通知游戏，见 surroundings.js。 */
    getStage: () => new Stage(),
  };
  x = 0;
  y = 0;
  scaleX = 1;
  scaleY = 1;
  rotation = 0;
  skewX = 0;
  skewY = 0;
  regX = 0;
  regY = 0;
  alpha = 1;
  visible = true;
  /** 现在不在画面上。 */
  _off = false;
  /** 怎么和后面的颜色混在一起，例如 `lighter` 是发光。 @type {string|null} */
  compositeOperation = null;
  /** 只露出这个图形里面的部分。 @type {Shape|null} */
  mask = null;
  /** @type {Group|null} */
  parent = null;

  /** 过了一格。 */
  tick() {}
  /** 画之前摆好。 */
  settle() {}
}

/** 动作图上的一块。 */
export class Bitmap extends Node {
  static methods = {
    ...Node.methods,
    initialize(image) {
      this.image = image;
    },
  };
  /** 图片的名字。 */
  image = '';
  /** 图片上的哪一块。 @type {Rectangle|null} */
  sourceRect = null;
  constructor(image = '') {
    super();
    this.image = image;
  }
}

export class Shape extends Node {
  static methods = { ...Node.methods, initialize() {} };
  /** @param {Pen} [graphics] */
  constructor(graphics = new Pen()) {
    super();
    this.graphics = graphics;
  }
}

/** 装着别的东西的盒子。 */
export class Group extends Node {
  static methods = {
    ...Node.methods,
    initialize() {},
    addChild(...nodes) {
      for (const node of nodes) this.add(node, this.children.length);
      return nodes.at(-1);
    },
    addChildAt(node, at) {
      this.add(node, at);
      return node;
    },
    removeChild(...nodes) {
      for (const node of nodes) this.drop(node);
    },
    removeAllChildren() {
      for (const node of [...this.children]) this.drop(node);
    },
  };
  /** 从最下面一层排起。 @type {Node[]} */
  children = [];

  add(node, at) {
    if (!(node instanceof Node)) return;
    node.parent?.drop(node);
    this.children.splice(Math.min(at, this.children.length), 0, node);
    node.parent = this;
  }
  drop(node) {
    const at = this.children.indexOf(node);
    if (at < 0) return;
    this.children.splice(at, 1);
    node.parent = null;
  }
  tick() {
    for (const node of [...this.children].reverse()) node.tick();
  }
}

/** 怎么走：自己走、跟着上一级走、停在一格。 */
const MODES = { own: 'independent', follow: 'synched', still: 'single' };

/** 会动的片段。 */
export class Clip extends Group {
  static methods = {
    ...Group.methods,
    initialize(mode, startPosition, loop, labels = {}) {
      this.mode = mode || MODES.own;
      this.startPosition = startPosition || 0;
      this.loop = loop ?? true;
      this.labels = labels;
    },
    play() {
      this.isPaused = false;
    },
    stop() {
      this.isPaused = true;
    },
    gotoAndPlay(place) {
      this.isPaused = false;
      this.jump(place);
    },
    gotoAndStop(place) {
      this.isPaused = true;
      this.jump(place);
    },
  };
  mode = MODES.own;
  /** 跟着上一级走时，从自己的第几格开始。 */
  startPosition = 0;
  /** 走完要不要从头来。 @type {boolean|number} */
  loop = true;
  /** 标签 → 第几格 @type {Record<string, number>} */
  labels = {};
  isPaused = false;
  /** 现在在第几格。脚本会来读，所以写成自己身上的属性。 */
  currentFrame = 0;
  timeline = new Timeline();
  /** 上一级的这一段已经走了几格。 */
  #offset = 0;
  /** 由时间轴放上去的。 @type {Set<Node>} */
  #placed = new Set();

  /** @param {number|string} place 第几格，或者标签 */
  jump(place) {
    const frame = Number(place);
    if (!Number.isNaN(frame)) this.#moveTo(frame, true);
    else if (Object.hasOwn(this.labels, place)) this.#moveTo(this.labels[place], true);
  }

  #moveTo(frame, isJump = false) {
    const { timeline } = this;
    timeline.loops = this.loop === true ? FOREVER : Number(this.loop) || 0;
    const from = timeline.count;
    if (!timeline.seek(Math.max(0, frame))) return;
    this.currentFrame = timeline.frame;
    this.#place();
    // 跟着别人走的只摆样子，自己不做事。
    if (this.mode === MODES.own) timeline.act(from, isJump);
  }

  /** 里面的一样东西从第几格开始看得到。 @param {Node} node */
  shownFrom(node) {
    return this.timeline.tweens.find(({ target }) => target === node)?.shownFrom ?? 0;
  }

  tick() {
    if (this.mode === MODES.own && !this.isPaused) this.#moveTo(this.timeline.count + 1);
    super.tick();
  }

  settle() {
    if (this.mode !== MODES.own) this.#moveTo(this.startPosition + (this.mode === MODES.still ? 0 : this.#offset));
    else if (this.timeline.count < 0) this.#moveTo(0);
  }

  /** 把这一格该有的东西放好：时间轴上越靠前的越在上面。 */
  #place() {
    const before = this.#placed;
    this.#placed = new Set();
    for (const { target, stepFrame, isResting } of this.timeline.tweens) {
      if (isResting || target === this) continue;
      if (target instanceof Node) this.#put(target, stepFrame, before);
      else
        for (const { t: node, p: values } of [...(target.state ?? [])].reverse()) {
          Object.assign(node, values);
          this.#put(node, stepFrame, before);
        }
    }
    for (const node of before) if (!this.#placed.has(node)) this.drop(node);
  }
  #put(node, offset, before) {
    if (!(node instanceof Node) || node._off) return;
    this.add(node, 0);
    if (node instanceof Clip) {
      node.#offset = offset;
      // 重新出现的片段从头走起。
      if (node.mode === MODES.own && !before.has(node) && !this.#placed.has(node)) node.rewind();
    }
    this.#placed.add(node);
  }
  rewind() {
    this.timeline.rewind();
    this.currentFrame = 0;
    this.isPaused = false;
  }
}

export class Rectangle extends Open {
  constructor(x = 0, y = 0, width = 0, height = 0) {
    super();
    Object.assign(this, { x, y, width, height });
  }
}

/** 脚本里的 `createjs.Tween`：只用来开始一个变化。 */
class Tweens extends Open {
  static methods = { get: (target) => new Tween(target) };
}

/** 脚本里的 `createjs`。 */
export class Toolbox extends Open {
  static methods = { extend: (_, Kind) => new Kind() };
  Container = Group;
  MovieClip = Clip;
  Bitmap = Bitmap;
  Shape = Shape;
  Graphics = Pen;
  Rectangle = Rectangle;
  Tween = new Tweens();
  Ease = new Ease();
}
