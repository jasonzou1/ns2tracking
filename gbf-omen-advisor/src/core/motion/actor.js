/**
 * 台上的一个人：站着时一直做同一个动作，轮到自己时依次做几个，做完再站回去。
 */
import { poseOf } from './acts.js';
import { gestureOf } from './gestures.js';

/** 连着打几下时，隔这么多格就接下一下，不等前一下做完。 */
const SWING_GAP = 10;
/** 这些做完就停在最后，别的站着的样子会一遍一遍重复。 */
const ONCE = /^(?:dead|win)/;
/** 特效叫人做的动作，这几格里刚好开始做的话就不用重来。 */
const JUST_BEGUN = 12;
/** 画得比这里更大的缩小，免得挡住别人。 */
const ROOM = { ally: { width: 300, height: 300 }, foe: { width: 400, height: 470 } };

/**
 * @typedef {object} Look 一个人的样子：一个动画（见 read-motion.js）或者一张图（见 figures.js）
 * @property {(context: CanvasRenderingContext2D) => void} draw
 * @property {{left: number, top: number, right: number, bottom: number}|null} box 站着时画到了哪里
 * @property {(label: string) => boolean} [play]
 * @property {() => void} [tick]
 * @property {Map<string, number>} [labels]
 */

export class Actor {
  /** 脚下的位置。 */
  spot = { x: 0, y: 0 };
  /** 放盖满画面的奥义时，特效里已经画着这个人。 */
  isHidden = false;
  /** 正在做动作。 */
  isBusy = false;

  /** @type {Look} */
  #look;
  #labels = new Map();
  #fit = { scale: 1, x: 0, y: 0 };
  #stance = ['wait'];
  #moves = [];
  #label = '';
  /** 现在这个动作还剩几格。 */
  #left = Infinity;
  /** @type {import('./gestures.js').Gesture|null} */
  #gesture = null;
  #age = 0;

  /** @param {'ally'|'foe'} side @param {Look} look */
  constructor(side, look) {
    this.side = side;
    this.dress(look);
  }

  /** 换一个样子，例如动画读好了。 @param {Look} look */
  dress(look) {
    this.#look = look;
    this.#labels = look.labels ?? new Map();
    // 用平常站着的样子量大小，倒下的、正在放招的都不算。
    poseOf({ side: this.side, percent: 100 }).some((name) => this.#play(name));
    look.tick?.();
    const { left, top, right, bottom } = look.box ?? { left: 0, top: 0, right: 0, bottom: 0 };
    const room = ROOM[this.side];
    const scale = Math.min(1, room.width / (right - left || 1), room.height / (bottom - top || 1));
    // 画出来的范围，底边的中间放在脚下。
    this.#fit = { scale, x: (-scale * (left + right)) / 2, y: -scale * bottom };
    this.#rest();
  }
  get look() {
    return this.#look;
  }
  /** 特效跟着人走的时候，放在动画自己的原点。 */
  get anchor() {
    return { x: this.spot.x + this.#fit.x, y: this.spot.y + this.#fit.y };
  }
  /** 身体中间大概在哪里。 */
  get middle() {
    const { top, bottom } = this.#look.box ?? { top: -160, bottom: 0 };
    return { x: this.spot.x, y: this.spot.y - (this.#fit.scale * (bottom - top)) / 2 };
  }
  /** 一直要一格一格画，还是画一次就够。 */
  get isMoving() {
    return this.isBusy || this.#labels.size > 0 || this.#age < (this.#gesture?.frames ?? 0);
  }

  /** 依次做几个动作。 @param {string[][]} moves 每个写着几个名字，会做哪个就做哪个 */
  perform(moves) {
    if (moves.length === 0) return;
    this.#moves = [...moves];
    this.isBusy = true;
    this.#next();
  }
  /** 特效的脚本叫这个人换一个动作。 @param {string} label */
  change(label) {
    if (this.#label === label && this.#age < JUST_BEGUN) return;
    if (this.#labels.has(label)) this.perform([[label]]);
  }
  /** 站着的样子换了。正在做动作的话，做完再换。 @param {string[]} stance */
  stand(stance) {
    const isSame = stance.join() === this.#stance.join();
    this.#stance = stance;
    if (!isSame && !this.isBusy) this.#rest();
  }
  /** 不做了，马上站好。 */
  settle() {
    this.isHidden = false;
    if (this.isBusy) this.#rest();
  }

  /** 过了一格。 */
  tick() {
    this.#age += 1;
    this.#look.tick?.();
    this.#left -= 1;
    if (this.#left > 0) return;
    if (this.isBusy) this.#next();
    else this.#rest();
  }

  /** @param {CanvasRenderingContext2D} context */
  draw(context) {
    if (this.isHidden) return;
    const { x = 0, y = 0, angle = 0, alpha = 1 } = this.#gesture?.at(this.#age) ?? {};
    const forward = this.side === 'ally' ? -1 : 1;
    context.save();
    context.translate(this.spot.x + x * forward, this.spot.y + y);
    context.rotate(angle * forward);
    context.globalAlpha *= alpha;
    context.translate(this.#fit.x, this.#fit.y);
    context.scale(this.#fit.scale, this.#fit.scale);
    this.#look.draw(context);
    context.restore();
  }

  #next() {
    const names = this.#moves.shift();
    if (!names) return this.#rest();
    const label = names.find((name) => this.#play(name));
    this.#label = label ?? '';
    this.#gesture = label ? null : gestureOf(names[0]);
    const frames = label ? this.#labels.get(label) : this.#gesture.frames;
    this.#left = this.#moves.length > 0 ? Math.min(SWING_GAP, frames) : frames;
    this.#age = 0;
    return undefined;
  }
  #rest() {
    this.#moves = [];
    this.isBusy = false;
    const label = this.#stance.find((name) => this.#play(name));
    const isLast = ONCE.test(label ?? this.#stance[0]);
    // 只有一张图的平时不动，倒下、赢了才动一下。
    this.#gesture = !label && isLast ? gestureOf(this.#stance[0]) : null;
    this.#left = label && !isLast ? this.#labels.get(label) : Infinity;
    this.#age = 0;
  }
  #play(name) {
    return this.#labels.has(name) && this.#look.play(name);
  }
}
