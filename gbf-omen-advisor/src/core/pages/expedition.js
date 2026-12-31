/**
 * 探险队：什么时候回来、体力还有多少、这张地图带谁和带什么装备最合适。
 */
import { dig, isOn, listOf, nameOf, toNumber } from './read.js';

const MINUTE = 60_000;
/** 体力每 10 分钟回 1 点。 */
const STAMINA_EVERY = 10 * MINUTE;
/** 每打完一场副本，探险就快 1 分钟。 */
const HASTE_PER_BATTLE = MINUTE;

export const ABILITIES = { power: '战斗', endurance: '忍耐', observation: '观察', charm: '魅力', luck: '幸运' };
const KEYS = Object.keys(ABILITIES);
const abilitiesOf = (read) => Object.fromEntries(KEYS.map((key) => [key, toNumber(read(key)) ?? 0]));
const sum = (parts) => abilitiesOf((key) => parts.reduce((total, part) => total + part[key], 0));

/**
 * @typedef {Record<keyof ABILITIES, number>} Abilities
 * @typedef {{id: string, name: string, abilities: Abilities}} Pick
 */

const staminaOf = (captain, now) => {
  const [count, limit] = [toNumber(captain?.current_stamina), toNumber(captain?.max_stamina)];
  return count === null || limit === null ? null : { count, limit, at: now };
};

/** 没带人、没带装备时，装备前后的差别才等于装备本身的数值。 */
const isEmptyTeam = ({ crew_info_list: crew, cosmetic_info_list: gear }) => [...listOf(crew), ...listOf(gear)].every((slot) => listOf(slot).length === 0);

export const expedition = {
  initial: {
    /** 正在进行的探险。 @type {{at: number, name: string, endsAt: number}|null} */
    run: null,
    /** @type {{count: number, limit: number, at: number}|null} */
    stamina: null,
    level: null,
    /** @type {Abilities|null} */
    captain: null,
    /** @type {(Pick & {level: number})[]} */
    crew: [],
    /** 最近打开的地图。 */
    areaId: null,
    /** @type {Record<string, {name: string, isEmpty: boolean, needs: Abilities, gear: (Pick & {slot: number})[]}>} */
    areas: {},
  },
  on: {
    expedition(state, { response }, { now, miss }) {
      const progress = dig(response, 'option', 'progress_sampo_info');
      if (!progress) {
        miss('探险队的进度');
        return state;
      }
      // 没有在探险时是空的。
      if (listOf(progress).length === 0) return { ...state, run: null };
      const { captain_info: captain, area_name: area, route_id: route, remain_time: left } = progress;
      const endsAt = isOn(progress.is_finished) ? now : now + (toNumber(left) ?? 0) * 1000;
      const name = [nameOf(area), route && `路线 ${route}`].filter(Boolean).join(' ');
      return { ...state, run: { at: now, name, endsAt }, stamina: staminaOf(captain, now) ?? state.stamina, level: toNumber(captain?.adventure_level) ?? state.level };
    },
    expeditionCrew(state, { response }, { miss }) {
      const members = listOf(response).filter((member) => isOn(member?.is_join));
      if (members.length === 0) {
        if (listOf(response).length === 0) miss('探险队的队员');
        return state;
      }
      const crew = members.map((member) => ({
        id: String(member.crew_id),
        name: nameOf(member.name ?? member.crew_name) || `队员 ${member.crew_id}`,
        level: toNumber(member.friendship_level) ?? 0,
        abilities: sum(listOf(member.skill).map((skill) => abilitiesOf((key) => skill[key]))),
      }));
      return { ...state, crew };
    },
    expeditionArea(state, { response }, { now, miss }) {
      const { team_info: team, area_info: area } = response?.option ?? {};
      if (listOf(team).length === 0 || listOf(area).length === 0) {
        miss('探险地图的要求');
        return state;
      }
      const captain = team.captain_info;
      const areaId = String(area.area_id);
      const known = state.areas[areaId];
      const entry = {
        name: nameOf(area.area_name ?? area.name) || known?.name || `地图 ${areaId}`,
        isEmpty: isEmptyTeam(team),
        needs: abilitiesOf((key) => area[`recommend_${key}`]),
        gear: known?.gear ?? [],
      };
      return {
        ...state,
        areaId,
        areas: { ...state.areas, [areaId]: entry },
        captain: abilitiesOf((key) => captain?.[key]),
        stamina: staminaOf(captain, now) ?? state.stamina,
        level: toNumber(captain?.adventure_level) ?? state.level,
      };
    },
    expeditionGear(state, { request, response }) {
      const areaId = String(request?.area_id ?? state.areaId);
      const area = state.areas[areaId];
      if (!area?.isEmpty || !state.captain) return state;
      const read = listOf(response?.list).map((item) => ({
        id: String(item.cosmetic_id),
        name: nameOf(item.name ?? item.cosmetic_name) || `装备 ${item.cosmetic_id}`,
        slot: toNumber(item.slot) ?? 0,
        abilities: abilitiesOf((key) => (toNumber(item.after_parameter?.[key]) ?? state.captain[key]) - state.captain[key]),
      }));
      const others = area.gear.filter(({ id }) => !read.some((item) => item.id === id));
      return { ...state, areas: { ...state.areas, [areaId]: { ...area, gear: [...others, ...read] } } };
    },
    result(state, { response }) {
      const result = dig(response, 'option', 'result_data');
      // 古战场和扫荡不加速。
      const isExcluded = Number(dig(result, 'event', 'event_type')) === 3 || Number(result?.quest_type) === 28;
      if (!state.run || !result || isExcluded) return state;
      return { ...state, run: { ...state.run, endsAt: state.run.endsAt - HASTE_PER_BATTLE } };
    },
  },
};

export function viewExpedition({ run, stamina, level }, now) {
  if (!run && !stamina) return null;
  const count = stamina && Math.min(stamina.limit, stamina.count + Math.floor((now - stamina.at) / STAMINA_EVERY));
  return {
    run: run && { ...run, isFinished: run.endsAt <= now },
    level,
    stamina: stamina && { count, limit: stamina.limit, isFull: count >= stamina.limit },
  };
}

/* ---------- 带谁、带什么 ---------- */

const MAX_TEAMS = 5;
const pairsOf = (list) => list.flatMap((first, i) => list.slice(i + 1).map((second) => [first, second]));
const orNone = (list) => (list.length > 0 ? list : [null]);

/**
 * 两个队员加两件装备，把每种搭配都算一遍：先看满足几项要求，再看一共还差多少，都满足的看多出多少。
 * @returns {{missing: string[], teams: {crew: string[], gear: string[], met: number, short: number, abilities: Abilities}[]}|null}
 */
export function planExpedition({ areaId, areas, crew, captain }) {
  const area = areas[areaId];
  if (!area || !captain) return null;
  const missing = [crew.length < 2 && '队员（打开队员列表）', area.gear.length === 0 && '装备（先把这张地图的队员和装备都卸下，再打开装备列表）'].filter(Boolean);
  if (crew.length < 2) return { name: area.name, needs: area.needs, missing, teams: [] };
  const slots = [1, 2].map((slot) => orNone(area.gear.filter((item) => item.slot === slot)));
  const teams = [];
  for (const pair of pairsOf(crew)) {
    for (const head of slots[0]) {
      for (const hand of slots[1]) {
        const gear = [head, hand].filter(Boolean);
        const abilities = sum([captain, ...pair.map((member) => member.abilities), ...gear.map((item) => item.abilities)]);
        const gaps = KEYS.map((key) => Math.max(0, area.needs[key] - abilities[key]));
        teams.push({ crew: pair.map(({ name }) => name), gear: gear.map(({ name }) => name), met: gaps.filter((gap) => gap === 0).length, short: gaps.reduce((a, b) => a + b, 0), abilities });
      }
    }
  }
  const total = ({ abilities }) => KEYS.reduce((all, key) => all + abilities[key], 0);
  teams.sort((a, b) => b.met - a.met || a.short - b.short || total(b) - total(a));
  return { name: area.name, needs: area.needs, missing, teams: teams.slice(0, MAX_TEAMS) };
}
