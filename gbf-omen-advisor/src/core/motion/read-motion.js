/**
 * 读一个动画文件：一个人物（或者一招特效）和它会做的动作。
 *
 * 人物的文件里有一个大片段，上面贴着标签（`wait` 待机、`attack` 普攻、`mortal_A` 奥义……），
 * 跳到一个标签就放那个动作，动作本身又是一个叫「文件名_标签」的小片段。特效的文件没有标签，从头放到尾。
 */
import { Clip, Group, imageNames, Toolbox } from './nodes.js';
import { make, Open, runScript, ScriptError, ScriptFunction } from './script.js';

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

/** 一个放得动的动画。 */
export class Motion {
  /** 一直没动过的那几格里最后一个动作。 @type {Clip|null} */
  #current = null;

  /** @param {string} name @param {Group} root @param {Set<string>} problems */
  constructor(name, root, problems) {
    this.name = name;
    /** 整个动画，位置和大小由放它的人定。 */
    this.root = root;
    /** 播放时碰到的看不懂的写法。 */
    this.problems = problems;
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

  /** 特效从头放到尾要几格。 */
  get length() {
    const { body, name } = this;
    const parts = [`${name}_special`, `${name}_effect`, `${name}_end`].map((part) => body[part]).filter((part) => part instanceof Clip);
    return Math.max(1, ...parts.map(({ timeline }) => timeline.length), body instanceof Clip ? body.timeline.length : 0);
  }

  /** 做一个动作，从头开始。 @param {string} label @returns {boolean} 会不会做 */
  play(label) {
    if (!(this.body instanceof Clip) || !Object.hasOwn(this.body.labels, label)) return false;
    Clip.methods.gotoAndPlay.call(this.body, label);
    this.#current = this.#partOf(label);
    this.#current && Clip.methods.gotoAndPlay.call(this.#current, 0);
    return true;
  }
  /** 特效从头放。 */
  start() {
    for (const clip of new Set([this.root, this.body])) if (clip instanceof Clip) Clip.methods.gotoAndPlay.call(clip, 0);
  }

  /** 过了一格。 */
  tick() {
    this.root.tick();
  }
}

/**
 * @param {string} name 文件名，例如 `npc_3040000000_01`
 * @param {string} source
 * @returns {(tell?: (cue: Cue) => void) => Motion} 每叫一次造一个新的，互不影响
 */
export function readMotion(name, source) {
  let listener = () => {};
  const given = { images: imageNames, createjs: new Toolbox(), require: new Loader((cue) => listener(cue)) };
  const { vars, problems } = runScript(source, given);
  const kind = vars.get('lib')?.[name];
  if (!(kind instanceof ScriptFunction)) throw new ScriptError(`里面没有「${name}」`);
  return (tell = () => {}) => {
    // 造的时候和播放时脚本都会叫游戏做事，同一个文件放两份时不分是谁叫的，所以一个文件一次只放一份。
    listener = tell;
    const root = make(kind);
    if (!(root instanceof Group)) throw new ScriptError('不是动画');
    return new Motion(name, root, problems);
  };
}
