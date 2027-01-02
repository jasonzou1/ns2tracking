/**
 * 把一个动画从头到尾排练一遍，不画出来：每个动作走完，看中间会不会出错、有没有看不懂的写法。
 */
import { boundsOf } from './bounds.js';

/** 每隔这么多格量一次画到了哪里，格格都量太慢。 */
const LOOK_EVERY = 4;
/** 文件有问题时一个动作可能没完没了。 */
const MOST_FRAMES = 2400;

/**
 * @typedef {object} Rehearsal
 * @property {string[]} labels   会做哪些动作；特效没有
 * @property {number} frames     一共几格
 * @property {string[]} problems 看不懂的写法，和放到一半的错误
 * @property {boolean} isBlank   从头到尾什么都没画，也没有叫人换动作、跳伤害
 */

/** @param {ReturnType<typeof import('./read-motion.js').readMotion>} create @returns {Rehearsal} */
export function rehearse(create) {
  let [frames, isBlank] = [0, true];
  // 有的特效自己什么都不画，只叫敌人换一个动作，画面在敌人的文件里。
  const motion = create(({ library }) => library.endsWith('/extension') && (isBlank = false));
  const labels = [...motion.labels.keys()];
  const errors = [];
  const run = (where, length, start) => {
    try {
      start();
      for (let i = 0; i < Math.min(length, MOST_FRAMES); i += 1) {
        motion.tick();
        frames += 1;
        if (i % LOOK_EVERY === 0 && boundsOf(motion)) isBlank = false;
      }
    } catch (error) {
      errors.push(`${where}：${error.message}`);
    }
  };
  if (labels.length === 0) run('播放', motion.length, () => motion.start());
  for (const [label, length] of motion.labels) run(label, length, () => motion.play(label));
  return { labels, frames, problems: [...errors, ...motion.problems], isBlank };
}
