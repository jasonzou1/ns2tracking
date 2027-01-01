/**
 * 有上限的点数：武勋、荣誉、FP、转世、神器掉落。打开游戏首页或自己的资料页时更新，战斗结算时顺便更新一部分。
 */
import { find, parseTemplate, textOf } from './html.js';
import { dig, pageOf, quotaIn, toQuota } from './read.js';

/** 武勋（92001）和荣誉（92002）各项的编号。 @type {Record<string, {label: string, path: (string|number)[]|null}[]>} */
const PENDANTS = {
  renown: [
    { key: 'daily', at: [92001, 'limit_info', 10100, 'data', 'daily'] },
    { key: 'weekly', at: [92001, 'limit_info', 10100, 'data', 'weekly'] },
    { key: 'rare', at: [92001, 'limit_info', 20100, 'data', 'weekly'] },
    { key: 'superRare', at: [92001, 'limit_info', 20200, 'data', 'weekly'] },
    { key: 'total', at: [92001, 'article'] },
  ],
  prestige: [
    { key: 'weekly', at: [92002, 'limit_info', 10100, 'data', 'weekly'] },
    { key: 'crew', at: [92002, 'limit_info', 20300, 'data', 'weekly'] },
    { key: 'total', at: [92002, 'article'] },
  ],
};

/** 怎么显示。 */
const ROWS = [
  { group: 'renown', label: '武勋', parts: { daily: '今天', weekly: '本周', rare: 'R 奖励', superRare: 'SR 奖励', total: '持有' } },
  { group: 'prestige', label: '荣誉', parts: { weekly: '本周', crew: '骑空团奖励', total: '持有' } },
  { group: 'follow', label: 'FP', parts: { weekly: '本周', total: '持有' } },
  { group: 'arcarum', label: '转世', parts: { passport: '门票', weekly: '本周点数', total: '点数' } },
  { group: 'artifact', label: '神器掉落 UP', parts: { today: '今天' } },
];

/** 数量写成 `get_number`、`get_limit` 或者 `number`、`limit`。 */
const quotaOf = (part) => part && toQuota(part.get_number ?? part.number, part.get_limit ?? part.limit);

/** 首页把这几项放在展开「状态」时才用的模板里。 */
const BOARD = '#tpl-status-board-accordion';
/** 每周的数字在弹窗里。 */
const POPUPS = { arcarum: '#tpl-pop-arcarum-point-detail', follow: '#tpl-pop-follow-point-detail' };
/** 写在 HTML 里的几项：哪一组的哪一项在哪个元素里。 */
const BOXES = [
  { group: 'arcarum', part: 'passport', selector: '.prt-arcarum-passport-box' },
  { group: 'arcarum', part: 'weekly', selector: '.txt-point-num', template: POPUPS.arcarum },
  { group: 'arcarum', part: 'total', selector: '.prt-arcarum-point-box' },
  { group: 'follow', part: 'weekly', selector: '.txt-point-num', template: POPUPS.follow },
  { group: 'follow', part: 'total', selector: '.prt-follow-point-box' },
  { group: 'artifact', part: 'today', selector: '.prt-artifact-dropcount-info-box' },
];

/** 读到的每一项，没读到的是 null。 @typedef {{group: string, part: string, quota: import('./read.js').Quota|null, template?: string}} Reading */

/** @returns {Reading[]} */
const readPendants = (info) => Object.entries(PENDANTS).flatMap(([group, parts]) => parts.map(({ key, at }) => ({ group, part: key, quota: quotaOf(dig(info, ...at)) ?? null })));

/** @returns {Reading[]} */
function readBoxes(page) {
  const templates = Object.fromEntries([BOARD, ...Object.values(POPUPS)].map((id) => [id, parseTemplate(find(page, id))]));
  const quotaAt = (root, selector) => {
    const text = textOf(find(root, selector));
    // 模板里没填数字、只写着变量名的不算。
    return text.includes('<%') ? null : quotaIn(text);
  };
  return BOXES.map(({ group, part, selector, template }) => ({
    group,
    part,
    quota: template ? quotaAt(templates[template], selector) : (quotaAt(page, selector) ?? quotaAt(templates[BOARD], selector)),
    template: template ?? BOARD,
  }));
}

/** 把读到的几项并进去。 @param {Reading[]} readings */
function merge(groups, readings, now) {
  const next = { ...groups };
  for (const { group, part, quota } of readings) if (quota) next[group] = { ...next[group], [part]: { ...quota, at: now } };
  return next;
}

const nameOf = ({ group, part }) => {
  const { label, parts } = ROWS.find((row) => row.group === group);
  return `${label} ${parts[part]}`;
};

/** 首页和资料页写着同样的几项。 @param {(reading: Reading) => boolean} [isExpected] 没读到时要不要说 */
function readPage(state, { response }, { now, miss }, isExpected = () => true) {
  const info = dig(response, 'option', 'mbp_limit_info');
  const page = pageOf(response);
  if (!info) miss('武勋和荣誉');
  if (!page) miss('页面的内容');
  const readings = [...(info ? readPendants(info) : []), ...(page ? readBoxes(page) : [])];
  for (const reading of readings) if (!reading.quota && isExpected(reading)) miss(nameOf(reading), reading.template);
  return { at: now, groups: merge(state.groups, readings, now) };
}

export const points = {
  /** 组 → 项 → 现在、上限和什么时候读到的，见 ROWS。 */
  initial: { at: null, groups: {} },
  on: {
    /** 在资料页读到过的，首页没写也不要紧。 */
    mypage: (state, event, context) => readPage(state, event, context, ({ group, part }) => !state.groups[group]?.[part]),
    profile: (state, event, context) => readPage(state, event, context),
    /** 结算页写了打完这一场之后的 FP 和神器掉落次数。 */
    result(state, { response }, { now }) {
      const result = dig(response, 'option', 'result_data');
      const follow = result?.follow_point_info;
      const drops = dig(result, 'rewards', 'artifact_drop_count_info');
      const readings = [
        { group: 'follow', part: 'weekly', quota: toQuota(follow?.weekly_get_number, follow?.weekly_limit_number) },
        { group: 'follow', part: 'total', quota: toQuota(follow?.amount, follow?.limit_number) },
        { group: 'artifact', part: 'today', quota: toQuota(drops?.current_count, drops?.max_count) },
      ];
      return readings.some(({ quota }) => quota) ? { ...state, groups: merge(state.groups, readings, now) } : state;
    },
  },
};

/**
 * 一行一组，读到的才列出来。
 * @returns {{at: number, rows: {label: string, at: number, parts: object[]}[], unread: string[], older: string[]}|null}
 *   at 是这一行里最早的；unread 是还没读到过的；older 是上次打开首页、资料页时没有全部更新到的
 */
export function viewPoints({ at, groups }) {
  if (at === null) return null;
  const rows = ROWS.map(({ group, label, parts }) => {
    const known = Object.entries(parts).flatMap(([key, name]) => {
      const quota = groups[group]?.[key];
      return quota ? [{ label: name, ...quota, isFull: quota.limit > 0 && quota.count >= quota.limit }] : [];
    });
    return { label, at: Math.min(at, ...known.map((part) => part.at ?? at)), parts: known };
  });
  const labelsOf = (test) => rows.filter(test).map(({ label }) => label);
  return { at, rows: rows.filter(({ parts }) => parts.length > 0), unread: labelsOf(({ parts }) => parts.length === 0), older: labelsOf((row) => row.at < at) };
}
