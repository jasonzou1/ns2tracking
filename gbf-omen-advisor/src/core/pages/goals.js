/**
 * 素材目标：在游戏里登记过的道具，现在有多少、想要多少。
 * 首页、结算页和进副本时，游戏都会一起发来最新的数量。
 */
import { itemPicture } from '../pictures.js';
import { nameOf, toNumber } from './read.js';

/** @returns {{key: string, name: string, count: number, goal: number, image: string}[]|null} 这一页没带时是 null */
export function readGoals(response, known = []) {
  const list = response?.display_list;
  if (list === null || typeof list !== 'object') return null;
  return Object.entries(list).map(([key, { name, number, registration_number: goal, image }]) => ({
    key,
    image: String(image ?? known.find((item) => item.key === key)?.image ?? ''),
    name: nameOf(name) || known.find((item) => item.key === key)?.name || `道具 ${key}`,
    count: toNumber(number) ?? 0,
    goal: toNumber(goal) ?? 0,
  }));
}

function update(state, { response }, { now }) {
  const items = readGoals(response, state.items);
  return items ? { at: now, items } : state;
}

export const isReached = ({ count, goal }) => goal > 0 && count >= goal;

export const goals = {
  initial: { at: null, items: [] },
  on: { mypage: update, displayItems: update, questStart: update, result: update },
};

export function viewGoals({ at, items }) {
  if (at === null) return null;
  return { at, items: items.map((item) => ({ ...item, picture: itemPicture(item.image && `item/article/${item.image}`), isReached: isReached(item) })) };
}
