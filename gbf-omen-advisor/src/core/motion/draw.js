/**
 * 把动画里的东西画到画布上：移动、旋转、透明度、发光、遮罩、渐变。
 * 图片由调用的人给，没有的那几块就空着。
 */
import { Bitmap, Group, Shape } from './nodes.js';

const RADIAN = Math.PI / 180;

/** 放大、旋转、倾斜、挪到位置，合成画布用的六个数。以 (regX, regY) 为中心。 @param {import('./nodes.js').Group} node */
export function matrixOf({ x, y, scaleX, scaleY, rotation, skewX, skewY, regX, regY }) {
  const [cos, sin] = [Math.cos(rotation * RADIAN), Math.sin(rotation * RADIAN)];
  const [downX, downY] = [Math.cos(skewY * RADIAN), Math.sin(skewY * RADIAN)];
  const [sideX, sideY] = [-Math.sin(skewX * RADIAN), Math.cos(skewX * RADIAN)];
  const a = (downX * cos + sideX * sin) * scaleX;
  const b = (downY * cos + sideY * sin) * scaleX;
  const c = (sideX * cos - downX * sin) * scaleY;
  const d = (sideY * cos - downY * sin) * scaleY;
  return [a, b, c, d, x - regX * a - regY * c, y - regX * b - regY * d];
}

/** @param {CanvasRenderingContext2D} context @param {any[][]} path */
function trace(context, path) {
  for (const [step, ...numbers] of path) context[step](...numbers);
}

/** @param {CanvasRenderingContext2D} context @param {import('./shapes.js').Paint} paint */
function colorOf(context, paint, pictureOf) {
  if (typeof paint === 'string') return paint;
  if (paint.kind === 'picture') {
    const picture = pictureOf(paint.name);
    return picture && context.createPattern(picture, paint.repeat);
  }
  const gradient = paint.kind === 'linear' ? context.createLinearGradient(...paint.points) : context.createRadialGradient(...paint.points);
  paint.colors.forEach((color, i) => gradient.addColorStop(paint.stops[i], color));
  return gradient;
}

function drawShape({ graphics }, context, pictureOf) {
  for (const { path, fill, stroke, line } of graphics?.patches ?? []) {
    context.beginPath();
    trace(context, path);
    if (fill) {
      context.fillStyle = colorOf(context, fill, pictureOf) ?? 'transparent';
      context.fill();
    }
    if (stroke) {
      context.strokeStyle = colorOf(context, stroke, pictureOf) ?? 'transparent';
      context.lineWidth = line.width;
      context.lineCap = line.cap;
      context.lineJoin = line.joint;
      context.miterLimit = line.miter;
      context.stroke();
    }
  }
}

function drawBitmap({ image, sourceRect }, context, pictureOf) {
  const picture = pictureOf(image);
  if (!picture) return;
  if (!sourceRect) {
    context.drawImage(picture, 0, 0);
    return;
  }
  // 写的范围可能超出图片，只画图片里面的。
  const [left, top] = [Math.max(0, sourceRect.x), Math.max(0, sourceRect.y)];
  const width = Math.min(picture.width, sourceRect.x + sourceRect.width) - left;
  const height = Math.min(picture.height, sourceRect.y + sourceRect.height) - top;
  if (width > 0 && height > 0) context.drawImage(picture, left, top, width, height, left - sourceRect.x, top - sourceRect.y, width, height);
}

/** 只露出这个图形里面的部分。图形有自己的位置，不跟着被它遮的东西走。 */
function clipBy(mask, context) {
  const before = context.getTransform();
  context.transform(...matrixOf(mask));
  context.beginPath();
  for (const { path } of mask.graphics.patches) trace(context, path);
  context.clip();
  context.setTransform(before);
}

const isShown = ({ visible, alpha, scaleX, scaleY }) => visible && alpha > 0 && scaleX !== 0 && scaleY !== 0;

/**
 * @param {import('./nodes.js').Group|Bitmap|Shape} node
 * @param {CanvasRenderingContext2D} context
 * @param {(name: string) => ImageBitmap|HTMLImageElement|null|undefined} pictureOf 动作图的名字 → 图片
 */
export function draw(node, context, pictureOf) {
  if (!isShown(node)) return;
  context.save();
  // 遮罩里什么图形都没有的时候等于没有遮罩。
  if (node.mask instanceof Shape && node.mask.graphics?.patches.length > 0) clipBy(node.mask, context);
  context.transform(...matrixOf(node));
  context.globalAlpha *= node.alpha;
  if (node.compositeOperation) context.globalCompositeOperation = /** @type {GlobalCompositeOperation} */ (node.compositeOperation);
  node.settle();
  if (node instanceof Group) for (const child of [...node.children]) draw(child, context, pictureOf);
  else if (node instanceof Bitmap) drawBitmap(node, context, pictureOf);
  else if (node instanceof Shape) drawShape(node, context, pictureOf);
  context.restore();
}
