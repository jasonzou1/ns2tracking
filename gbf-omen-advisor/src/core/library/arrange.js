/**
 * 资料里的技能是平铺的一串，这里整理成游戏里看到的样子：
 * 有几种形态的角色，每种形态各有一套技能；技能里还能再选的几种内容，归到那个技能下面。
 */
import { compact } from './read-status.js';

/** 编成里一个角色最多四个技能，超过的不是形态就是选项。 */
const MAX_SKILLS = 4;
const OPTION = /option$/i;

/** 「Smoke Screen (Hide and Cover option)」「(Axe Form) Vorpal Rage」→ 名字和标签；标签也可能写在习得等级后面。 */
function splitLabel({ name, learned }) {
  const [, front, rest] = /^\(([^()]+)\) (.+)$/.exec(name) ?? [];
  if (front) return { bare: rest, label: front };
  const [, bare, back] = /^(.+?) \(([^()]+)\)$/.exec(name) ?? [];
  const label = back?.replace(/;.*$/, '').trim();
  if (label && !/^Lvl/i.test(label)) return { bare, label };
  const obtained = /\(([^()]*(?:option|mode|form|stance))\)$/i.exec(learned ?? '')?.[1];
  return { bare: bare ?? name, label: obtained ?? '' };
}

const isCooldownFree = ({ recast }) => !/\d/.test(recast ?? '');

/** @param {boolean} isLoose 没写明是选项、但没有间隔的，也归到前一个技能下面 */
function group(skills, isLoose) {
  const main = [];
  for (const skill of skills) {
    const { bare, label } = splitLabel(skill);
    const isOption = OPTION.test(label) || (isLoose && label === '' && isCooldownFree(skill));
    if (isOption && main.length > 0) main.at(-1).choices.push({ ...skill, name: bare });
    else main.push({ skill, bare, label, choices: [] });
  }
  return main;
}

/**
 * @template {{name: string, recast?: string, learned: string}} Skill
 * @param {Skill[]} skills
 * @returns {{label: string, skills: (Skill & {choices?: Skill[]})[]}[]} 每种形态一套；只有一种形态时 label 是空的
 */
export function arrangeSkills(skills) {
  const labelsOf = (main) => [...new Set(main.map(({ label }) => label))];
  const isCrowded = (main) => labelsOf(main).some((label) => main.filter((each) => each.label === label).length > MAX_SKILLS);
  let main = group(skills, false);
  if (isCrowded(main)) main = group(skills, true);
  const hasForms = main.length > MAX_SKILLS;
  return (hasForms ? labelsOf(main) : ['']).map((label) => ({
    label,
    skills: main
      .filter((each) => !hasForms || each.label === label)
      .map(({ skill, bare, choices }) => compact({ ...skill, name: hasForms ? bare : skill.name, choices: choices.length > 0 ? choices : undefined })),
  }));
}
