/**
 * 没有游戏的特效时用的：打中时一圈光线，得到强化时往上飘的光点。
 */
const RAYS = 9;
const MOTES = 7;
const TURN = 2 * Math.PI;

/** @param {number} frames @param {(context: CanvasRenderingContext2D, t: number) => void} paint t 从 0 到 1 */
function effect(frames, paint) {
  let age = 0;
  return {
    length: frames,
    start: () => void (age = 0),
    tick: () => void (age += 1),
    draw(context) {
      const t = Math.min(1, age / frames);
      context.globalAlpha *= 1 - t * t;
      paint(context, t);
    },
  };
}

/** @param {string} color */
export const hitSpark = (color) =>
  effect(9, (context, t) => {
    context.strokeStyle = color;
    context.lineCap = 'round';
    context.lineWidth = 7 * (1 - t) + 1;
    const [from, to] = [14 + 46 * t, 30 + 80 * Math.sqrt(t)];
    for (let i = 0; i < RAYS; i += 1) {
      // 长短不一，看起来不那么整齐。
      const [angle, reach] = [(i / RAYS) * TURN + 0.3, to * (i % 2 ? 0.7 : 1)];
      context.beginPath();
      context.moveTo(Math.cos(angle) * from, Math.sin(angle) * from);
      context.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
      context.stroke();
    }
  });

/** @param {string} color */
export const helpSpark = (color) =>
  effect(16, (context, t) => {
    context.fillStyle = color;
    for (let i = 0; i < MOTES; i += 1) {
      const side = ((i * 37) % 80) - 40;
      const rise = 50 - 110 * t - ((i * 23) % 40);
      context.beginPath();
      context.arc(side, rise, 4.5 * (1 - t * 0.6), 0, TURN);
      context.fill();
    }
  });
