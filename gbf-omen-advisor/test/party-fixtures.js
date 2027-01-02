/** 同一支队伍的编队页、进副本时选的队伍、进入战斗，用来看「现在用的是哪支」。人物和编号都是虚构的。 */
import { deckResponse, member, startResponse } from './fixtures.js';

export const fighter = (id, name) => member(name, { pid: `${id}_02`, pid_image: `${id}_02_1`, attr: '2' });
const LEADER = member('プレイヤー', { leader: 1, pid: '310601_sw_1_01', pid_image: '310601_sw_1_01', attr: '2' });
export const PARTNERS = [fighter('3040000001', '剣士'), fighter('3040000002', '魔法使い'), fighter('3040000003', '射手'), fighter('3040000004', '控え')];
export const stone = (id, more = {}) => ({ id, image_id: `${id}_03`, name: `石${id}`, comment: '', recast: '0', is_quick_summon: false, ...more });
export const STONES = [stone('2040000001'), stone('2040000002', { is_quick_summon: true }), stone('2040000003')];

/** 进入战斗。默认带的和 deckResponse 里的一样：主手 1040000001，主召唤 2040000001。 */
export const enter = ({ raid = 1, members = PARTNERS, weapon = '1040000001', stones = STONES, ...more } = {}) => ({
  endpoint: 'start',
  response: startResponse({ raid_id: raid, player: { param: [LEADER, ...members] }, weapon: { weapon }, summon: stones, supporter: stone('2040000009'), ...more }),
});
const gearOf = ({ weapon = '1040000001', main = '2040000001' } = {}) => ({
  weapons: { 1: { master: { id: weapon, name: '剣', attribute: 2 } }, 2: { master: { id: '1040000002', name: '斧', attribute: 2 } } },
  summons: Object.fromEntries([main, '2040000002', '2040000003'].map((id, i) => [i + 1, { master: { id, name: `石${id}` } }])),
});
export const deck = ({ gear, ...more } = {}) => ({ endpoint: 'deck', path: '/party/deck/1/2', response: deckResponse({ priority: '12', pc: gearOf(gear), ...more }) });
export const choose = (place) => ({ endpoint: 'questStart', request: { quest_id: 1, deck_id: place } });
