/**
 * 编队页上看过的队伍，最近看过的在前。
 */
import { lacksIn } from '../gear.js';
import { fingerprint, lineupOf, readParty, rememberParty } from '../party.js';
import { dig } from './read.js';

/** 记下这支队伍用哪个好友召唤石。 */
function setSupport(state, place, id, image) {
  const support = id && image ? { id: String(id), image: String(image) } : null;
  return state.some((party) => party.place === place) ? state.map((party) => (party.place === place ? { ...party, support } : party)) : state;
}

const isSame = (one, other) => fingerprint(one) === fingerprint(other) && lineupOf(one) === lineupOf({ ...other, support: one.support });

/** 改过的话，留着改之前的样子，方便比较。 */
function beforeOf({ before = null, ...known }, party) {
  return isSame(known, party) ? before : known;
}

export const parties = {
  /** @type {import('../party.js').Party[]} */
  initial: [],
  on: {
    deck(state, { response }, { now, miss }) {
      const party = readParty(response, now);
      if (!party) {
        miss('编队');
        return state;
      }
      for (const what of lacksIn(party.gear)) miss(what);
      const known = state.find(({ id }) => id === party.id);
      return rememberParty(state, { ...party, support: known?.support ?? null, before: known?.gear ? beforeOf(known, party) : null });
    },
    /** 伤害试算的设置。打开时在返回的数据里，保存时在请求里。 */
    deckSetting(state, { path, request, response }) {
      const [, group, order] = /\/calculate_setting\/(\d+)\/(\d+)/.exec(path) ?? [];
      if (group) return setSupport(state, group + order, response?.summon_id, response?.image_id);
      return request ? setSupport(state, `${request.group_priority}${request.priority}`, request.summon_id, request.image_id) : state;
    },
    /** 选召唤石的页面写着上次用的是哪支队伍、哪个好友召唤石。 */
    supporter(state, { response }) {
      const used = dig(response, 'option', 'auto_select', 'decks_info');
      return used ? setSupport(state, `${used.last_used_group_priority}${used.last_used_deck_priority}`, used.supporter?.summon_id, used.supporter?.summon_image_id) : state;
    },
  },
  actions: {
    remove: (state, id) => state.filter((party) => party.id !== id),
  },
};
