/**
 * 面板本身怎么显示：字有多大，单独的窗口放在哪、多大，要不要提醒导入图片。
 * 侧边栏的宽度由浏览器管，插件改不了。
 */

/** 字的大小，以像素计。 */
export const SIZES = {
  small: { label: '小', px: 13 },
  standard: { label: '标准', px: 14 },
  large: { label: '大', px: 16 },
  huge: { label: '特大', px: 18 },
};

/** @param {{size: string}} display */
export const textSizeOf = ({ size }) => (SIZES[size] ?? SIZES.standard).px;

/** 窗口再宽就没有更多东西可以并排了。 */
const WIDEST = 1120;
/** 给左边的游戏留出这么多。 */
const GAME_SHARE = 0.4;

/**
 * 第一次打开窗口时放在哪：贴着屏幕右边，和屏幕一样高。
 * @param {{availLeft?: number, availTop?: number, availWidth: number, availHeight: number}} screen
 */
export function firstBounds({ availLeft = 0, availTop = 0, availWidth, availHeight }) {
  const width = Math.min(WIDEST, Math.round(availWidth * (1 - GAME_SHARE)));
  return { left: availLeft + availWidth - width, top: availTop, width, height: availHeight };
}

const SIDES = ['left', 'top', 'width', 'height'];

export const display = {
  /** @type {{size: keyof typeof SIZES, bounds: {left: number, top: number, width: number, height: number}|null, isHintHidden: boolean}} */
  initial: { size: 'standard', bounds: null, isHintHidden: false },
  on: {},
  actions: {
    setSize: (state, size) => (Object.hasOwn(SIZES, size) ? { ...state, size } : state),
    /** 不想要图片的人，提醒一次就够了。 */
    hideHint: (state) => ({ ...state, isHintHidden: true }),
    /** 玩家挪过、拉过窗口，下次照样打开。 */
    setBounds: (state, bounds) => (SIDES.every((side) => Number.isFinite(bounds?.[side])) ? { ...state, bounds: Object.fromEntries(SIDES.map((side) => [side, bounds[side]])) } : state),
  },
};
