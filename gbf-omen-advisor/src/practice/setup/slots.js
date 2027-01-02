/**
 * 编队里的三种格子：叫什么、放什么东西、图片用哪种尺寸。
 */
import { TALL } from '../../core/cache/image-index.js';
import { MEMBER_SLOTS, SUMMON_SLOTS, SUPPORT, WEAPON_SLOTS } from '../../core/practice/setup.js';

const range = (length, label) => Array.from({ length }, (_, i) => label(i));
const isMainSlot = (index) => index === 0;

export const LISTS = {
  members: {
    kind: 'characters',
    what: '队员',
    labels: range(MEMBER_SLOTS, (i) => (isMainSlot(i) ? '主角' : i < 4 ? `队员 ${i + 1}` : `后备 ${i - 3}`)),
    sizes: () => [],
  },
  weapons: {
    kind: 'weapons',
    what: '武器',
    labels: range(WEAPON_SLOTS, (i) => (isMainSlot(i) ? '主手' : i < 10 ? `武器 ${i + 1}` : `追加 ${i - 9}`)),
    sizes: (index) => (isMainSlot(index) ? TALL : []),
  },
  /** 直接填合计时，单独选一把主手武器。 */
  mainHand: { kind: 'weapons', what: '武器', labels: ['主手武器'], sizes: () => TALL },
  summons: {
    kind: 'summons',
    what: '召唤石',
    labels: range(SUMMON_SLOTS, (i) => (isMainSlot(i) ? '主召唤' : i < SUPPORT ? `副召唤 ${i}` : i === SUPPORT ? '好友召唤' : `副加护 ${i - SUPPORT}`)),
    sizes: () => [],
  },
};

/** 放进去之后接着选哪一格：后面第一个空的，没有就留在原处。 */
export function nextEmpty(team, list, index) {
  const next = team[list].findIndex((id, i) => i > index && id === null);
  return next >= 0 ? next : index;
}
