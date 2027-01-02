/**
 * 战斗画面里的人和特效用什么来画。
 *
 * 人：游戏的动画，动作图齐了才用；没有就用背景透明的立绘；再没有用头像；连头像都没有就写一个字。
 * 特效：只用游戏的动画，没有的由 core/motion/sparks.js 代替。
 */
import { isMotionName } from '../../core/cache/motion-key.js';
import { cardOf, standingOf } from '../../core/motion/figures.js';
import { createFiles } from '../../core/motion/files.js';
import { keyOfSheet } from '../../core/motion/sheets.js';

/* ---------- 立绘 ---------- */

/** 缩到这么宽来看，够准了。 */
const LOOK_WIDTH = 80;
/** 比这更淡的当作透明。 */
const FAINT = 20;

/**
 * 图里画着人的那一块。四个角都不透明的是整张都画满的图，不能当立绘。
 * @param {HTMLImageElement} image @returns {{x: number, y: number, width: number, height: number}|null}
 */
function figureIn(image) {
  const [width, height] = [LOOK_WIDTH, Math.max(1, Math.round((LOOK_WIDTH * image.height) / image.width))];
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  let pixels;
  try {
    pixels = context.getImageData(0, 0, width, height).data;
  } catch {
    // 从服务器来的图，浏览器不让看里面的内容。
    return null;
  }
  const isInk = (x, y) => pixels[(y * width + x) * 4 + 3] > FAINT;
  if ([[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].every(([x, y]) => isInk(x, y))) return null;
  const [columns, rows] = [[], []];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!isInk(x, y)) continue;
      columns.push(x);
      rows.push(y);
    }
  }
  if (columns.length === 0) return null;
  const scale = image.width / width;
  const [left, top] = [Math.min(...new Set(columns)), rows[0]];
  return { x: left * scale, y: top * scale, width: (Math.max(...new Set(columns)) + 1 - left) * scale, height: (rows.at(-1) + 1 - top) * scale };
}

/* ---------- 动画 ---------- */

/**
 * @typedef {object} Film 动作图都齐了的动画，拿来就能放
 * @property {string} name
 * @property {(tell: (cue: import('../../core/motion/read-motion.js').Cue) => void) => import('../../core/motion/read-motion.js').Motion} make
 *
 * @typedef {object} Person 台上的一个人
 * @property {'ally'|'foe'} side
 * @property {string} id
 * @property {string} name
 * @property {string} letter 没有图时写的字
 * @property {string} color
 * @property {string} [weapon] 主角的主手武器
 */

export function openLooks(app) {
  const { pictures } = app;
  const { motions } = pictures;
  /** 名字和主手武器 → 动画 @type {Map<string, Promise<Film|null>>} */
  const films = new Map();
  /** 已经准备好的，要放的时候不用再等。 @type {Map<string, Film|null>} */
  const ready = new Map();
  /** 缺动作图的 → 缺哪几张。 @type {Map<string, string[]>} */
  const lacking = new Map();
  /** 缺过、后来补齐了的 → 补齐过几次。 @type {Map<string, number>} */
  const mended = new Map();
  let files = createFiles(motions.names);
  let counted = motions.names.size;

  const filmKey = (name, weapon = '') => `${name} ${weapon}`;

  async function loadFilm(name, weapon) {
    const opened = await motions.open(name);
    if (!opened) return null;
    const sheets = new Map();
    await Promise.all(
      opened.pictures.map(async (sheet) => {
        const key = keyOfSheet(sheet, weapon);
        sheets.set(sheet, key && (await pictures.load(key)));
      }),
    );
    // 武器、盾牌这些没有也能放，只是手上空着；自己的动作图少一张就会缺胳膊少腿。
    const missing = opened.pictures.filter((sheet) => isMotionName(sheet) && !sheets.get(sheet));
    if (missing.length > 0) {
      lacking.set(name, missing);
      return null;
    }
    lacking.delete(name);
    const make = (tell) => Object.assign(opened.create(tell), { sheets });
    return { name, make };
  }

  /** @param {string} name @param {string} [weapon] */
  function filmOf(name, weapon) {
    const key = filmKey(name, weapon);
    if (!films.has(key)) films.set(key, loadFilm(name, weapon).then((film) => (ready.set(key, film), film)));
    return films.get(key);
  }

  /** 几个文件里第一个能用的。 @param {string[]} names @param {string} [weapon] */
  async function firstOf(names, weapon) {
    for (const name of names) {
      const film = await filmOf(name, weapon);
      if (film) return film;
    }
    return null;
  }

  return {
    get files() {
      return files;
    },
    lacking,
    /** 图片多了、少了，以前缺的可能齐了。 */
    refresh() {
      if (motions.names.size !== counted) {
        counted = motions.names.size;
        files = createFiles(motions.names);
      }
      for (const [name, sheets] of lacking) {
        if (!sheets.every((sheet) => pictures.index.has(keyOfSheet(sheet)))) continue;
        lacking.delete(name);
        mended.set(name, (mended.get(name) ?? 0) + 1);
      }
      for (const [key, film] of ready) {
        if (film) continue;
        ready.delete(key);
        films.delete(key);
      }
    },
    /**
     * 会用到哪些东西。和上次一样的话，样子就不用换。
     * @param {Person} person
     */
    planOf({ side, id, weapon }) {
      const faces = app.faces();
      const kind = side === 'ally' ? 'characters' : 'bosses';
      const clues = faces.clues(kind, id, weapon);
      const motions = side === 'ally' ? files.character(clues) : files.boss(clues);
      return {
        motions,
        // 动作图常常比脚本晚到，补齐了要再试一次。
        mended: motions.map((name) => mended.get(name) ?? 0),
        standing: side === 'ally' ? faces.standing(id) : [],
        portrait: faces.of(kind, id),
        weapon,
      };
    },
    /** @param {Person} person @param {ReturnType<ReturnType<typeof openLooks>['planOf']>} plan @param {Parameters<Film['make']>[0]} tell @returns {Promise<import('../../core/motion/actor.js').Look>} */
    async lookOf({ side, letter, color }, plan, tell) {
      const film = await firstOf(plan.motions, plan.weapon);
      if (film) return film.make(tell);
      for (const key of plan.standing) {
        const image = await pictures.load(key);
        const area = image && figureIn(image);
        if (area) return standingOf(side, image, area);
      }
      const image = plan.portrait ? await pictures.load(plan.portrait) : null;
      return cardOf(side, { image, letter, color });
    },
    firstOf,
    /** 准备好了的里面第一个能用的。 @param {string[]} names @param {string} [weapon] */
    readyOf: (names, weapon) => names.map((name) => ready.get(filmKey(name, weapon))).find(Boolean) ?? null,
    /** 放到一半出错了。 @param {string} name @param {Error} error */
    giveUp(name, error) {
      motions.giveUp(name, error);
      for (const key of films.keys()) if (key.startsWith(`${name} `)) (films.set(key, Promise.resolve(null)), ready.set(key, null));
    },
  };
}
