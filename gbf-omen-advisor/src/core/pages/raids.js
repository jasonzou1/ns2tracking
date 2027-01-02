/**
 * 参加中的多人战，和扫荡还剩几次。
 */
import { totalHp } from '../live/live.js';
import { questPicture, summonPicture } from '../pictures.js';
import { dig, durationIn, isOn, listOf, nameOf, toNumber } from './read.js';

const DAY = 86_400_000;
/** 队友一直在打。HP 没少一格、人数也没变时，隔这么久才记一次。 */
const SEEN_EVERY = 60_000;

/**
 * @typedef {object} Raid
 * @property {string} id
 * @property {string} name
 * @property {string} image 游戏的列表里用的图，没看过列表的是空的
 * @property {string|null} questId
 * @property {number|null} hpPercent
 * @property {number|null} members
 * @property {number|null} limit
 * @property {number|null} endsAt
 * @property {number} seenAt 什么时候看到的
 */

export const raids = {
  /** at 是上次打开游戏里的列表的时间。 @type {{at: number|null, list: Raid[], unclaimed: number}} */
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
          const known = data.quests.raids.find((other) => other.id === id);
          return {
            id,
            name: nameOf(raid.chapter_name) || known?.name || '多人战',
            questId: known?.questId ?? null,
            // 多人战列表里的敌人用的是召唤石那样的图。
            image: String(raid.boss_image ?? ''),
            hpPercent: toNumber(raid.boss_hp_width),
            members: toNumber(raid.member_count),
            limit: toNumber(raid.assist_user_limit),
            endsAt: left === null ? null : now + left,
            seenAt: now,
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

/**
 * 自己进去打过的也列进来，打完了的拿掉。页面还开着的听得到推送，HP 和人数一直是新的；别的停在最后看到的时候。
 * @param {typeof raids.initial} known
 * @param {import('../live/fights.js').Fight} fight
 */
export function followRaid(known, { state, room }, now) {
  const before = known.list.find(({ id }) => id === state.raidId);
  if (state.ended) return before ? { ...known, list: known.list.filter((raid) => raid !== before) } : known;
  if (!state.raidId || !room || room.limit <= 1) return known;
  const hpPercent = Math.ceil(totalHp(state));
  if (before?.hpPercent === hpPercent && before.members === room.count && now - before.seenAt < SEEN_EVERY) return known;
  const raid = {
    id: state.raidId,
    name: room.name || before?.name || '多人战',
    image: before?.image ?? '',
    questId: state.questId ?? before?.questId ?? null,
    hpPercent,
    members: room.count,
    limit: room.limit,
    endsAt: room.endsAt ?? before?.endsAt ?? null,
    seenAt: now,
  };
  return { ...known, list: before ? known.list.map((other) => (other === before ? raid : other)) : [...known.list, raid] };
}

/** 还没打完的。没看过列表、也没进过副本时是 null。 */
export function viewRaids({ at, list, unclaimed }, now) {
  const isRead = at !== null && now - at <= DAY;
  const open = list.filter(({ endsAt, seenAt }) => (endsAt === null ? now - seenAt <= DAY : endsAt > now)).sort((a, b) => (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity));
  if (!isRead && open.length === 0) return null;
  return { unclaimed: isRead ? unclaimed : 0, raids: open.map((raid) => ({ ...raid, picture: summonPicture({ id: raid.image }) ?? questPicture(raid.questId) })) };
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
