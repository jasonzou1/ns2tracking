/**
 * 旧版本存下来的学习数据，换成现在的格式。对不上的丢掉，打几回合就会重新学到。
 */
import { createLearned, LEARNED_VERSION } from './learner.js';
import { isStatusName } from './status-names.js';

/**
 * 第 2 版以前，奥义之后触发的伤害算在触发的人头上，连锁人数也数少了，用来预测会错得离谱。
 * 技能和召唤石的记录不受影响，照样用。
 */
function upgradeLearned(learned) {
  if (learned.version === LEARNED_VERSION) return learned;
  return { ...createLearned(), skills: learned.skills ?? {}, summons: learned.summons ?? {} };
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

/** @param {object} saved 存下来的全部资料，没有学习数据的原样返回 */
export function upgradeKnowledge(saved) {
  return {
    ...saved,
    ...(saved.learned && { learned: upgradeLearned(saved.learned) }),
    ...(saved.statusNames && { statusNames: upgradeNames(saved.statusNames) }),
  };
}
