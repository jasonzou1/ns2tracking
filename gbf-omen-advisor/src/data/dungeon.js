/**
 * 沙盒肉鸽里的格子和导本（一局里拿到的强化）。编号是游戏里的。
 */

/** 格子的种类：`mark` 写在地图上。0 是已经走完的。 */
export const NODE_KINDS = {
  1: { label: 'Boss', mark: '王' },
  4: { label: '君临者', mark: '君' },
  11: { label: '超强敌', mark: '超' },
  3: { label: '强敌', mark: '强' },
  2: { label: '战斗', mark: '战' },
  5: { label: '事件', mark: '事' },
  6: { label: '宝箱', mark: '宝' },
  7: { label: '恢复', mark: '复' },
  8: { label: '商店', mark: '店' },
  9: { label: '传送', mark: '传' },
  10: { label: '特殊事件', mark: '特' },
};
export const CLEARED = 0;
export const SPECIAL = 10;

/** 特殊事件的种类。 */
export const INCIDENTS = {
  1: '邪教主',
  2: '狂信者',
  3: '狂信者',
  4: '浮游城',
  5: '浮游城的传送点',
  6: '浮游城的传送点',
  7: '浮游城的传送点',
  8: '浮游城的研究者',
  9: '时间停止的塔',
  10: '花园',
  11: '监狱',
  12: '温泉',
  13: '铁匠铺',
  14: '堡垒',
  15: '教堂',
  16: '洞穴',
  17: '石像',
  18: '村落',
};

/** 地图的大小，格子的坐标按这个算。 */
export const MAP_SIZE = { width: 2680, height: 1830 };

/** 导本的稀有度。诅咒是负面的。 */
export const BOOK_RARITIES = { 3: '独特', 2: '稀有', 1: '普通', 99: '诅咒' };
export const CURSED = 99;

/** 特别关键的导本：哪些编号、每本加多少。`unit` 有的话写出总数。 */
export const KEY_BOOKS = [
  { label: '对全种族有效', books: { 60: 1 } },
  { label: '全部得意武器', books: { 59: 1 } },
  { label: '攻击算有利属性', books: { 31: 1 } },
  { label: '必定命中', books: { 32: 1 } },
  { label: '不死身', books: { 42: 1 } },
  { label: '技能再用一次', books: { 81: 1 } },
  { label: '召唤 CD 变 1', books: { 83: 1 } },
  { label: '命中减技能 CD', books: { 92: 1 } },
  { label: '奥义减技能 CD', books: { 75: 1 } },
  { label: '加护', books: { 24: 60, 79: 180 }, unit: '%' },
];
