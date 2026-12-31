/**
 * 武器、召唤石、角色叫什么名字。
 * 有些页面只给编号（例如武器列表），靠在别的页面上见过的名字认出来；都没见过的，玩家可以自己写。
 */
import { listOf, nameOf } from './read.js';

/** 掉落和抽卡结果里写的种类。 */
const KINDS = { weapon: 'weapon', summon: 'summon', npc: 'npc', character: 'npc' };
/** 抽卡概率里的种类：0、1 是武器，2 是召唤石。 */
const SUMMON_CATEGORY = 2;

function remember(state, items) {
  const found = items.filter(({ kind, id, name }) => kind && id && name && state[kind][id] !== name);
  if (found.length === 0) return state;
  const next = Object.fromEntries(Object.entries(state).map(([kind, book]) => [kind, { ...book }]));
  for (const { kind, id, name } of found) next[kind][id] = name;
  return next;
}

const masters = (kind, list) => listOf(list).map((item) => ({ kind, id: String(item?.master?.id ?? ''), name: nameOf(item?.master?.name) }));

export const names = {
  /** 编号 → 名字。 @type {Record<'weapon'|'summon'|'npc', Record<string, string>>} */
  initial: { weapon: {}, summon: {}, npc: {} },
  on: {
    deck(state, { response }) {
      const { pc, npc } = response?.deck ?? {};
      return remember(state, [...masters('weapon', pc?.weapons), ...masters('summon', pc?.summons), ...masters('summon', pc?.sub_summons), ...masters('npc', npc)]);
    },
    character: (state, { response }) => remember(state, masters('npc', [response])),
    gachaRates: (state, { response }) =>
      remember(
        state,
        listOf(response?.appear).flatMap(({ category, item }) => listOf(item).map((entry) => ({ kind: Number(category) === SUMMON_CATEGORY ? 'summon' : 'weapon', id: String(entry.reward_id ?? ''), name: nameOf(entry.name) }))),
      ),
    result: (state, { response }) =>
      remember(
        state,
        listOf(response?.option?.result_data?.rewards?.reward_list)
          .flatMap(listOf)
          .map(({ type, id, name }) => ({ kind: KINDS[String(type).split('/')[0]], id: String(id ?? ''), name: nameOf(name) })),
      ),
  },
  actions: {
    /** 空的名字表示删掉。 */
    set(state, { kind, id, name }) {
      const { [id]: _, ...rest } = state[kind];
      return { ...state, [kind]: name ? { ...rest, [id]: name } : rest };
    },
  },
};

/** 编号后面可能带着立绘，例如 `2040003000_04`。没见过名字的，写编号。 */
export const lookupName = (state, kind, id) => state[kind][id] ?? state[kind][String(id).split('_')[0]] ?? '';
