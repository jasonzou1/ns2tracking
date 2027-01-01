/**
 * 正在打的多人战，和扫荡还剩几次。
 */
import { questPicture, summonPicture } from '../pictures.js';
import { dig, durationIn, isOn, listOf, nameOf, toNumber } from './read.js';

const DAY = 86_400_000;

export const raids = {
  /** @type {{at: number|null, list: {id: string, name: string, image: string, hpPercent: number|null, members: number|null, limit: number|null, endsAt: number|null}[], unclaimed: number}} */
  initial: { at: null, list: [], unclaimed: 0 },
  on: {
    joinedRaids(state, { response }, { now, data, miss }) {
      const found = response?.assist_raids_data ?? dig(response, 'option', 'quest', 'assist_list', 'assist_raids_data');
      if (!found) {
        miss('参加中的副本');
        return state;
      }
      const list = listOf(found)
        .filter((raid) => Number(raid['data-raid-type']) === 0)
        .map((raid) => {
          const id = String(dig(raid, 'raid', 'multi_raid_id') ?? '');
          const left = durationIn(raid.remaining_time);
          return {
            id,
            name: nameOf(raid.chapter_name) || data.quests.raids.find((known) => known.id === id)?.name || '多人战',
            // 多人战列表里的敌人用的是召唤石那样的图。
            image: String(raid.boss_image ?? ''),
            hpPercent: toNumber(raid.boss_hp_width),
            members: toNumber(raid.member_count),
            limit: toNumber(raid.assist_user_limit),
            endsAt: left === null ? null : now + left,
          };
        });
      return { ...state, at: now, list };
    },
    unclaimedRaids(state, { response }) {
      const finished = listOf(response?.list).map(({ raid_id: id }) => String(id));
      return { ...state, list: state.list.filter(({ id }) => !finished.includes(id)), unclaimed: finished.length };
    },
    /** 自己打完的就不用再列了。 */
    result(state, { path }) {
      const list = state.list.filter(({ id }) => !path.includes(id));
      return list.length === state.list.length ? state : { ...state, list };
    },
  },
};

export function viewRaids({ at, list, unclaimed }, now) {
  if (at === null || now - at > DAY) return null;
  const open = list.filter(({ endsAt }) => endsAt === null || endsAt > now).sort((a, b) => (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity));
  return { at, unclaimed, raids: open.map((raid) => ({ ...raid, picture: summonPicture({ id: raid.image }) })) };
}

export const skips = {
  initial: { at: null, list: [] },
  on: {
    skipList(state, { response }, { now, data, miss }) {
      const found = listOf(response?.list).flatMap((group) => (Array.isArray(group) ? group : [group]));
      if (found.length === 0) miss('可以扫荡的副本');
      const list = found.map((quest) => {
        const id = String(quest.quest_id);
        return {
          id,
          name: nameOf(quest.quest_name ?? quest.chapter_name ?? quest.name) || data.quests.names[id]?.name || `副本 ${id}`,
          image: String(quest.thumbnail_image ?? '').split('/').at(-1),
          left: toNumber(quest.limited_count) ?? 0,
        };
      });
      return { at: now, list };
    },
    questSkip(state, { request }) {
      const id = String(request?.quest_id ?? '');
      return { ...state, list: state.list.map((quest) => (quest.id === id ? { ...quest, left: Math.max(0, quest.left - 1) } : quest)) };
    },
  },
};

export function viewSkips({ at, list }) {
  if (at === null) return null;
  const left = list.filter((quest) => isOn(quest.left));
  return { at, total: list.length, left: left.sort((a, b) => b.left - a.left).map((quest) => ({ ...quest, picture: questPicture(quest.image) ?? questPicture(quest.id) })) };
}
