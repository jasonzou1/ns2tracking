/**
 * 没有动画的人用一张图代替：有透明背景的立绘直接站着，别的装进一个框里，连图都没有就写一个字。
 * 脚下的中间是原点。
 */

/** 框的大小；图片比框大就缩小。 */
const CARD = { ally: { width: 98, height: 118 }, foe: { width: 300, height: 250 } };
const LETTER = { ally: CARD.ally, foe: { width: 210, height: 210 } };
/** 立绘画多高。 */
const TALL = { ally: 200, foe: 420 };
/** 头像的脸在上面，放不下时少切上面、多切下面。 */
const FACE_AT = 0.12;

const boxOf = ({ width, height }) => ({ left: -width / 2, top: -height, right: width / 2, bottom: 0 });

/** 脚下的影子。 */
function drawShadow(context, width) {
  context.fillStyle = 'rgba(0, 0, 0, 0.35)';
  context.beginPath();
  context.ellipse(0, 0, width * 0.55, width * 0.13, 0, 0, 2 * Math.PI);
  context.fill();
}

/**
 * 装在框里的图。
 * @param {'ally'|'foe'} side
 * @param {{image?: HTMLImageElement|null, letter: string, color: string, font?: string}} content 没有图时写字
 * @returns {import('./actor.js').Look}
 */
export function cardOf(side, { image = null, letter, color, font = 'sans-serif' }) {
  // 敌人的图有横有竖，框跟着图走；队员的框一样大，这样站得整齐。
  const scale = image && side === 'foe' ? Math.min(CARD.foe.width / image.width, CARD.foe.height / image.height) : 0;
  const { width, height } = scale ? { width: image.width * scale, height: image.height * scale } : (image ? CARD : LETTER)[side];
  const box = boxOf({ width, height });
  const fill = (context) => {
    if (image) {
      const cover = Math.max(width / image.width, height / image.height);
      const [cutWidth, cutHeight] = [width / cover, height / cover];
      context.drawImage(image, (image.width - cutWidth) / 2, (image.height - cutHeight) * FACE_AT, cutWidth, cutHeight, box.left, box.top, width, height);
      return;
    }
    context.globalAlpha *= 0.3;
    context.fillStyle = color;
    context.fillRect(box.left, box.top, width, height);
    context.globalAlpha /= 0.3;
    context.fillStyle = color;
    context.font = `700 ${Math.round(height * 0.46)}px ${font}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(letter, 0, -height / 2);
  };
  return {
    box,
    draw(context) {
      drawShadow(context, width);
      context.beginPath();
      context.roundRect(box.left, box.top, width, height, 10);
      context.fillStyle = '#101a2a';
      context.fill();
      context.save();
      context.clip();
      fill(context);
      context.restore();
      context.strokeStyle = color;
      context.lineWidth = 3;
      context.stroke();
    },
  };
}

/**
 * 背景透明的立绘。
 * @param {'ally'|'foe'} side
 * @param {HTMLImageElement} image
 * @param {{x: number, y: number, width: number, height: number}} area 图里画着人的那一块
 * @returns {import('./actor.js').Look}
 */
export function standingOf(side, image, { x, y, width, height }) {
  const scale = TALL[side] / height;
  const size = { width: width * scale, height: height * scale };
  const box = boxOf(size);
  return {
    box,
    draw(context) {
      drawShadow(context, Math.min(size.width, size.height * 0.5));
      context.drawImage(image, x, y, width, height, box.left, box.top, size.width, size.height);
    },
  };
}
