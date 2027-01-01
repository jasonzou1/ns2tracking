/**
 * 结算页和历史记录里的掉落。
 */
import { find, findAll, hasClass, textOf } from './html.js';
import { dig, listOf, nameOf, pageOf, toNumber } from './read.js';

/**
 * @typedef {object} Reward
 * @property {string} box   从几号箱子里开出来的；神器写 `artifact`
 * @property {string} key   同一种道具都一样
 * @property {string} name
 * @property {number} count
 * @property {string} [image] 是哪张图，例如 `item/article/215`，见 core/pictures.js 的 itemPicture
 */

export const ARTIFACT = 'artifact';

const imageIn = ({ type, thumbnail_img: thumbnail, id }) => (type && (thumbnail || id) ? { image: `${type}/${thumbnail || id}` } : {});

/** 刚打完时的结算页。 @returns {Reward[]|null} 没有掉落这一项时是 null */
export function rewardsIn(response, miss = () => {}) {
  const rewards = dig(response, 'option', 'result_data', 'rewards');
  if (!rewards) return null;
  const items = Object.entries(rewards.reward_list ?? {}).flatMap(([box, list]) =>
    Object.entries(list ?? {}).map(([key, item]) => ({ box, key, name: nameOf(item.name), count: toNumber(item.count) ?? 1, ...imageIn(item) })),
  );
  if (items.some(({ name }) => !name)) miss('掉落道具的名字');
  const artifacts = listOf(rewards.artifact_list).map((item) => ({ box: ARTIFACT, key: ARTIFACT, name: nameOf(item?.name) || '神器', count: 1 }));
  return [...items.map((item) => ({ ...item, name: item.name || `道具 ${item.key}` })), ...artifacts];
}

/** 历史记录的详细页，掉落写在 HTML 里。 @returns {{name: string, finished: string, rewards: Reward[]}|null} */
export function historyIn(response) {
  const page = pageOf(response);
  const list = page && find(page, '.prt-item-list');
  if (!list) return null;
  const rewards = findAll(list, '.lis-treasure').map((element) => {
    if (hasClass(element, 'btn-artifact')) return { box: ARTIFACT, key: ARTIFACT, name: '神器', count: 1 };
    const image = find(element, '.img-treasure-item');
    const { 'data-key': key, 'data-item-id': id, 'data-box': box = '' } = element.attributes;
    return { box, key: key ?? id ?? '', name: nameOf(image?.attributes.alt) || `道具 ${key ?? id}`, count: toNumber(textOf(find(element, '.prt-article-count'))) ?? 1 };
  });
  return { name: textOf(find(page, '.txt-enemy-name')), finished: textOf(find(page, '.txt-defeat-value')), rewards: rewards.filter(({ key }) => key) };
}

/** 同一种道具合在一起。 @param {Record<string, {name: string, count: number, image?: string}>} totals @param {Reward[]} rewards */
export function addRewards(totals, rewards) {
  const next = { ...totals };
  for (const { key, name, count, image = next[key]?.image } of rewards) next[key] = { name, count: (next[key]?.count ?? 0) + count, ...(image && { image }) };
  return next;
}
