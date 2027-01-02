/**
 * 编队页上的武器、召唤石和主角的技能。
 */
import { keyOf } from '../data/key-skills.js';
import { elementLabel } from './elements.js';
import { isOn, listOf, nameOf, toNumber } from './pages/read.js';

/** 主手 1 把、其他 9 把、追加 3 把。 */
export const WEAPON_SLOTS = 13;
/** 主召唤、副召唤 4 个。 */
export const SUMMON_SLOTS = 5;
/** 只有副加护起作用的两个：不加攻击力和 HP，也不能召唤。 */
export const SUB_SUMMON_SLOTS = 2;
/** 超越到 230 级、觉醒到 15 级的武器有第 4 个技能。 */
const SKILL_FIELDS = ['skill1', 'skill2', 'skill3', 'skill4'];
/** 角色觉醒的种类。 */
export const AWAKENINGS = { 1: '平衡', 2: '攻击', 3: '防御', 4: '连击' };

/**
 * @typedef {object} DeckWeapon
 * @property {string} id
 * @property {string} image 立绘的编号
 * @property {string} name
 * @property {string} element
 * @property {number|null} level
 * @property {number|null} [skillLevel] 技能等级。这几项 0.10.0 以前没有读
 * @property {number|null} [attack]     编队页上显示的攻击力，加蛋、觉醒给的都算在里面
 * @property {number|null} [hp]
 * @property {boolean} [hasExtra]       带着 AX 技能，或者禁祸武器自己的技能
 * @property {string} key    自己选的那个技能，写成几个字；没有的是空的
 * @property {number} awakening 觉醒的种类，0 是没有
 * @property {number} [awakeningLevel]
 * @property {string} awakeningName 不一定有
 * @property {string} odiant 禁祸武器的技能图标
 * @property {{slot?: number, name: string, text: string, icon: string}[]} skills slot 是第几格，没解锁的那格不在里面
 *
 * @typedef {object} DeckSummon
 * @property {string} id
 * @property {string} image
 * @property {string} name
 * @property {string} [element]
 * @property {boolean} isQuick 一键召唤用的是它
 * @property {number|null} [stars] 突破到几星，6 是超越。从战斗里读到的没有这几项
 * @property {number|null} [level]
 * @property {number|null} [attack]
 * @property {number|null} [hp]
 *
 * @typedef {object} Gear
 * @property {(DeckWeapon|null)[]} weapons 第一把是主手，空着的格子是 null
 * @property {(DeckSummon|null)[]} summons 第一个是主召唤
 * @property {(DeckSummon|null)[]} subSummons
 * @property {{job: string, image: string, jobSkill?: string, skills: {id: string, name: string}[]}} leader
 *   skills 是自己装的技能，jobSkill 是职业自带的第一个
 */

const slots = (count, read) => Array.from({ length: count }, (_, i) => read(i + 1));

function readWeapon({ master, param, ...raw }) {
  if (!master?.id) return null;
  const skills = SKILL_FIELDS.map((field, i) => ({ ...raw[field], slot: i + 1 }))
    .filter((skill) => skill.name)
    .map(({ slot, name, description, image }) => ({ slot, name: nameOf(name), text: nameOf(description), icon: String(image ?? '') }));
  const id = String(master.id);
  return {
    id,
    image: String(param?.image_id ?? id),
    name: nameOf(master.name) || `武器 ${id}`,
    element: elementLabel(master.attribute),
    level: toNumber(param?.level),
    skillLevel: toNumber(param?.skill_level),
    attack: toNumber(param?.attack),
    hp: toNumber(param?.hp),
    hasExtra: listOf(param?.augment_skill_info).some((group) => listOf(group).length > 0),
    key: keyOf(id, skills),
    awakening: toNumber(param?.arousal?.form) ?? 0,
    awakeningLevel: toNumber(param?.arousal?.level) ?? 0,
    awakeningName: nameOf(param?.arousal?.form_name),
    odiant: isOn(param?.odiant?.is_odiant_weapon) ? String(listOf(param.augment_skill_icon_image)[0] ?? '') : '',
    skills,
  };
}

/** 战斗里只看得到主手武器的编号。 @returns {DeckWeapon} */
export const bareWeapon = (id, element) => ({ id, image: id, name: '', element, level: null, key: '', awakening: 0, awakeningName: '', odiant: '', skills: [] });

const readSummon = ({ master, param }, quickId) =>
  master?.id
    ? {
        id: String(master.id),
        image: String(param?.image_id ?? master.id),
        name: nameOf(master.name) || `召唤石 ${master.id}`,
        element: elementLabel(master.attribute),
        isQuick: Boolean(param?.id) && String(param.id) === String(quickId),
        stars: toNumber(param?.evolution),
        level: toNumber(param?.level),
        attack: toNumber(param?.attack),
        hp: toNumber(param?.hp),
      }
    : null;

/** @param {object} pc 编队页里主角的那部分 @returns {Gear} */
export function readGear({ weapons, summons, sub_summons: subSummons, quick_user_summon_id: quickId, set_action: actions, job, param }) {
  return {
    weapons: slots(WEAPON_SLOTS, (slot) => readWeapon(weapons?.[slot] ?? {})),
    summons: slots(SUMMON_SLOTS, (slot) => readSummon(summons?.[slot] ?? {}, quickId)),
    subSummons: slots(SUB_SUMMON_SLOTS, (slot) => readSummon(subSummons?.[slot] ?? {}, quickId)),
    leader: {
      job: nameOf(job?.master?.name) || String(job?.master?.id ?? ''),
      image: String(param?.image ?? ''),
      jobSkill: nameOf(job?.ability?.[1]?.name),
      skills: listOf(actions).filter(({ set_action_id: id }) => id).map(({ set_action_id: id, name }) => ({ id: String(id), name: nameOf(name) })),
    },
  };
}

/** 编队页上应该有、却一件都没读到的项目，多半是游戏的写法和预想的不一样。 @param {Gear} gear @returns {string[]} */
export function lacksIn({ weapons, summons, leader }) {
  const isBlank = (value) => value === null || value?.length === 0;
  const lacks = (items, key) => items.some(Boolean) && items.filter(Boolean).every((item) => isBlank(item[key]));
  return [
    lacks(weapons, 'attack') && '武器的攻击力',
    lacks(weapons, 'skillLevel') && '武器技能的等级',
    lacks(weapons, 'skills') && '武器的技能',
    lacks(summons, 'attack') && '召唤石的攻击力',
    lacks(summons, 'stars') && '召唤石突破到几星',
    !leader.image && '主角的立绘',
    !leader.jobSkill && '主角职业自带的技能',
  ].filter(Boolean);
}
