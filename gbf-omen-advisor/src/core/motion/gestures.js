/**
 * 没有动画、只有一张图的人怎么动：往前冲一下、跳一下、晃一晃、倒下。
 * 有动画但是文件里没有这个动作时也用它。
 */

/** 去和回各一半，中间最远。 */
const thereAndBack = (t) => Math.sin(Math.PI * Math.min(1, t));

/**
 * @typedef {object} Gesture
 * @property {number} frames 要几格；倒下以后一直躺着
 * @property {(age: number) => {x?: number, y?: number, angle?: number, alpha?: number}} at 第几格时挪到哪里，x 是往对手那边
 */
const make = (frames, at) => ({ frames, at: (age) => at(Math.min(1, age / frames)) });

const GESTURES = [
  [/^mortal/, make(20, (t) => ({ x: thereAndBack(t) * 120, y: thereAndBack(t) * -30 }))],
  [/attack|double|triple|quadruple/, make(10, (t) => ({ x: thereAndBack(t) * 55 }))],
  [/^damage/, make(8, (t) => ({ x: Math.sin(t * 6 * Math.PI) * 9 * (1 - t) }))],
  [/^dead/, make(14, (t) => ({ y: t * 10, angle: t * -0.2, alpha: 1 - t * 0.7 }))],
  [/^win/, make(16, (t) => ({ y: -Math.abs(Math.sin(t * 2 * Math.PI)) * 22 }))],
  [/./, make(12, (t) => ({ y: thereAndBack(t) * -20 }))],
];

/** @param {string} label 动作的名字 @returns {Gesture} */
export const gestureOf = (label) => GESTURES.find(([pattern]) => pattern.test(label))[1];
