/**
 * 自己的资料页：名字、编号和放出去的友招。
 */
import { summonPicture } from '../pictures.js';
import { find, parseHtml, textOf } from './html.js';
import { pageOf } from './read.js';

/** 友招的每一排，第一排是自由的。 */
export const SUPPORT_ROWS = ['自由', '火', '水', '土', '风', '光', '暗'];
const PER_ROW = 4;
/** 突破的阶段，写在边框的类名里。 */
const RANK = /bless-(\w+?)-style/;
/** 游戏用来列友招的模板。 */
const TEMPLATE = '#tpl-summon';

/**
 * @typedef {object} SupportSummon
 * @property {number} row   见 SUPPORT_ROWS
 * @property {number} column
 * @property {string} name  带着等级，例如 `Lv250 カグヤ`
 * @property {string} image
 * @property {string} rank
 */

function readSupport(page, row, column) {
  const id = `#js-fix-summon${row}${column}`;
  const element = find(page, id);
  const name = textOf(find(page, `${id}-name`));
  if (!element || !name) return [];
  const rank = RANK.exec(find(page, `${id}-info`)?.attributes.class ?? '')?.[1] ?? '';
  return [{ row, column, name, image: element.attributes['data-image-id'] ?? '', rank }];
}

const readSupports = (page) => SUPPORT_ROWS.flatMap((_, row) => Array.from({ length: PER_ROW }, (_item, column) => readSupport(page, row, column)).flat());

export const profile = {
  /** @type {{at: number|null, id: string, name: string, image: string, supports: SupportSummon[]}} */
  initial: { at: null, id: '', name: '', image: '', supports: [] },
  on: {
    profile(state, { path, response }, { now, miss }) {
      const page = pageOf(response);
      if (!page) return state;
      const supports = readSupports(page);
      if (supports.length === 0) miss('友招', TEMPLATE);
      return { at: now, id: /\/index\/(\d+)/.exec(path)?.[1] ?? '', name: textOf(find(page, '.txt-user-name')), image: find(page, '.img-pc')?.attributes['data-image-name'] ?? '', supports };
    },
    /** 友招不在资料页里、打开之后另外加载的。别人的资料页也会有，只看自己的。 */
    supportSummons(state, { path, response }, { now, miss }) {
      const owner = /\/(\d{5,})(?:\/|$)/.exec(path)?.[1] ?? state.id;
      if (owner !== state.id) return state;
      const supports = readSupports(pageOf(response) ?? parseHtml(''));
      if (supports.length > 0) return { ...state, at: now, supports };
      miss('友招');
      return state;
    },
  },
};

/** 按属性分排。 @param {typeof profile.initial} state */
export const viewSupports = ({ supports }) => SUPPORT_ROWS.map((label, row) => ({ label, items: supports.filter((summon) => summon.row === row).map((summon) => ({ ...summon, picture: summonPicture({ id: summon.image }) })) })).filter(({ items }) => items.length > 0);

export const supportsAsText = (state) =>
  viewSupports(state)
    .map(({ label, items }) => `${label}：${items.map(({ name }) => name).join('、')}`)
    .join('\n');
