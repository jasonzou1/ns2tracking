/**
 * 自己的角色：觉醒、戒指、自动技能开没开、EX 强化和耳环、神器。
 * 在游戏里点开角色的详细页时读到。
 */
import { elementLabel } from '../elements.js';
import { AWAKENINGS } from '../gear.js';
import { childrenOf, find, hasClass, textOf } from './html.js';
import { dig, isOn, nameOf, pageOf, toNumber } from './read.js';

const MAX_CHARACTERS = 120;
const SKILL_SLOTS = [1, 2, 3, 4];

/**
 * @typedef {object} OwnCharacter
 * @property {string} id     哪个角色
 * @property {string} name
 * @property {string} element
 * @property {string} awakening
 * @property {boolean} hasRing 戴着久远的指环
 * @property {number|null} level
 * @property {number|null} stars  突破到几星，6 是超越
 * @property {number|null} attack 详细页上显示的，加蛋、强化这些都算在里面
 * @property {number|null} hp
 * @property {{isAuto: boolean}[]} skills 全自动时放不放
 * @property {{name: string, level: number, value: string}[]} artifact
 * @property {{title: string, items: {name: string, value: string}[]}[]} bonuses EX 强化、耳环
 * @property {number} at
 */

/** @type {OwnCharacter} */
const BLANK = { id: '', name: '', element: '', awakening: '', hasRing: false, level: null, stars: null, attack: null, hp: null, skills: [], artifact: [], bonuses: [], at: 0 };

/** 点开过的角色越来越多时，丢掉最久没看的。 */
function put(state, own, change, now) {
  const next = { ...state, [own]: { ...BLANK, ...state[own], ...change, at: now } };
  const kept = Object.entries(next).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_CHARACTERS);
  return Object.fromEntries(kept);
}

/** 标题下面紧跟着这一类的加成。 */
function readBonuses(page) {
  const list = find(page, '#prt-extra-lb-list');
  if (!list) return null;
  const sections = [];
  for (const element of childrenOf(list)) {
    if (hasClass(element, 'prt-extra-lb-title')) sections.push({ title: textOf(element), items: [] });
    if (!hasClass(element, 'prt-extra-lb-info') || sections.length === 0) continue;
    const details = childrenOf(element).filter((item) => hasClass(item, 'prt-bonus-detail') && !hasClass(item, 'is-master'));
    sections.at(-1).items.push(...details.map((item) => ({ name: textOf(find(item, '.txt-bonus-name')), value: textOf(find(item, '.txt-current-bonus')) })));
  }
  return sections.filter(({ items }) => items.length > 0);
}

export const characters = {
  /** 自己的编号 → 角色。同一个角色每个玩家的编号不一样。 @type {Record<string, OwnCharacter>} */
  initial: {},
  on: {
    character(state, { response }, { now, miss }) {
      if (!response?.master?.id) return state;
      if (!response.ability) miss('角色的技能');
      return put(
        state,
        String(response.id),
        {
          id: String(response.master.id),
          name: nameOf(response.master.name),
          element: elementLabel(response.master.attribute),
          awakening: AWAKENINGS[response.npc_arousal_form] ?? '',
          hasRing: isOn(response.has_npcaugment_constant),
          level: toNumber(response.param?.level),
          stars: toNumber(response.param?.evolution),
          attack: toNumber(response.param?.attack),
          hp: toNumber(response.param?.hp),
          skills: SKILL_SLOTS.map((slot) => response.ability?.[slot]).filter(Boolean).map((skill) => ({ isAuto: isOn(skill.user_full_auto_setting_flag) })),
          artifact: SKILL_SLOTS.map((slot) => dig(response, 'artifact', `skill${slot}_info`))
            .filter((skill) => skill?.skill_id)
            .map((skill) => ({ name: nameOf(skill.name), level: toNumber(skill.level) ?? 0, value: String(skill.effect_value ?? '') })),
        },
        now,
      );
    },
    characterBonus(state, { response }, { now, miss }) {
      const page = pageOf(response);
      const own = page && find(page, '.cnt-zenith')?.attributes['data-user-npc-id'];
      const bonuses = own && readBonuses(page);
      if (!bonuses) {
        // 主角的强化页也是这个地址，没有角色编号。
        if (own) miss('角色的 EX 强化');
        return state;
      }
      return put(state, own, { bonuses }, now);
    },
    characterAuto(state, { request }) {
      const own = String(request?.user_npc_id ?? '');
      const at = Number(request?.ability_num) - 1;
      if (!state[own]?.skills[at]) return state;
      return { ...state, [own]: { ...state[own], skills: state[own].skills.map((skill, i) => (i === at ? { isAuto: isOn(request.auto_execute_flag) } : skill)) } };
    },
  },
};
