/**
 * 把面板上的卡片画成图片，可以贴到聊天里。照着屏幕上的位置自己重新画一遍，全程在这台电脑上，也不碰游戏页面。
 */

/** 画得比屏幕大一倍，放大也清楚。 */
const SCALE = 2;
const GAP = 10;
/** 画的时候加上这个类：点了才有用的东西都收起来，不留空白，见 pages.css。 */
const POSING = 'posing';

const pixels = (value) => Number.parseFloat(value) || 0;
const isVisible = (color) => !/^(?:transparent|rgba\(.*, 0\))$/.test(color);

/* ---------- 文字 ---------- */

/** 每个字在屏幕上的位置，这样换行和对齐都和看到的一样。看不见的空白没有宽度，跳过。 */
function placesOf(node) {
  const range = document.createRange();
  let at = 0;
  return [...node.data].flatMap((char) => {
    range.setStart(node, at);
    range.setEnd(node, (at += char.length));
    const [box] = range.getClientRects();
    return box?.width ? [{ char, left: box.left, top: box.top }] : [];
  });
}

const fontOf = ({ fontStyle, fontWeight, fontSize, fontFamily }) => `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;

function paintText(context, node, style) {
  context.font = fontOf(style);
  context.fillStyle = style.color;
  const { fontBoundingBoxAscent: ascent } = context.measureText('国');
  for (const { char, left, top } of placesOf(node)) context.fillText(char, left, top + ascent);
}

/* ---------- 方框、进度条、图片 ---------- */

function paintBox(context, box, style) {
  const radius = pixels(style.borderTopLeftRadius);
  if (isVisible(style.backgroundColor)) {
    context.fillStyle = style.backgroundColor;
    context.beginPath();
    context.roundRect(box.left, box.top, box.width, box.height, radius);
    context.fill();
  }
  const sides = ['Top', 'Right', 'Bottom', 'Left'].map((side) => ({ style: style[`border${side}Style`], width: style[`border${side}Style`] === 'none' ? 0 : pixels(style[`border${side}Width`]), color: style[`border${side}Color`] }));
  const draw = ({ style: kind, width, color }, trace) => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.setLineDash(kind === 'dashed' ? [3, 3] : []);
    context.beginPath();
    trace(width / 2);
    context.stroke();
    context.setLineDash([]);
  };
  // 四边都有的带圆角一起画，只有几边的分开画。
  if (sides.every(({ width }) => width > 0)) return draw(sides[0], (half) => context.roundRect(box.left + half, box.top + half, box.width - 2 * half, box.height - 2 * half, radius));
  const { left, right, top, bottom } = box;
  const edges = [(half) => [left, top + half, right, top + half], (half) => [right - half, top, right - half, bottom], (half) => [left, bottom - half, right, bottom - half], (half) => [left + half, top, left + half, bottom]];
  sides.forEach((side, i) => {
    if (side.width === 0) return;
    draw(side, (half) => {
      const [x1, y1, x2, y2] = edges[i](half);
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
    });
  });
}

/** 照 CSS 的 object-fit 放大、裁剪，位置写成百分比。 */
function paintImage(context, image, box, { objectFit, objectPosition, borderTopLeftRadius }) {
  const { naturalWidth: width, naturalHeight: height } = image;
  // 还没取出来，或者读不出来。
  if (width === 0 || height === 0) return;
  const [x, y] = objectPosition.split(' ').map((part) => pixels(part) / 100);
  const scale = Math[objectFit === 'contain' ? 'min' : 'max'](box.width / width, box.height / height);
  context.save();
  context.beginPath();
  context.roundRect(box.left, box.top, box.width, box.height, pixels(borderTopLeftRadius));
  context.clip();
  if (image.src.startsWith('blob:')) {
    context.drawImage(image, box.left + (box.width - width * scale) * x, box.top + (box.height - height * scale) * y, width * scale, height * scale);
  } else {
    // 向服务器要来的，浏览器不让读内容，画上去整张图都存不了，只能留一个空格子。
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--line');
    context.fill();
  }
  context.restore();
}

function paintProgress(context, element, box) {
  const fill = (color, width) => {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(box.left, box.top, width, box.height, box.height / 2);
    context.fill();
  };
  const colors = getComputedStyle(document.documentElement);
  fill(colors.getPropertyValue('--line'), box.width);
  if (element.value > 0) fill(colors.getPropertyValue(element.closest('.met') ? '--good' : '--accent'), Math.max(box.height, box.width * element.position));
}

/* ---------- SVG ---------- */

const numbers = (element, ...names) => names.map((name) => element[name].baseVal.value);

const SHAPES = {
  line(path, element) {
    const [x1, y1, x2, y2] = numbers(element, 'x1', 'y1', 'x2', 'y2');
    path.moveTo(x1, y1);
    path.lineTo(x2, y2);
  },
  polyline: (path, element) => [...element.points].forEach(({ x, y }) => path.lineTo(x, y)),
  circle(path, element) {
    const [x, y, radius] = numbers(element, 'cx', 'cy', 'r');
    path.arc(x, y, radius, 0, 2 * Math.PI);
  },
};

function paintShape(context, element, style) {
  const path = new Path2D();
  SHAPES[element.tagName](path, element);
  if (style.fill !== 'none' && element.tagName === 'circle') {
    context.fillStyle = style.fill;
    context.fill(path);
  }
  if (style.stroke === 'none') return;
  context.strokeStyle = style.stroke;
  context.lineWidth = pixels(style.strokeWidth);
  context.lineCap = style.strokeLinecap;
  context.lineJoin = style.strokeLinejoin;
  context.setLineDash(style.strokeDasharray === 'none' ? [] : style.strokeDasharray.split(',').map(pixels));
  context.stroke(path);
  context.setLineDash([]);
}

function paintLabel(context, element, style) {
  context.font = fontOf(style);
  context.fillStyle = style.fill;
  context.textAlign = { middle: 'center', end: 'right' }[style.textAnchor] ?? 'left';
  const [x = { value: 0 }] = element.x.baseVal;
  const [y = { value: 0 }] = element.y.baseVal;
  const [dy = { value: 0 }] = element.dy.baseVal;
  context.fillText(element.textContent, x.value, y.value + dy.value);
  context.textAlign = 'left';
}

/** SVG 里的坐标要先换算成屏幕上的。 */
function paintSvg(context, element) {
  const style = getComputedStyle(element);
  if (style.display === 'none') return;
  context.save();
  context.globalAlpha *= Number(style.opacity);
  if (element.tagName in SHAPES || element.tagName === 'text') {
    context.transform(...['a', 'b', 'c', 'd', 'e', 'f'].map((key) => element.getScreenCTM()[key]));
    if (element.tagName === 'text') paintLabel(context, element, style);
    else paintShape(context, element, style);
  }
  for (const child of element.children) paintSvg(context, child);
  context.restore();
}

/* ---------- 整张图 ---------- */

function paint(context, element) {
  if (element instanceof SVGElement) return paintSvg(context, element);
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  if (style.display === 'none') return;
  context.save();
  context.globalAlpha *= Number(style.opacity);
  if (element instanceof HTMLProgressElement) paintProgress(context, element, box);
  else {
    paintBox(context, box, style);
    if (element instanceof HTMLImageElement) paintImage(context, element, box, style);
    for (const child of element.childNodes) {
      if (child instanceof Text) paintText(context, child, style);
      else if (child instanceof Element) paint(context, child);
    }
  }
  context.restore();
}

/** 几张卡片排成几列，每张放到最短的那一列。 */
function arrange(boxes, columns) {
  const heights = Array(Math.min(columns, boxes.length)).fill(GAP);
  const width = boxes[0].width;
  const places = boxes.map((box) => {
    const column = heights.indexOf(Math.min(...heights));
    const place = { x: GAP + column * (width + GAP), y: heights[column] };
    heights[column] += box.height + GAP;
    return place;
  });
  return { places, width: GAP + heights.length * (width + GAP), height: Math.max(...heights) };
}

/** @param {Element[]} cards @param {{columns?: number}} [options] @returns {HTMLCanvasElement} */
export function drawCards(cards, options = {}) {
  for (const card of cards) card.classList.add(POSING);
  try {
    return draw(cards, options);
  } finally {
    for (const card of cards) card.classList.remove(POSING);
  }
}

function draw(cards, { columns = 1 }) {
  const boxes = cards.map((card) => card.getBoundingClientRect());
  const { places, width, height } = arrange(boxes, columns);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(width * SCALE), height: Math.ceil(height * SCALE) });
  const context = canvas.getContext('2d');
  context.scale(SCALE, SCALE);
  context.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
  context.fillRect(0, 0, width, height);
  cards.forEach((card, i) => {
    context.save();
    context.translate(places[i].x - boxes[i].left, places[i].y - boxes[i].top);
    paint(context, card);
    context.restore();
  });
  return canvas;
}

/** 点下去的时候就要有结果，所以用同步的写法。 @param {HTMLCanvasElement} canvas */
export function canvasToBlob(canvas) {
  const [, data] = canvas.toDataURL('image/png').split(',');
  return new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: 'image/png' });
}
