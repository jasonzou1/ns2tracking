/**
 * 模拟游戏各个页面返回的数据，只写会用到的字段。
 */
import { emptyPages, readPage } from '../src/core/pages/index.js';

/** 2026-01-02 12:00（日本时间）。 */
export const NOON = Date.parse('2026-01-02T03:00:00Z');
export const DAY = 86_400_000;

/** 内容页：HTML 加一份数据。 */
export const contentPage = (html, option = {}) => ({ data: encodeURIComponent(html), option });

/** 从头读一串页面，返回最后的资料；时间每次往后 1 秒。 */
export function browse(events, { from = {}, at = NOON } = {}) {
  let data = { ...emptyPages(), ...from };
  events.forEach(({ endpoint, path = '', request = null, response = null, now }, i) => {
    data = { ...data, ...readPage(data, { endpoint, path, request, response }, now ?? at + i * 1000) };
  });
  return data;
}

/** 每个页面缺了什么。 */
export const missingIn = ({ pageReports }) => Object.fromEntries(Object.entries(pageReports).filter(([, { missing }]) => missing.length > 0).map(([endpoint, { missing }]) => [endpoint, missing]));

/* ---------- 首页、抽卡 ---------- */

const pendant = (daily, weekly, extra, total) => ({ article: { number: String(total), limit: '10000' }, limit_info: { 10100: { data: { daily: { get_number: daily, get_limit: 800 }, weekly: { get_number: weekly, get_limit: 3200 } } }, ...extra } });
const weekly = (count, limit) => ({ data: { weekly: { get_number: String(count), get_limit: String(limit) } } });

/** 转世、FP、神器掉落的那几格。 */
export const POINT_BOXES = `<div class="prt-arcarum-passport-box">12/12</div><div class="prt-arcarum-point-box">3,400/10,000</div>
  <div class="prt-artifact-dropcount-info-box"><span>5</span>/<span>10</span></div><div class="prt-follow-point-box">150/999</div>`;

/** 首页和资料页都有的点数。 @param {string} boxes 每一格写在哪里 */
export const pointsPage = (boxes, html = '') =>
  contentPage(
    `${boxes}<script type="text/template" id="tpl-pop-arcarum-point-detail"><p class="txt-point-num">1,000/3,000</p></script>
     <script type="text/template" id="tpl-pop-follow-point-detail"><p class="txt-point-num">20/100</p></script>${html}`,
    { mbp_limit_info: { 92001: pendant('100', '1500', { 20100: weekly(30, 50), 20200: weekly(100, 100) }, 9000), 92002: pendant(0, '400', { 20300: weekly(0, 200) }, 2000) } },
  );

export const mypage = (html = '') => ({
  ...pointsPage(POINT_BOXES, html),
  display_list: { '10_1': { image: 'article/1', name: '青い水晶', number: '40', registration_number: '100' } },
});

export const gachaList = ({ stones = '61,200', single = 7, ten = '5' } = {}) => ({
  stone_num: stones,
  legend: {
    random_key: 'abc',
    lineup: [
      { id: 900001, class_name: 'prt-title-legend10', service_start: '12/31 19:00', service_end: '1/3 18:59', text_btn_image: 'text_legend10', legend_gacha_ticket_list: [{ ticket_id: '20010', ticket_num: ten }] },
      { id: 900002, class_name: 'prt-title-legend', text_btn_image: 'text_legend', legend_gacha_ticket_list: [{ ticket_id: 20011, ticket_num: single }] },
    ],
  },
});

/* ---------- 战斗前后 ---------- */

export const raidStart = ({ raidId = 90001, questId = '305191', monster = 'Lv200 試練の竜' } = {}) => ({
  endpoint: 'start',
  path: '/rest/multiraid/start.json',
  request: { raid_id: raidId },
  response: { raid_id: raidId, quest_id: questId, battle: { total: 1, count: 1 }, boss: { param: [{ name: { ja: '試練の竜', en: 'Trial Dragon' }, monster, cjs: 'enemy_7300553' }] } },
});

export const raidResult = ({ raidId = 90001, items = { 1: { '10_1': { name: '青い水晶', type: 'item/article', id: '1', count: '2' } } }, artifacts = [], ...more } = {}) => ({
  endpoint: 'result',
  path: `/resultmulti/content/index/${raidId}`,
  response: { option: { result_data: { rewards: { reward_list: items, artifact_list: artifacts }, ...more } }, display_list: { '10_1': { name: '青い水晶', number: '42', registration_number: '100' } } },
});
