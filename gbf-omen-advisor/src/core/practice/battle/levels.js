/**
 * 敌人的计数，例如「灭焰」「形态」：增减、轮换，到了指定的级数时触发效果。
 */
import { bodyOf, foe, livingFoes, pop, specOf } from './fight.js';

const markOf = (fight, index, name) => specOf(fight, foe(index)).marks.find((mark) => mark.name === name);

/** 这个计数是哪个敌人的：先看这个敌人自己，再找其他敌人。 */
function ownerOf(fight, preferred, name) {
  return [preferred, ...livingFoes(fight)].find((index) => markOf(fight, index, name));
}

/** 现在是几级，没有这个计数时是 0。 */
export function levelOf(fight, preferred, name) {
  const owner = ownerOf(fight, preferred, name);
  return owner === undefined ? 0 : bodyOf(fight, foe(owner)).levels[name];
}

export const isInLevel = (fight, preferred, { name, min = -Infinity, max = Infinity }) => {
  const level = levelOf(fight, preferred, name);
  return level >= min && level <= max;
};

/** 显示用的写法：有名字的写名字，例如「形态：火风」。 */
export const levelText = ({ name, labels }, level) => (labels?.[level] ? `${name}：${labels[level]}` : `${name} ${level}`);

/** @param {{amount?: number, set?: number}} change set 是直接变成多少 */
export function changeLevel(fight, preferred, name, { amount = 1, set }) {
  const owner = ownerOf(fight, preferred, name);
  if (owner === undefined) return;
  const mark = markOf(fight, owner, name);
  const { levels } = bodyOf(fight, foe(owner));
  const [before, wanted] = [levels[name], set ?? levels[name] + amount];
  const size = mark.max - mark.min + 1;
  const after = mark.wraps ? ((((wanted - mark.min) % size) + size) % size) + mark.min : Math.min(mark.max, Math.max(mark.min, wanted));
  if (after === before) return;

  levels[name] = after;
  pop(fight, foe(owner), { kind: 'level', text: levelText(mark, after) });
  for (const { at, effects } of mark.reach) {
    if ((before < at && at <= after) || (after <= at && at < before)) fight.queue.push({ do: 'effects', by: foe(owner), title: levelText(mark, at), effects });
  }
}
