/**
 * 这队人一次都没打过时，按编队页上的武器盘算出普攻和奥义各打多少。打过之后就用实战的数字，更准。
 */
import { BOSS_CEILING, DEFAULT_CEILING } from '../../data/boss-ceiling.js';
import { BOSS_DEFENSE, DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { elementLabel, elementOf, matchupOf } from '../elements.js';
import { findBoss } from '../guide.js';
import { currentParty } from '../pages/current.js';
import { typicalHits } from './calculator.js';
import { createInference } from './potency.js';
import { composeSetups, editsFor } from './setup.js';

const elementIn = (fighter) => elementOf(elementLabel(fighter?.element)) || 'none';

/**
 * 没算增益和敌人身上的防御 DOWN：刚开打时多半还没有。
 * @param {object} context 后台的全部资料
 * @returns {{hit: number, caHit: number}[]|null} 前排四个人，按编队的顺序；不知道武器盘时是 null
 */
export function expectedHits({ state, parties, current, roster, learned, evidence, calculator = {} }) {
  const party = parties && currentParty({ parties, current })?.party;
  if (!party || party.isPartial) return null;
  const { icons = {}, traits = {}, potencies = { cas: {}, skills: {} }, edits = {} } = calculator;
  const known = { icons, traits, potencies, roster, learned, inferred: createInference()(evidence, icons) };
  const { now } = composeSetups(party, editsFor(party, edits[party.id]), known);
  if (!now.attack) return null;
  const boss = state.bosses.find(({ alive }) => alive);
  const id = boss && findBoss(boss)?.guide.id;
  return typicalHits(now, {
    matchup: matchupOf(elementIn(state.members[0]), elementIn(boss)),
    defense: BOSS_DEFENSE[id]?.value ?? DEFAULT_DEFENSE,
    defenseDown: 0,
    ceiling: BOSS_CEILING[id] ?? DEFAULT_CEILING,
    buffs: {},
  });
}
