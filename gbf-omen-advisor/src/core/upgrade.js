/**
 * 旧版本存下来的资料，换成现在的格式。对不上的丢掉，打几回合就会重新学到。
 */
import { FATAL_CHAIN_ID, skillIdentity } from './battle-state.js';
import { createLearned, LEARNED_VERSION } from './learner.js';
import { LEADER } from './party.js';
import { isStatusName } from './status-names.js';

/** 0.5.0 以前技能只按编号记。现在的编号里带着名字，中间有冒号，见 skillIdentity。 */
const isOldId = (id) => !id.includes(':') && id !== FATAL_CHAIN_ID;

/** 旧编号 → 现在的编号，从见过的角色里查。 */
function namedSkills(roster, { withLeader }) {
  const characters = Object.entries(roster).filter(([id]) => withLeader || id !== LEADER);
  return new Map(characters.flatMap(([, { skills = [] }]) => skills.filter(({ id }) => isOldId(id)).map(({ id, name }) => [id, skillIdentity(id, name)])));
}

/** 换掉旧编号，查不到的丢掉；没有旧编号就原样返回。 */
function rename(book, names) {
  const entries = Object.entries(book);
  if (!entries.some(([id]) => isOldId(id))) return book;
  return Object.fromEntries(entries.flatMap(([id, value]) => (isOldId(id) ? (names.has(id) ? [[names.get(id), value]] : []) : [[id, value]])));
}

const renameSkills = ({ skills = [], ...character }, names) => ({ ...character, skills: skills.map((skill) => ({ ...skill, id: names.get(skill.id) ?? skill.id })) });

/**
 * 第 2 版以前，奥义之后触发的伤害算在触发的人头上，连锁人数也数少了，用来预测会错得离谱。
 * 技能和召唤石的记录不受影响，照样用。
 */
function upgradeLearned(learned, names) {
  if (learned.version === LEARNED_VERSION) return learned;
  return { ...createLearned(), skills: rename(learned.skills ?? {}, names), summons: learned.summons ?? {} };
}

/** 以前把「奥義ゲージ+14%」这种提示也当成了状态的名字。 */
function upgradeNames(names) {
  const isWrong = ({ name }) => name && !isStatusName(name);
  if (!Object.values(names).some(isWrong)) return names;
  return Object.fromEntries(
    Object.entries(names).flatMap(([id, entry]) => {
      if (!isWrong(entry)) return [[id, entry]];
      const { name, ...rest } = entry;
      return Object.keys(rest).length > 0 ? [[id, rest]] : [];
    }),
  );
}

/** 每一项资料怎么换。没变的要原样返回，不然每次打开都会重新存一遍。 */
function upgrades({ roster = {} }) {
  // 主角换职业后技能编号不变，学到的混在一起分不开；玩家自己设的，当成是给最近用的那个职业的。
  const learnedNames = namedSkills(roster, { withLeader: false });
  const chosenNames = namedSkills(roster, { withLeader: true });
  return {
    learned: (learned) => upgradeLearned(learned, learnedNames),
    evidence(evidence) {
      const skills = rename(evidence.skills ?? {}, learnedNames);
      return skills === evidence.skills ? evidence : { ...evidence, skills, battle: null };
    },
    roster: (all) => (chosenNames.size === 0 ? all : Object.fromEntries(Object.entries(all).map(([id, character]) => [id, renameSkills(character, chosenNames)]))),
    preferences: (preferences) => rename(preferences, chosenNames),
    calculator(settings) {
      const typed = settings.potencies?.skills ?? {};
      const skills = rename(typed, chosenNames);
      return skills === typed ? settings : { ...settings, potencies: { ...settings.potencies, skills } };
    },
    statusNames: upgradeNames,
  };
}

/** @param {object} saved 存下来的全部资料，没有的项目不补 */
export function upgradeKnowledge(saved) {
  const changed = Object.entries(upgrades(saved)).flatMap(([key, upgrade]) => (saved[key] ? [[key, upgrade(saved[key])]] : []));
  return { ...saved, ...Object.fromEntries(changed) };
}
