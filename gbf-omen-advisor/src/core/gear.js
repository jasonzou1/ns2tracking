/**
 * 编队页上的武器、召唤石和主角的技能。
 */
import { KEY_SKILLS } from '../data/key-skills.js';
import { elementLabel } from './elements.js';
import { isOn, listOf, nameOf, toNumber } from './pages/read.js';

/** 主手 1 把、其他 9 把、追加 3 把。 */
export const WEAPON_SLOTS = 13;
/** 主召唤、副召唤 4 个。 */
export const SUMMON_SLOTS = 5;
/** 只算数值、不能召唤的两个。 */
export const SUB_SUMMON_SLOTS = 2;
const SKILL_FIELDS = ['skill1', 'skill2', 'skill3'];
/** 角色觉醒的种类。 */
export const AWAKENINGS = { 1: '平衡', 2: '攻击', 3: '防御', 4: '连击' };

/**
 * @typedef {object} DeckWeapon
 * @property {string} id
 * @property {string} image 立绘的编号
 * @property {string} name
 * @property {string} element
 * @property {number|null} level
 * @property {string} key    自己选的那个技能，写成几个字；没有的是空的
 * @property {number} awakening 觉醒的种类，0 是没有
 * @property {string} awakeningName 不一定有
 * @property {string} odiant 禁祸武器的技能图标
 * @property {{name: string, text: string, icon: string}[]} skills
 *
 * @typedef {{id: string, image: string, name: string, isQuick: boolean}} DeckSummon isQuick 是一键召唤用的
 *
 * @typedef {object} Gear
 * @property {(DeckWeapon|null)[]} weapons 第一把是主手，空着的格子是 null
 * @property {(DeckSummon|null)[]} summons 第一个是主召唤
 * @property {(DeckSummon|null)[]} subSummons
 * @property {{job: string, image: string, skills: {id: string, name: string}[]}} leader
 */

const slots = (count, read) => Array.from({ length: count }, (_, i) => read(i + 1));

function readWeapon({ master, param, ...raw }) {
  if (!master?.id) return null;
  const skills = SKILL_FIELDS.map((field) => raw[field])
    .filter((skill) => skill?.name)
    .map(({ name, description, image }) => ({ name: nameOf(name), text: nameOf(description), icon: String(image ?? '') }));
  return {
    id: String(master.id),
    image: String(param?.image_id ?? master.id),
    name: nameOf(master.name) || `武器 ${master.id}`,
    element: elementLabel(master.attribute),
    level: toNumber(param?.level),
    key: skills.map(({ name }) => KEY_SKILLS[name]).find(Boolean) ?? '',
    awakening: toNumber(param?.arousal?.form) ?? 0,
    awakeningName: nameOf(param?.arousal?.form_name),
    odiant: isOn(param?.odiant?.is_odiant_weapon) ? String(listOf(param.augment_skill_icon_image)[0] ?? '') : '',
    skills,
  };
}

/** 战斗里只看得到主手武器的编号。 @returns {DeckWeapon} */
export const bareWeapon = (id, element) => ({ id, image: id, name: '', element, level: null, key: '', awakening: 0, awakeningName: '', odiant: '', skills: [] });

const readSummon = ({ master, param }, quickId) =>
  master?.id ? { id: String(master.id), image: String(param?.image_id ?? master.id), name: nameOf(master.name) || `召唤石 ${master.id}`, isQuick: Boolean(param?.id) && String(param.id) === String(quickId) } : null;

/** @param {object} pc 编队页里主角的那部分 @returns {Gear} */
export function readGear({ weapons, summons, sub_summons: subSummons, quick_user_summon_id: quickId, set_action: actions, job, param }) {
  return {
    weapons: slots(WEAPON_SLOTS, (slot) => readWeapon(weapons?.[slot] ?? {})),
    summons: slots(SUMMON_SLOTS, (slot) => readSummon(summons?.[slot] ?? {}, quickId)),
    subSummons: slots(SUB_SUMMON_SLOTS, (slot) => readSummon(subSummons?.[slot] ?? {}, quickId)),
    leader: {
      job: nameOf(job?.master?.name) || String(job?.master?.id ?? ''),
      image: String(param?.image ?? ''),
      skills: listOf(actions).filter(({ set_action_id: id }) => id).map(({ set_action_id: id, name }) => ({ id: String(id), name: nameOf(name) })),
    },
  };
}
