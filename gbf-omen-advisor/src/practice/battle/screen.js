/**
 * 战斗画面：一块画布，左边是敌人，右边是队伍。一格一格放游戏的动画，没导入的用图片和自己画的光代替。
 * 谁站在哪里、怎么演在 core/motion/scene.js，这里管画布、时间和图片。
 */
import { actOf, keyOf, poseOf } from '../../core/motion/acts.js';
import { cardOf } from '../../core/motion/figures.js';
import { FRAMES_PER_SECOND, Scene, SIZE } from '../../core/motion/scene.js';
import { helpSpark, hitSpark } from '../../core/motion/sparks.js';
import { h } from '../../panel/dom.js';
import { initialOf } from '../parts.js';
import { openLooks } from './looks.js';

const FRAME_MS = 1000 / FRAMES_PER_SECOND;
/** 卡住一下以后不把落下的都补上，最多补这么久。 */
const MOST_LAG_MS = 250;
/** 画布的像素不超过这么多，再细也看不出来。 */
const MOST_PIXELS = 1280;
/** 特效最多等这么久，还没读好就不放了。 */
const PATIENCE_MS = 4000;
/** 奥义槽到这里就能放奥义。 */
const READY = 100;
const HELP_COLOR = '#ffe59a';

const DONE = Promise.resolve();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const aborted = (signal) => new Promise((resolve) => (signal.aborted ? resolve() : signal.addEventListener('abort', resolve, { once: true })));

export function openScreen(app) {
  const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { className: 'screen', ariaHidden: 'true', width: SIZE, height: SIZE }));
  const context = canvas.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const looks = openLooks(app);
  const scene = new Scene({ onBroken });
  /** keyOf(谁) → 这个人的资料，和现在的样子是照什么做的 @type {Map<string, {person: import('./looks.js').Person, hpMax: number, plan: string}>} */
  const people = new Map();
  let setup = null;
  let hasWon = false;

  /* ---------- 时间 ---------- */

  let request = 0;
  let last = 0;
  let owed = 0;
  /** 演一段的时候可以放快一点。 */
  let rate = 1;

  function paint() {
    context.reset();
    context.scale(canvas.width / SIZE, canvas.height / SIZE);
    scene.draw(context);
  }
  function loop(now) {
    request = 0;
    // 换到别的页了：不用再画，也不让等着的人一直等。
    if (!canvas.isConnected) return scene.settle();
    owed += Math.min(MOST_LAG_MS, now - last) * rate;
    last = now;
    const frames = Math.floor(owed / FRAME_MS);
    owed -= frames * FRAME_MS;
    for (let i = 0; i < frames; i += 1) scene.tick();
    if (frames > 0) paint();
    if (scene.isMoving) request = requestAnimationFrame(loop);
    return undefined;
  }
  /** 有东西变了：画一次，要动的话一直动下去。 */
  function wake() {
    paint();
    if (request || still.matches || !scene.isMoving) return;
    last = performance.now();
    request = requestAnimationFrame(loop);
  }

  new ResizeObserver(([{ contentRect }]) => {
    const size = Math.min(MOST_PIXELS, Math.round(contentRect.width * devicePixelRatio));
    if (size === 0 || size === canvas.width) return;
    canvas.width = size;
    canvas.height = size;
    paint();
  }).observe(canvas);

  /* ---------- 台上的人 ---------- */

  const colorOf = (element) => getComputedStyle(document.documentElement).getPropertyValue(`--${element || 'none'}`).trim();

  /** 动画放到一半出错了：人换成别的样子，特效就不放了。 */
  function onBroken(thing, error) {
    const name = (thing.look ?? thing).name ?? '';
    console.warn('动画放不下去', name, error);
    if (name) looks.giveUp(name, error);
    for (const [key, actor] of scene.actors) {
      if (actor !== thing) continue;
      const { person } = people.get(key);
      actor.dress(cardOf(person.side, person));
      dress(key);
    }
  }

  /** 读好这个人的样子再换上；没变的不换，免得动作从头来。 */
  async function dress(key) {
    const entry = people.get(key);
    const plan = looks.planOf(entry.person);
    const signature = JSON.stringify(plan);
    if (entry.plan === signature) return;
    entry.plan = signature;
    const look = await looks.lookOf(entry.person, plan, (cue) => scene.hear(cue));
    if (people.get(key) !== entry || entry.plan !== signature) return;
    scene.actors.get(key).dress(look);
    wake();
  }

  function seat(who, slot, { id, name, element, hpMax }, more = {}) {
    const key = keyOf(who);
    if (people.get(key)?.person.id !== id) {
      const person = { side: who.side, id, name, letter: initialOf(name), color: colorOf(element), ...more };
      people.set(key, { person, hpMax, plan: '' });
      scene.actors.delete(key);
      scene.seat(who, slot, () => cardOf(who.side, person));
    }
    const entry = people.get(key);
    entry.hpMax = hpMax;
    Object.assign(entry.person, more);
    scene.seat(who, slot);
    dress(key);
    return key;
  }

  function stand(who, hp, charge = 0) {
    const key = keyOf(who);
    scene.actors.get(key)?.stand(poseOf({ side: who.side, percent: (hp / people.get(key).hpMax) * 100, isReady: charge >= READY, hasWon }));
  }

  /* ---------- 特效 ---------- */

  /** 一段要用哪些文件：几组依次放，每组里前面的先用。 @returns {string[][]} */
  function filesFor({ effect, by, number }) {
    if (!effect || looks.files.isEmpty) return [];
    const faces = app.faces();
    const { files } = looks;
    if (effect === 'call') return (files.call(faces.clues('summons', setup.summons[number].id))[0] ?? []).map((name) => [name]);
    const clues = by.side === 'ally' ? { ...faces.clues('characters', setup.units[by.index].id), ...weaponOf(by.index) } : faces.clues('bosses', setup.foes[by.index].id);
    return [files[effect](clues, number)];
  }
  /** 主角的动画和奥义要看手上拿什么；资料库里的武器没有游戏编号，就用导入时带着的。 */
  function weaponOf(unit) {
    const { leader, id } = setup.units[unit];
    if (!leader) return {};
    const faces = app.faces();
    const own = setup.mainHand && faces.clues('weapons', setup.mainHand).images[0];
    const weapon = own || faces.clues('characters', id).weapon;
    return weapon ? { weapon } : {};
  }
  const handOf = ({ by }) => (by?.side === 'ally' ? weaponOf(by.index).weapon : undefined);

  function castsOf(act) {
    const groups = filesFor(act).map((names) => looks.readyOf(names, handOf(act)));
    return groups.flatMap((film) => (film ? { name: film.name, make: () => film.make((cue) => scene.hear(cue)) } : []));
  }

  return {
    element: canvas,
    /** 动画用不了的原因，导入图片的页面上列出来。 */
    looks,

    /** 照现在的战况站好。 @param {import('../../core/practice/setup.js').Setup} now @param {ReturnType<typeof import('../../core/practice/view.js').viewBattle>} view */
    update(now, view) {
      setup = now;
      hasWon = view.phase === 'won';
      looks.refresh();
      const seated = new Set();
      view.foes.forEach((foe, slot) => {
        const who = { side: 'foe', index: foe.index };
        seated.add(seat(who, slot, foe));
        stand(who, foe.hp);
      });
      view.front.forEach((unit, slot) => {
        if (!unit) return;
        const who = { side: 'ally', index: unit.index };
        seated.add(seat(who, slot, unit, weaponOf(unit.index)));
        stand(who, unit.hp, view.caOn ? unit.charge : 0);
      });
      for (const key of [...people.keys()]) if (!seated.has(key)) (people.delete(key), scene.actors.delete(key));
      wake();
    },

    /** 播放到一半时 HP、奥义槽的样子。 @param {import('../../core/practice/battle/fight.js').Frame['bars']} bars */
    setBars({ units, foes }) {
      units.forEach(([hp, charge], index) => people.has(keyOf({ side: 'ally', index })) && stand({ side: 'ally', index }, hp, charge));
      foes.forEach(([hp], index) => people.has(keyOf({ side: 'foe', index })) && stand({ side: 'foe', index }, hp));
    },

    /** 先把要放的特效读好，放的时候才不会卡。 @param {import('../../core/practice/battle/fight.js').Frame[]} frames @param {AbortSignal} signal */
    async prepare(frames, signal) {
      if (still.matches) return;
      const loading = frames.map(async (frame) => {
        const act = actOf(frame);
        for (const names of filesFor(act)) await looks.firstOf(names, handOf(act));
      });
      await Promise.race([Promise.all(loading), sleep(PATIENCE_MS), aborted(signal)]);
    },

    /**
     * 演一个画面。
     * @param {import('../../core/practice/battle/fight.js').Frame} frame
     * @param {{rate: number, signal: AbortSignal}} how rate 是放多快
     * @returns {{hit: Promise<void>, end: Promise<void>}} 打中的时候、演完的时候；打断了马上就到
     */
    perform(frame, { rate: wanted, signal }) {
      const act = actOf(frame);
      if (signal.aborted || still.matches || !canvas.isConnected || (!act.by && act.struck.length === 0)) return { hit: DONE, end: DONE };
      const element = frame.pops.find(({ kind, element: own }) => kind === 'damage' && own)?.element;
      const color = element ? colorOf(element) : '#ffffff';
      const sparks = [{ on: 'struck', make: () => hitSpark(color) }, { on: 'helped', make: () => helpSpark(HELP_COLOR) }];
      let [onHit, onEnd] = [];
      const hit = new Promise((resolve) => (onHit = resolve));
      const end = new Promise((resolve) => (onEnd = resolve));
      const stop = () => scene.settle();
      signal.addEventListener('abort', stop, { once: true });
      rate = wanted;
      scene.begin(act, { casts: castsOf(act), sparks, onHit, onEnd });
      end.then(() => {
        rate = 1;
        signal.removeEventListener('abort', stop);
      });
      wake();
      return { hit, end };
    },
  };
}
