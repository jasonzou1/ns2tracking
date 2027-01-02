/**
 * 整个战斗画面：谁站在哪里、正在放哪些特效、这一段演到哪了。一格一格往前走，再画到画布上。
 *
 * 大小照游戏的动画来：盖满画面的特效就是 640 宽，从左上角开始画。
 */
import { keyOf } from './acts.js';
import { Actor } from './actor.js';
import { isFullScreen } from './files.js';

/** 画面的宽和高。 */
export const SIZE = 640;
/** 每秒几格，和游戏的战斗数据里写的一样。 */
export const FRAMES_PER_SECOND = 24;

/** 每个位置脚下的点：敌人在左边，四名队员在右边前后错开。 */
const SPOTS = {
  ally: [{ x: 432, y: 312 }, { x: 562, y: 382 }, { x: 432, y: 468 }, { x: 562, y: 546 }],
  foe: [{ x: 196, y: 540 }],
};
/** 敌人的特殊技打好几个人时，放在队伍中间。 */
const PARTY = { x: 496, y: 510 };
/** 奥义的特效画在比脚下低一点的地方。 */
const BELOW = 96;
/** 连着打的几下，特效也隔这么多格。 */
const SWING_GAP = 10;
/** 没有特效说什么时候打中，就当作动手以后的这一格。 */
const HIT_AT = 6;
/** 一段最多演这么久，文件有问题时不会一直等下去。 */
const LONGEST = 30 * FRAMES_PER_SECOND;

/**
 * @typedef {object} Player 放得动的特效：游戏的动画（见 read-motion.js）或者自己画的（见 sparks.js）
 * @property {string} [name]
 * @property {number} length 几格
 * @property {() => void} start
 * @property {() => void} tick
 * @property {(context: CanvasRenderingContext2D) => void} draw
 *
 * @typedef {object} Cast 要放的一种特效
 * @property {() => Player} make 放几个就造几个
 * @property {string} [name]     文件名，看得出该放在哪里
 * @property {'struck'|'helped'} [on] 自己画的没有文件名，直接说画在谁身上
 */

/** 放着的一个特效。 */
class Effect {
  /** @param {Player} player @param {{x: number, y: number, isBehind?: boolean, delay?: number}} place */
  constructor(player, { x, y, isBehind = false, delay = 0 }) {
    Object.assign(this, { player, x, y, isBehind, delay, left: player.length });
    if (delay === 0) player.start();
  }
  get isOver() {
    return this.left <= 0;
  }
  tick() {
    if (this.delay > 0) {
      this.delay -= 1;
      if (this.delay === 0) this.player.start();
      return;
    }
    this.player.tick();
    this.left -= 1;
  }
  draw(context) {
    if (this.delay > 0) return;
    context.save();
    context.translate(this.x, this.y);
    this.player.draw(context);
    context.restore();
  }
}

export class Scene {
  /** keyOf(谁) → 台上的人 @type {Map<string, Actor>} */
  actors = new Map();
  /** @type {Effect[]} */
  #effects = [];
  /** 正在演的一段。 */
  #act = null;
  #onBroken;

  /** @param {{onBroken: (thing: Actor|Player, error: Error) => void}} handlers 动画放到一半出错了 */
  constructor({ onBroken }) {
    this.#onBroken = onBroken;
  }

  /** 有东西在动，要一直画。 */
  get isMoving() {
    return this.#act !== null || this.#effects.length > 0 || [...this.actors.values()].some(({ isMoving }) => isMoving);
  }

  /**
   * 让一个人上台，已经在台上的挪到这个位置。
   * @param {import('./acts.js').Who} who @param {number} slot 第几个位置 @param {() => import('./actor.js').Look} lookOf
   * @returns {Actor}
   */
  seat(who, slot, lookOf) {
    const key = keyOf(who);
    if (!this.actors.has(key)) this.actors.set(key, new Actor(who.side, lookOf()));
    const actor = this.actors.get(key);
    actor.spot = SPOTS[who.side][slot] ?? SPOTS[who.side].at(-1);
    return actor;
  }

  /**
   * 一种特效要放几个、放在哪里。
   * @param {import('./acts.js').Act} act @param {Cast} cast
   * @returns {{x: number, y: number, isBehind?: boolean, delay?: number}[]}
   */
  placesOf({ effect, by, number, struck, helped }, { name = '', on }) {
    if (isFullScreen(name)) return [{ x: 0, y: 0, isBehind: /_s3(?:_|$)/.test(name) }];
    const at = (list, point) => list.flatMap((who) => this.actors.get(keyOf(who))?.[point] ?? []);
    const perSwing = (places) => (effect === 'hit' ? places.flatMap((place) => Array.from({ length: Math.max(1, number) }, (_, i) => ({ ...place, delay: i * SWING_GAP }))) : places);
    if (on) return perSwing(at(on === 'struck' ? struck : helped, 'middle'));
    const [caster] = by ? at([by], 'anchor') : [];
    const targets = at(struck, 'spot');
    const [target = by?.side === 'foe' ? PARTY : SPOTS.foe[0]] = targets;
    if (effect === 'hit') return perSwing(targets);
    if (effect === 'charge') return [{ x: target.x, y: target.y + BELOW, isBehind: true }];
    if (effect === 'skill' && targets.length === 0) return helped.length > 0 ? at(helped, 'anchor') : caster ? [caster] : [];
    if (effect === 'special' && targets.length !== 1) return [PARTY];
    return effect === 'skill' ? targets : [target];
  }

  /**
   * 开始演一段。上一段没演完的话就不演了。
   * @param {import('./acts.js').Act} act
   * @param {object} how
   * @param {Cast[]} how.casts     游戏的特效，依次放
   * @param {Cast[]} how.sparks    没有游戏的特效时，打中的时候一起放
   * @param {() => void} how.onHit 打中了，数字可以跳出来了
   * @param {() => void} how.onEnd
   */
  begin(act, { casts, sparks, onHit, onEnd }) {
    this.settle();
    const actor = act.by ? this.actors.get(keyOf(act.by)) : null;
    this.#act = { act, actor, onHit, onEnd, queue: [...casts], sparks: casts.length > 0 ? [] : sparks, age: 0, isHit: false };
    actor?.perform(act.moves);
    this.#follow();
    // 没有人动手（连锁、毒）就不用等。
    if (!actor && casts.length === 0) this.#hit();
  }
  /** 放下一个特效。 */
  #follow() {
    const { act, actor, queue } = this.#act;
    const cast = queue.shift();
    if (!cast) return;
    this.#cast(cast);
    if (actor && act.effect === 'charge' && isFullScreen(cast.name ?? '')) actor.isHidden = true;
  }
  #cast(cast) {
    for (const place of this.placesOf(this.#act.act, cast)) this.#effects.push(new Effect(cast.make(), place));
  }

  /** 特效或者动作的脚本叫游戏做的事。 @param {import('./read-motion.js').Cue} cue */
  hear({ name, args }) {
    if (!this.#act) return;
    if (name === 'mDamage') this.#hit();
    if (name === 'mChangeMotion') this.#act.actor?.change(String(args[0]));
  }
  #hit() {
    const { act, onHit, isHit, sparks } = this.#act;
    if (isHit) return;
    this.#act.isHit = true;
    for (const spark of sparks) this.#cast(spark);
    for (const who of act.struck) this.actors.get(keyOf(who))?.perform([['damage', 'damage_1']]);
    onHit();
  }

  /** 不演了，马上都站好。 */
  settle() {
    const ended = this.#act;
    this.#act = null;
    this.#effects = [];
    for (const actor of this.actors.values()) actor.settle();
    if (!ended) return;
    if (!ended.isHit) ended.onHit();
    ended.onEnd();
  }

  /** 过了一格。 */
  tick() {
    for (const actor of this.actors.values()) this.#guard(actor, () => actor.tick());
    for (const effect of this.#effects) this.#guard(effect, () => effect.tick());
    this.#effects = this.#effects.filter(({ isOver }) => !isOver);
    const now = this.#act;
    if (!now) return;
    now.age += 1;
    const isQuiet = this.#effects.length === 0;
    if (isQuiet && now.queue.length > 0) this.#follow();
    else if (isQuiet && now.age >= HIT_AT) this.#hit();
    const isDone = now.isHit && this.#effects.length === 0 && now.queue.length === 0 && !now.actor?.isBusy;
    if (isDone || now.age > LONGEST) this.#finish(now);
  }
  #finish({ actor, isHit, onHit, onEnd }) {
    this.#act = null;
    this.#effects = [];
    if (actor) actor.isHidden = false;
    if (!isHit) onHit();
    onEnd();
  }

  /** @param {CanvasRenderingContext2D} context */
  draw(context) {
    const effects = (isBehind) => this.#effects.filter((effect) => effect.isBehind === isBehind);
    // 敌人在后面；队员站得越靠下，画得越靠前。
    const people = [...this.actors.values()].sort((a, b) => Number(a.side === 'ally') - Number(b.side === 'ally') || a.spot.y - b.spot.y);
    for (const thing of [...effects(true), ...people, ...effects(false)]) this.#guard(thing, () => thing.draw(context));
  }

  /** 读得懂的文件放到一半也可能出错，那就只丢掉这一个，别的照常。 */
  #guard(thing, work) {
    try {
      work();
    } catch (error) {
      if (thing instanceof Effect) thing.left = 0;
      this.#onBroken(thing instanceof Effect ? thing.player : thing, error);
    }
  }
}
