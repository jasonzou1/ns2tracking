/** 主页的排列、备份、时间写法这些面板自己的东西。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BACKUP_FORMAT, readBackup, restorable } from '../src/core/backup.js';
import { formatAgo, formatDuration, formatLeft, formatMoment, formatSince } from '../src/core/clock.js';
import { formatLarge } from '../src/core/labels.js';
import { display, firstBounds, SIZES, textSizeOf } from '../src/core/pages/display.js';
import { describeReports, emptyPages, STORES } from '../src/core/pages/index.js';
import { HOME_CARDS, layout, orderCards } from '../src/core/pages/layout.js';
import { PAGE_NAMES } from '../src/core/pages/page-names.js';
import { NOON } from './page-fixtures.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

test('时间的写法', () => {
  assert.deepEqual([30 * SECOND, 5 * MINUTE, 3 * HOUR, 50 * HOUR].map((passed) => formatAgo(NOON - passed, NOON)), ['刚刚', '5 分钟前', '3 小时前', '2 天前']);
  assert.deepEqual([4 * SECOND, 12 * SECOND, MINUTE, 2 * HOUR].map((passed) => formatSince(NOON - passed, NOON)), ['刚刚', '12 秒前', '1 分钟前', '2 小时前']);
  assert.deepEqual([10 * SECOND, 59 * MINUTE + 1, HOUR, 65 * MINUTE].map(formatLeft), ['1 分', '1 小时', '1 小时', '1 小时 5 分']);
  assert.deepEqual([0, 65 * SECOND, HOUR + 2 * MINUTE + 9 * SECOND].map(formatDuration), ['0:00', '1:05', '1:02:09']);
  assert.match(formatMoment(NOON, NOON), /^\d\d:\d\d$/);
  assert.match(formatMoment(NOON - 48 * HOUR, NOON), /^\d+ 月 \d+ 日 \d\d:\d\d$/);
});

test('数量大的改用万、亿', () => {
  assert.deepEqual([999_999, 1_234_567, 321_000_000].map(formatLarge), ['999,999', '123 万', '3.21 亿']);
});

test('主页的卡片：调整顺序、隐藏；新增加的排在最后', () => {
  const ids = (state) => orderCards(state).map(({ id }) => id);
  const { move, toggle } = layout.actions;
  const [first, second] = ids(layout.initial);
  assert.deepEqual(ids(move(layout.initial, { id: second, by: -1 })).slice(0, 2), [second, first]);
  assert.equal(move(layout.initial, { id: first, by: -1 }), layout.initial);
  assert.equal(orderCards(toggle(layout.initial, first))[0].isHidden, true);
  assert.equal(orderCards(toggle(toggle(layout.initial, first), first))[0].isHidden, false);
  // 以前存的顺序里没有的卡片。
  const old = { order: ['wallet', '不存在的'], hidden: [] };
  assert.equal(ids(old)[0], 'wallet');
  assert.deepEqual(new Set(ids(old)), new Set(Object.keys(HOME_CARDS)));
});

test('字的大小：只能选列出来的，存的值不认得时用标准的', () => {
  const { setSize } = display.actions;
  assert.deepEqual(Object.keys(SIZES).map((size) => textSizeOf(setSize(display.initial, size))), [13, 14, 16, 18]);
  assert.equal(setSize(display.initial, 'toString'), display.initial);
  assert.equal(textSizeOf({ size: '以后才有的' }), SIZES.standard.px);
});

test('单独的窗口：第一次贴着屏幕右边，之后照玩家摆的位置', () => {
  assert.deepEqual(firstBounds({ availWidth: 1920, availHeight: 1040 }), { left: 800, top: 0, width: 1120, height: 1040 });
  assert.deepEqual(firstBounds({ availLeft: 1920, availTop: 25, availWidth: 1000, availHeight: 700 }), { left: 2320, top: 25, width: 600, height: 700 }, '屏幕小时给游戏留出地方');
  const { setBounds, hideHint } = display.actions;
  const bounds = { left: -5, top: 0, width: 900, height: 620 };
  assert.deepEqual(setBounds(display.initial, { ...bounds, 别的: 1 }).bounds, bounds);
  for (const broken of [undefined, {}, { ...bounds, width: '900' }, { ...bounds, left: NaN }]) assert.equal(setBounds(display.initial, broken), display.initial);
  assert.equal(hideHint(setBounds(display.initial, bounds)).isHintHidden, true);
});

test('备份文件：格式不对的不认，种类对不上的项目不恢复', () => {
  const data = { wallet: { at: 1 }, battles: [], 不认识: 1, notices: '坏的' };
  assert.deepEqual(readBackup(JSON.stringify({ format: BACKUP_FORMAT, data })), data);
  for (const text of ['', '[]', '{"format":"别的"}', JSON.stringify({ format: BACKUP_FORMAT, data: [] })]) assert.equal(readBackup(text), null);
  assert.deepEqual(restorable(data, emptyPages()), { wallet: { at: 1 }, battles: [] });
});

test('没读全的页面写成看得懂的名字，最近的在前', () => {
  const reports = { mypage: { at: 1, missing: ['点数'] }, gachaList: { at: 3, missing: ['宝晶石'] }, deck: { at: 2, missing: [] }, 新接口: { at: 0, missing: ['x'] } };
  assert.deepEqual(describeReports(reports).map(({ label }) => label), ['抽卡', '首页', '新接口']);
});

test('每一块资料都能存进 storage：初始内容是纯 JSON', () => {
  const initial = Object.fromEntries(Object.entries(STORES).map(([key, store]) => [key, store.initial]));
  assert.deepEqual(JSON.parse(JSON.stringify(initial)), initial);
});

test('监听的每个页面都有看得懂的名字', () => {
  const source = readFileSync(new URL('../src/content/page-hook.js', import.meta.url), 'utf8');
  const pages = source.slice(source.indexOf('const PAGES'), source.indexOf('function nameOf'));
  const names = [...pages.matchAll(/^ {4}(\w+):/gm)].map(([, name]) => name);
  assert.ok(names.length > 30);
  assert.deepEqual(names.filter((name) => !PAGE_NAMES[name]), []);
});
