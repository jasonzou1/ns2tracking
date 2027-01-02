import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { charactersIn, findParty, fingerprint, LEADER, leaderSkills, readParty, rememberCharacters, rememberParty, traitsKey } from '../src/core/party.js';
import { deckResponse, startResponse } from './fixtures.js';

describe('读编队页', () => {
  it('取出预测伤害、武器技能合计、加护和前排', () => {
    const { gear, ...party } = readParty(deckResponse(), 5);
    const partner = (id, name) => ({ id, name, own: id, image: '', element: '火', awakening: '', hasRing: false, stars: null, level: null });
    assert.deepEqual(party, {
      id: '1-11-3',
      name: '火マグナ',
      place: '3',
      at: 5,
      estimate: { strong: 224_717, even: 165_581 },
      effects: [{ icon: 'a.png', value: 300, text: '300%', isMax: false }, { icon: 'b.png', value: 10, text: '10%', isMax: false }],
      aura: { normal: 0, magna: 280 },
      members: [{ id: 'leader', name: '主角' }, partner('3040000001', '剣士'), partner('3040000002', '魔法使い'), partner('3040000003', '射手')],
      bench: [partner('3040000004', '控え')],
      support: null,
    });
    assert.deepEqual([gear.weapons.length, gear.summons.length, gear.subSummons.length, gear.leader.skills.length], [13, 5, 2, 0]);
  });

  it('改了武器还没保存时，用改过之后的数值', () => {
    const edited = { ...deckResponse().deck.pc.damage_info, assumed_normal_damage: 1, effect_value_info: [{ icon_img: 'c.png', value: '100,000' }] };
    const party = readParty(deckResponse({ edited }), 1);
    assert.equal(party.estimate.even, 1);
    assert.deepEqual(party.effects, [{ icon: 'c.png', value: 100_000, text: '100,000', isMax: false }]);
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

describe('认出是哪支队伍', () => {
  const party = readParty(deckResponse(), 1);
  const battle = (...ids) => ({ members: [{ index: 0, pid: '100001' }, ...ids.map((id, i) => ({ index: i + 1, pid: `${id}_02` }))] });

  it('按前排的同伴找，顺序和后备不影响', () => {
    const water = readParty(deckResponse({ combination_id: 12, npc: { 1: { master: { id: '3040000009', name: '水' } } } }), 2);
    assert.equal(findParty([water, party], battle('3040000003', '3040000001', '3040000002', '3040000008')), party);
    assert.equal(findParty([water, party], battle('3040000009')), water);
    assert.equal(findParty([water, party], battle('3040000001', '3040000002', '3040000008')), null);
    assert.equal(findParty([], battle('3040000001')), null);
  });

  it('同样的队员换了武器盘，用最近看过的', () => {
    const newer = readParty(deckResponse({ combination_id: 12 }), 2);
    assert.equal(findParty([newer, party], battle('3040000001', '3040000002', '3040000003')), newer);
  });

  it('武器盘变没变看数值，主角的数值每支队伍分开记', () => {
    assert.equal(fingerprint(party), fingerprint(readParty(deckResponse({ name: '改名' }), 3)));
    assert.notEqual(fingerprint(party), fingerprint(readParty(deckResponse({ info: { assumed_normal_damage: 1 } }), 3)));
    assert.equal(traitsKey('leader', party), 'leader:1-11-3');
    assert.equal(traitsKey('9', party), '9');
  });
});

describe('见过的角色', () => {
  const inBattle = () => charactersIn(reduceBattle(null, { endpoint: 'start', request: null, response: startResponse() }).state);

  it('从战斗里取出每个人的技能，主角不留玩家的名字', () => {
    const [leader, partner] = inBattle();
    assert.deepEqual([leader.id, leader.name], ['leader', '主角']);
    assert.ok(partner.skills.length > 0);
    assert.deepEqual(Object.keys(partner.skills[0]), ['id', 'name', 'text', 'iconType', 'recastMax', 'icon']);
    assert.equal(partner.skills[0].icon, '201_4');
  });

  it('战斗里的编号去掉立绘部分，才能和编队页对上', () => {
    const members = [{ index: 0, pid: '100001', name: '玩家' }, { index: 1, pid: '3040000001_02', image: '3040999000_01', name: '剣士', hpMax: 30_000 }];
    assert.deepEqual(charactersIn({ members, skills: [] })[1], { id: '3040000001', name: '剣士', pid: '3040000001_02', image: '3040999000_01', hp: 30_000 });
  });

  it('到了后备或者倒下之后，游戏不再给技能，以前记下的还在', () => {
    const [leader, partner] = inBattle();
    const roster = {};
    rememberCharacters(roster, [leader, partner], 1);
    const later = charactersIn(reduceBattle(null, { endpoint: 'start', request: null, response: startResponse({ ability: {} }) }).state);
    rememberCharacters(roster, later, 2);
    assert.deepEqual([roster.leader.skills, roster[partner.id].skills, roster[partner.id].at], [leader.skills, partner.skills, 2]);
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

  it('主角带过的技能组合都记着，按名字找出这支队伍带的是哪一组', () => {
    const roster = {};
    const set = (...names) => names.map((name) => ({ id: `id-${name}`, name, text: '', iconType: 1, recastMax: 5 }));
    const fight = (skills, at) => rememberCharacters(roster, [{ id: LEADER, name: '主角', pid: '1', ...(skills && { skills }) }], at);
    fight(set('甲', '乙', '丙'), 1);
    fight(set('甲', '丁'), 2);
    fight(set('甲', '乙', '丙'), 3);
    fight(null, 4);
    const leader = roster[LEADER];
    assert.deepEqual(leader.sets.map((skills) => skills.map(({ name }) => name).join('')), ['甲乙丙', '甲丁']);
    const partyWith = (...names) => ({ gear: { leader: { skills: names.map((name) => ({ id: '', name })) } } });
    const pick = (party, seen = leader) => [leaderSkills(seen, party).skills.map(({ name }) => name).join(''), leaderSkills(seen, party).missing.join('')];
    // 编队页上可能不写职业自带的那个技能，所以写着的都有就算。
    assert.deepEqual([pick(partyWith('丁')), pick(partyWith('丙', '乙')), pick(partyWith('戊')), pick({})], [['甲丁', ''], ['甲乙丙', ''], ['甲乙丙', '戊'], ['甲乙丙', '']]);
    assert.deepEqual(leaderSkills(undefined, partyWith('甲')), { skills: [], missing: ['甲'] });

    // 没带进过战斗的，从编队页、职业页上看到的里找；职业自带的排第一。
    const read = { ...leader, pages: set('戊', '己', '庚') };
    assert.deepEqual(pick(partyWith('戊', '丙'), read), ['戊丙', '']);
    assert.deepEqual(pick({ gear: { leader: { jobSkill: '己', skills: [{ id: '', name: '丁' }, { id: '', name: '辛' }] } } }, read), ['己丁', '辛']);
  });

  it('太多时丢掉最久没见的', () => {
    const roster = {};
    for (let i = 0; i < 90; i += 1) rememberCharacters(roster, [{ id: String(i), name: `角色${i}` }], i);
    assert.equal(Object.keys(roster).length, 80);
    assert.ok(!roster['9'] && roster['10'] && roster['89']);
  });
});
