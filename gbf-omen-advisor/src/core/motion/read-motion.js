/**
 * 读一个动画文件：一个人物（或者一招特效）和它会做的动作。
 *
 * 人物的文件里有一个大片段，上面贴着标签（`wait` 待机、`attack` 普攻、`mortal_A` 奥义……），
 * 跳到一个标签就放那个动作，动作本身又是一个叫「文件名_标签」的小片段。特效的文件没有标签，从头放到尾。
 */
import { boundsOf } from './bounds.js';
import { draw } from './draw.js';
import { Clip, Group, Toolbox } from './nodes.js';
import { make, Names, Open, runScript, ScriptError, ScriptFunction } from './script.js';

/**
 * 脚本叫游戏做的事，例如换一个动作、跳出伤害、震一下。
 * @typedef {{library: string, name: string, args: (string|number)[]}} Cue
 */

/** 游戏的某个功能。叫它做什么都只是报告一声。 */
class Library extends Open {
  static methods = {
    otherwise(name, args) {
      this.tell({ library: this.library, name, args: args.filter((arg) => ['string', 'number'].includes(typeof arg)) });
    },
  };
  constructor(library, tell) {
    super();
    Object.assign(this, { library, tell });
  }
}

/** 脚本里的 `require(["lib/sound"], function(a){…})`。 */
class Loader extends Open {
  static methods = {
    call(names, then) {
      if (then instanceof ScriptFunction) then.run(undefined, Array.from(names ?? [], (name) => new Library(String(name), this.tell)));
    },
  };
  constructor(tell) {
    super();
    this.tell = tell;
  }
}

/** 有的文件最里面还套着一层同名的，层数不会多。 */
const MOST_LAYERS = 3;
/** 特效主要的那一段叫「文件名_」加这几个字。 */
const MAIN_PARTS = ['special', 'effect', 'end', 'attack', 'damage'];
/** 主角的奥义停在第一格等着，要从这个标签开始放。 */
const BEGIN = 'special';

/** 一个放得动的动画。 */
export class Motion {
  /** 动作图的名字 → 图片，由放它的人填。 @type {Map<string, CanvasImageSource>} */
  sheets = new Map();
  #enter;

  /**
   * @param {string} name
   * @param {Group} root
   * @param {{problems: Set<string>, pictures: string[], enter: () => void}} file enter 是轮到这一份放了
   */
  constructor(name, root, { problems, pictures, enter }) {
    this.name = name;
    /** 整个动画，位置和大小由放它的人定。 */
    this.root = root;
    /** 播放时碰到的看不懂的写法。 */
    this.problems = problems;
    /** 用到哪些动作图。 */
    this.pictures = pictures;
    this.#enter = enter;
    let body = root;
    for (let i = 0; i < MOST_LAYERS && body[name] instanceof Group; i += 1) body = body[name];
    this.body = body;
  }

  /** 会做的动作和各有几格。 @returns {Map<string, number>} */
  get labels() {
    const { body } = this;
    if (!(body instanceof Clip)) return new Map();
    const marks = Object.entries(body.labels).sort(([, a], [, b]) => a - b);
    return new Map(marks.map(([label, from], i) => [label, this.#partOf(label)?.timeline.length || (marks[i + 1]?.[1] ?? body.timeline.length) - from]));
  }
  /** 一个动作自己的片段。 @param {string} label @returns {Clip|null} */
  #partOf(label) {
    const part = this.body[`${this.name}_${label}`];
    return part instanceof Clip ? part : null;
  }

  /** 特效主要的那几段。 @returns {Clip[]} */
  get #parts() {
    return MAIN_PARTS.map((part) => this.body[`${this.name}_${part}`]).filter((part) => part instanceof Clip);
  }
  /** 特效从头放到尾要几格。 */
  get length() {
    const { body } = this;
    return Math.max(1, ...this.#parts.map(({ timeline, labels }) => timeline.length - (labels[BEGIN] ?? 0)), body instanceof Clip ? body.timeline.length : 0);
  }
  /** 现在画到了哪里。 */
  get box() {
    return boundsOf(this);
  }

  /** 做一个动作，从头开始。 @param {string} label @returns {boolean} 会不会做 */
  play(label) {
    if (!(this.body instanceof Clip) || !Object.hasOwn(this.body.labels, label)) return false;
    this.#enter();
    Clip.methods.gotoAndPlay.call(this.body, label);
    const part = this.#partOf(label);
    if (part) Clip.methods.gotoAndPlay.call(part, 0);
    return true;
  }
  /** 特效从头放。 */
  start() {
    this.#enter();
    for (const clip of new Set([this.root, this.body])) if (clip instanceof Clip) Clip.methods.gotoAndPlay.call(clip, 0);
    for (const part of this.#parts) if (Object.hasOwn(part.labels, BEGIN)) Clip.methods.gotoAndPlay.call(part, BEGIN);
  }

  /** 过了一格。 */
  tick() {
    this.#enter();
    this.root.tick();
  }
  /** @param {CanvasRenderingContext2D} context @param {(name: string) => CanvasImageSource|null|undefined} [pictureOf] */
  draw(context, pictureOf = (name) => this.sheets.get(name)) {
    this.#enter();
    draw(this.root, context, pictureOf);
  }
}

/**
 * @param {string} name 文件名，例如 `npc_3040000000_01`
 * @param {string} source
 * @returns {(tell?: (cue: Cue) => void) => Motion} 每叫一次造一个新的，互不影响
 */
export function readMotion(name, source) {
  // 同一个文件可以同时放好几份（例如打中四个人），脚本只有一份，所以轮到谁放就报告给谁。
  let tellNow = () => {};
  const images = new Names();
  const given = { images, createjs: new Toolbox(), require: new Loader((cue) => tellNow(cue)) };
  const { vars, problems } = runScript(source, given);
  const kind = vars.get('lib')?.[name];
  if (!(kind instanceof ScriptFunction)) throw new ScriptError(`里面没有「${name}」`);
  return (tell = () => {}) => {
    const enter = () => void (tellNow = tell);
    enter();
    const root = make(kind);
    if (!(root instanceof Group)) throw new ScriptError('不是动画');
    return new Motion(name, root, { problems, pictures: [...images.asked], enter });
  };
}
