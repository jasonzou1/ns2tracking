/**
 * 有上限的点数：武勋、荣誉、FP、转世、神器掉落。打开游戏首页时更新，战斗结算时顺便更新一部分。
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

function readPendants(info, miss) {
  const read = ([group, parts]) => {
    const quotas = parts.map(({ key, at }) => [key, quotaOf(dig(info, ...at))]);
    if (quotas.some(([, quota]) => !quota)) miss(`点数（${group}）`);
    return [group, Object.fromEntries(quotas.filter(([, quota]) => quota))];
  };
  return Object.fromEntries(Object.entries(PENDANTS).map(read));
}

/** 写在首页 HTML 里的几项；每周的数字在弹窗模板里。 */
function readBoxes(page, miss) {
  const quotaAt = (root, selector) => quotaIn(textOf(find(root, selector)));
  const inPopup = (template) => quotaAt(parseTemplate(find(page, template)), '.txt-point-num');
  const found = {
    arcarum: {
      passport: quotaAt(page, '.prt-arcarum-passport-box'),
      weekly: inPopup('#tpl-pop-arcarum-point-detail'),
      total: quotaAt(page, '.prt-arcarum-point-box'),
    },
    follow: { weekly: inPopup('#tpl-pop-follow-point-detail'), total: quotaAt(page, '.prt-follow-point-box') },
    artifact: { today: quotaAt(page, '.prt-artifact-dropcount-info-box') },
  };
  const groups = Object.entries(found).map(([group, parts]) => {
    const quotas = Object.entries(parts).filter(([, quota]) => quota);
    if (quotas.length < Object.keys(parts).length) miss(`点数（${group}）`);
    return [group, Object.fromEntries(quotas)];
  });
  return Object.fromEntries(groups.filter(([, parts]) => Object.keys(parts).length > 0));
}

export const points = {
  /** 组 → 项 → 现在和上限，见 ROWS。 */
  initial: { at: null, groups: {} },
  on: {
    mypage(state, { response }, { now, miss }) {
      const info = dig(response, 'option', 'mbp_limit_info');
      const page = pageOf(response);
      if (!info) miss('武勋和荣誉');
      if (!page) miss('首页的内容');
      const groups = { ...state.groups, ...(info && readPendants(info, miss)), ...(page && readBoxes(page, miss)) };
      return { at: now, groups };
    },
    /** 结算页写了打完这一场之后的 FP 和神器掉落次数。 */
    result(state, { response }) {
      const result = dig(response, 'option', 'result_data');
      const follow = result?.follow_point_info;
      const drops = dig(result, 'rewards', 'artifact_drop_count_info');
      const [weekly, total, today] = [
        toQuota(follow?.weekly_get_number, follow?.weekly_limit_number),
        toQuota(follow?.amount, follow?.limit_number),
        toQuota(drops?.current_count, drops?.max_count),
      ];
      if (!weekly && !total && !today) return state;
      const groups = { ...state.groups };
      if (weekly || total) groups.follow = { ...groups.follow, ...(weekly && { weekly }), ...(total && { total }) };
      if (today) groups.artifact = { today };
      return { ...state, groups };
    },
  },
};

/** 一行一组，读到的才列出来。 */
export function viewPoints({ at, groups }) {
  if (at === null) return null;
  const rows = ROWS.map(({ group, label, parts }) => ({
    label,
    parts: Object.entries(parts).flatMap(([key, name]) => {
      const quota = groups[group]?.[key];
      return quota ? [{ label: name, ...quota, isFull: quota.limit > 0 && quota.count >= quota.limit }] : [];
    }),
  }));
  return { at, rows: rows.filter(({ parts }) => parts.length > 0) };
}
