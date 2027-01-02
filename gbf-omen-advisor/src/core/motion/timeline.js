/**
 * 动画的时间轴：片段里的每样东西从第几格到第几格变成什么样，走到哪一格要做什么。
 *
 * 动画文件由 Adobe Animate 导出，时间轴的规矩是 CreateJS 定的：一条时间轴上有很多「变化」，
 * 每个变化只管一样东西。这里照同样的规矩自己实现，只做动画文件用得到的部分。
 */
import { Open, ScriptFunction } from './script.js';

/** 还没开始走。 */
const BEFORE_START = -1;
/** 走完又从头来，没完没了。 */
export const FOREVER = -1;

/** 一直往前数的第 `count` 格，落在第几遍的第几格。走够了遍数就停在末尾。 */
function spotOf(count, { length, loops }) {
  if (length === 0) return { round: 0, frame: 0 };
  const round = Math.trunc(count / length);
  return loops !== FOREVER && round > loops ? { round: loops, frame: length } : { round, frame: count - round * length };
}

/** 从第 `from` 格走到第 `to` 格，中间经过每一遍的哪几格。`hasStart` 表示起点那一格也算。 */
function* rangesOf(track, from, to, isJump, hasStart) {
  const [start, end] = [spotOf(from, track), spotOf(to, track)];
  if (isJump) {
    yield [end.frame, end.frame, hasStart];
    return;
  }
  if (start.round === end.round && start.frame === end.frame && !hasStart) return;
  for (let round = start.round; round <= end.round; round += 1) {
    const isFirst = round === start.round;
    yield [isFirst ? start.frame : 0, round === end.round ? end.frame : track.length, hasStart || !isFirst];
  }
}

/** 一格一格往前走的东西。 */
class Track extends Open {
  /** 一共几格。 */
  length = 0;
  /** 现在在这一遍的第几格。 */
  frame = 0;
  /** 走完之后再走几遍。 */
  loops = 0;
  /** 一直往前数的格数。 */
  count = BEFORE_START;

  /** 走到第几格，摆成那一格的样子。 @param {number} wanted @returns {boolean} 有没有动 */
  seek(wanted) {
    const last = this.length * (this.loops + 1);
    const isOver = this.length === 0 || (this.loops !== FOREVER && wanted >= last);
    const count = isOver && this.length > 0 ? last : wanted;
    if (this.length === 0 ? this.count !== BEFORE_START : count === this.count) return false;
    this.count = count;
    this.frame = spotOf(count, this).frame;
    this.update(isOver);
    return true;
  }
  rewind() {
    this.count = BEFORE_START;
    this.frame = 0;
  }
}

/** 一样东西的变化。 */
export class Tween extends Track {
  static methods = {
    /** 保持这样几格。`isResting` 时连它的样子也不管。 */
    wait(frames, isResting = false) {
      if (frames > 0) this.#add(Number(frames), this.#steps.at(-1).values, null, isResting);
      return this;
    },
    /** 几格之内变成这样。 */
    to(values, frames, curve = null) {
      const before = this.#steps.at(-1);
      // 第一次提到的属性，之前一直是它现在的值。
      for (const key of Object.keys(values)) {
        if (Object.hasOwn(this.#steps[0].values, key)) continue;
        for (const step of this.#steps) step.values[key] = this.target[key] ?? null;
      }
      this.#add(Math.max(0, Number(frames) || 0), { ...before.values, ...values }, typeof curve === 'function' ? curve : null, false);
      return this;
    },
    /** 走到这里时做一件事。 */
    call(action, args = [], self = this.target) {
      if (action instanceof ScriptFunction) this.#actions.push({ frame: this.length, run: () => action.attempt(self, args) });
      return this;
    },
  };
  /** 一段一段的变化。第 0 段是最开始的样子。 */
  #steps = [{ from: 0, length: 0, values: {}, curve: null, isResting: true }];
  #actions = [];
  /** 这一段已经走了几格。 */
  stepFrame = 0;
  isResting = false;

  /** @param {Open} target 管的是谁 */
  constructor(target) {
    super();
    this.target = target;
  }

  #add(length, values, curve, isResting) {
    this.#steps.push({ from: this.length, length, values, curve, isResting });
    this.length += length;
  }

  /** @param {boolean} isOver */
  update(isOver) {
    const steps = this.#steps;
    if (steps.length === 1) return;
    let at = 1;
    while (at + 1 < steps.length && steps[at + 1].from <= this.frame) at += 1;
    const { from, length, values, curve, isResting } = steps[at];
    this.stepFrame = this.frame - from;
    this.isResting = isResting;
    if (isResting) return;
    const walked = isOver ? 1 : this.stepFrame / length;
    const ratio = curve ? curve(walked) : walked;
    for (const [key, before] of Object.entries(steps[at - 1].values)) {
      const after = values[key];
      const isGradual = before !== after && typeof before === 'number' && key !== 'startPosition';
      this.target[key] = isGradual ? before + (after - before) * ratio : ratio >= 1 ? after : before;
    }
  }

  /** 它管的东西从第几格开始看得到；一直都在的，和没说的，就是第 0 格。 */
  get shownFrom() {
    return this.#steps.find(({ values }) => !values._off)?.from ?? 0;
  }

  /** 做完从第几格到第几格要做的事。 @returns {boolean} 做着做着跳到别处去了，后面的不用做了 */
  act(start, end, isJump, hasStart) {
    const at = this.frame;
    for (const [from, to, hasFrom] of rangesOf(this, start, end, isJump, hasStart)) {
      for (const { frame, run } of this.#actions) {
        if (frame !== to && !(frame > from && frame < to) && !(hasFrom && frame === from)) continue;
        run();
        if (this.frame !== at) return true;
      }
    }
    return false;
  }
}

/** 一个片段的时间轴。 */
export class Timeline extends Track {
  static methods = {
    addTween(...tweens) {
      for (const tween of tweens) {
        this.tweens.push(tween);
        this.length = Math.max(this.length, tween.length);
      }
      return tweens.at(-1);
    },
  };
  /** @type {Tween[]} */
  tweens = [];

  update() {
    for (const tween of this.tweens) tween.seek(this.frame);
  }
  rewind() {
    super.rewind();
    for (const tween of this.tweens) tween.rewind();
  }

  /** 做完从 `from` 走到现在要做的事。 @param {number} from @param {boolean} isJump */
  act(from, isJump) {
    const at = this.count;
    for (const [start, end, hasStart] of rangesOf(this, from, this.count, isJump, !isJump && from === BEFORE_START)) {
      for (const tween of this.tweens) {
        tween.act(start, end, isJump, hasStart);
        if (this.count !== at) return;
      }
    }
  }
}
