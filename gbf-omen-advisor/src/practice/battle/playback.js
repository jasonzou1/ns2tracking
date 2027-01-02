/**
 * 把引擎给出的画面一个一个放出来：谁做了什么、打了多少、HP 怎么变。
 */
import { formatCount } from '../../core/labels.js';
import { h } from '../../panel/dom.js';

/** 每个画面至少停多少毫秒，动画放多快。 */
export const PACES = { slow: { pause: 1000, rate: 1 }, fast: { pause: 350, rate: 2.5 }, none: null };
/** 连续很多下的时候，前面这些写出来，剩下的只算进合计。 */
const MOST_NUMBERS = 8;

const wait = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    return signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/* ---------- 冒出来的字 ---------- */

const signed = (value) => `${value < 0 ? '-' : '+'}${Math.abs(value)}%`;

/** 每种画面写成什么字、用什么颜色；没列出来的不显示。 */
const WORDS = {
  heal: ({ value }) => ({ text: `+${formatCount(value)}`, tone: 'good' }),
  charge: ({ value }) => ({ text: `奥义槽 ${signed(value)}`, tone: 'charge' }),
  status: ({ text, side, blocked }) => (blocked ? { text: `${text} ${blocked}`, tone: 'blocked' } : { text, side }),
  level: ({ text }) => ({ text, tone: 'level' }),
  text: ({ text, tone }) => ({ text, tone }),
};

/** 同一个对象身上冒出来的：伤害一下一下的数字和合计，再加上其他的字。 */
function popsOf(pops) {
  const damages = pops.filter(({ kind }) => kind === 'damage');
  const total = damages.reduce((sum, { value }) => sum + value, 0);
  const numbers = damages.slice(0, MOST_NUMBERS).map(({ value, element, isCrit }) => h('span', { className: `damage ${isCrit ? 'crit' : ''}`, dataset: { element: element ?? '' } }, formatCount(value)));
  const words = pops.flatMap((pop) => WORDS[pop.kind]?.(pop) ?? []);
  // 同样的字只写一次，例如好几下都「回避」。
  const texts = words.filter(({ text }, i) => words.findIndex((other) => other.text === text) === i);
  const shown = [...numbers, ...texts.map(({ text, tone = '', side = '' }) => h('span', { className: `word ${tone}`, dataset: { side } }, text))];
  shown.forEach((element, i) => element.style.setProperty('--i', i));
  return damages.length > 1 ? [...shown, h('strong', { className: 'total' }, `${damages.length} 下 ${formatCount(total)}`)] : shown;
}

/* ---------- 播放 ---------- */

/**
 * @typedef {object} Part 画面上的一个人或者一个敌人
 * @property {HTMLElement} root
 * @property {HTMLElement} pops 数字冒出来的地方
 * @property {ReturnType<typeof import('../parts.js').gauge>} hp
 * @property {ReturnType<typeof import('../parts.js').gauge>} [charge]
 *
 * @typedef {{caption: HTMLElement, units: Map<number, Part>, foes: Map<number, Part>}} Parts
 */

/** @param {Parts} parts @param {import('../../core/practice/battle/fight.js').Frame['bars']} bars */
export function setBars({ units, foes }, bars) {
  for (const [index, { hp, charge }] of units) {
    hp.set(bars.units[index][0]);
    charge.set(bars.units[index][1]);
  }
  for (const [index, { hp }] of foes) hp.set(bars.foes[index][0]);
}

/**
 * @param {Parts} parts
 * @param {ReturnType<typeof import('./screen.js').openScreen>} screen
 * @param {import('../../core/practice/battle/fight.js').Frame[]} frames
 * @param {{pace: typeof PACES['slow']|null, signal: AbortSignal}} options 打断之后直接跳到最后
 */
export async function play(parts, screen, frames, { pace, signal }) {
  const partOf = ({ side, index }) => (side === 'ally' ? parts.units : parts.foes).get(index);
  const everyone = [...parts.units.values(), ...parts.foes.values()];
  const shown = pace ? frames.filter(({ pops, by }) => pops.length > 0 || by) : [];
  if (shown.length > 0) await screen.prepare(shown, signal);
  for (const frame of shown) {
    if (signal.aborted) break;
    const { title, by, pops, bars } = frame;
    const actor = by && partOf(by);
    parts.caption.textContent = [actor?.name, title].filter(Boolean).join(' · ');
    for (const part of everyone) {
      part.pops.replaceChildren();
      part.root.classList.toggle('acting', part === actor);
      part.root.classList.remove('hurt');
    }
    const { hit, end } = screen.perform(frame, { rate: pace.rate, signal });
    // 打中了才跳数字。
    await hit;
    for (const part of everyone) {
      const own = pops.filter(({ on }) => on && partOf(on) === part);
      part.pops.replaceChildren(...popsOf(own));
      part.root.classList.toggle('hurt', part !== actor && own.some(({ kind }) => kind === 'damage'));
    }
    setBars(parts, bars);
    screen.setBars(bars);
    await Promise.all([end, wait(pace.pause, signal)]);
  }
  parts.caption.textContent = '';
  for (const part of everyone) {
    part.pops.replaceChildren();
    part.root.classList.remove('acting', 'hurt');
  }
  setBars(parts, frames.at(-1).bars);
  screen.setBars(frames.at(-1).bars);
}
