import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { charactersIn, readParty, rememberCharacters, rememberParty } from '../src/core/party.js';
import { deckResponse, startResponse } from './fixtures.js';

describe('读编队页', () => {
  it('取出预测伤害、武器技能合计、加护和前排', () => {
    assert.deepEqual(readParty(deckResponse(), 5), {
      id: '1-11-3',
      name: '火マグナ',
      at: 5,
      estimate: { strong: 224_717, even: 165_581 },
      effects: [{ icon: 'a.png', value: 300 }, { icon: 'b.png', value: 10 }],
      aura: { normal: 0, magna: 280 },
      members: [
        { id: 'leader', name: '主角' },
        { id: '3040000001', name: '剣士' },
        { id: '3040000002', name: '魔法使い' },
        { id: '3040000003', name: '射手' },
      ],
      bench: [{ id: '3040000004', name: '控え' }],
    });
  });

  it('改了武器还没保存时，用改过之后的数值', () => {
    const edited = { ...deckResponse().deck.pc.damage_info, assumed_normal_damage: 1, effect_value_info: [{ icon_img: 'c.png', value: '100,000' }] };
    const party = readParty(deckResponse({ edited }), 1);
    assert.equal(party.estimate.even, 1);
    assert.deepEqual(party.effects, [{ icon: 'c.png', value: 100_000 }]);
  });

  it('认不出的数据当作没有，不会报错', () => {
    for (const response of [null, {}, { deck: {} }, { deck: { pc: {} } }, { deck: [] }]) assert.equal(readParty(response, 1), null);
  });

  it('同一支队伍只留最新的，最近看过的排前面', () => {
    const [first, second] = [readParty(deckResponse(), 1), readParty(deckResponse({ combination_id: 12 }), 2)];
    const again = readParty(deckResponse({ name: '改名' }), 3);
    assert.deepEqual(rememberParty(rememberParty([first], second), again).map(({ name, at }) => [name, at]), [['改名', 3], ['火マグナ', 2]]);
    const many = Array.from({ length: 20 }, (_, i) => readParty(deckResponse({ combination_id: i }), i));
    assert.equal(many.reduce(rememberParty, []).length, 12);
  });
});

describe('见过的角色', () => {
  const inBattle = () => charactersIn(reduceBattle(null, { endpoint: 'start', request: null, response: startResponse() }).state);

  it('从战斗里取出每个人的技能，主角不留玩家的名字', () => {
    const [leader, partner] = inBattle();
    assert.deepEqual([leader.id, leader.name], ['leader', '主角']);
    assert.ok(partner.skills.length > 0);
    assert.deepEqual(Object.keys(partner.skills[0]), ['id', 'name', 'text', 'iconType', 'recastMax']);
  });

  it('战斗里的编号去掉立绘部分，才能和编队页对上', () => {
    const members = [{ index: 0, pid: '100001', name: '玩家' }, { index: 1, pid: '3040000001_02', name: '剣士' }];
    assert.deepEqual(charactersIn({ members, skills: [] })[1], { id: '3040000001', name: '剣士', pid: '3040000001_02', skills: [] });
  });

  it('编队页只有名字，不会冲掉以前在战斗里记下的技能', () => {
    const roster = {};
    const [, partner] = inBattle();
    rememberCharacters(roster, [partner], 1);
    rememberCharacters(roster, [{ id: partner.id, name: '新译名' }, { id: '9', name: '新人' }], 2);
    assert.equal(roster[partner.id].name, '新译名');
    assert.deepEqual(roster[partner.id].skills, partner.skills);
    assert.deepEqual(roster['9'], { pid: null, skills: [], name: '新人', at: 2 });
  });

  it('太多时丢掉最久没见的', () => {
    const roster = {};
    for (let i = 0; i < 90; i += 1) rememberCharacters(roster, [{ id: String(i), name: `角色${i}` }], i);
    assert.equal(Object.keys(roster).length, 80);
    assert.ok(!roster['9'] && roster['10'] && roster['89']);
  });
});
