import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { measure } from '../src/core/contribution.js';
import { tallyScenario } from '../src/core/scenario.js';
import { attack, bossTurn, chargeAttack, hit } from './fixtures.js';

const count = (kind, extra = {}) => ({ kind, ...extra });
const tallyMain = (scenario, action) => tallyScenario(scenario, action).total.toward(0);

describe('战斗回放统计', () => {
  it('普攻按每一击的命中数累计，三连击计入 TA', () => {
    const { total, actors } = tallyScenario([attack(0, 3, 4, 50_000), attack(1, 1)], 'attack');
    const dealt = total.toward(0);
    assert.equal(measure(count('hits'), dealt), 13);
    assert.equal(measure(count('damage'), dealt), 700_000);
    assert.equal(measure(count('ta'), dealt), 1);
    assert.equal(actors.get(0).swings, 3);
    assert.equal(actors.get(1).swings, 1);
  });

  it('攻击行动按人数算：普攻一轮、奥义一次都是一次', () => {
    const { total, actors } = tallyScenario([attack(0, 3), attack(1, 1), chargeAttack(2, 1)], 'attack');
    assert.equal(measure(count('attackAction'), total.toward(0)), 3);
    assert.equal(measure(count('attackAction'), actors.get(2).dealt.toward(0)), 1);
  });

  it('不同属性的伤害按种类算，无属性也是一种，没写属性的不算', () => {
    const damageOf = (color, ...hits) => ({ cmd: 'damage', to: 'boss', color, list: hits });
    const scenario = [damageOf('1', hit(1), hit(1)), damageOf('6', hit(1), hit(1, { attr: 0 })), damageOf(undefined, hit(1))];
    assert.equal(measure(count('elements'), tallyMain(scenario, 'ability')), 3);
  });

  it('连击拆成多条指令时不会重复统计', () => {
    const swing = (index) => ({ cmd: 'attack', from: 'player', pos: 0, damage: { [index]: [hit(1)] }, total_attack_num: 3 });
    const { total, actors } = tallyScenario([swing(0), swing(1), swing(2)], 'attack');
    assert.equal(measure(count('ta'), total.toward(0)), 1);
    assert.equal(measure(count('hits'), total.toward(0)), 3);
    assert.equal(actors.get(0).swings, 3);
  });

  it('普攻记下哪些数字是同一击的，分成几条指令、再攻击一次都不会混在一起', () => {
    const swingsOf = (scenario) => tallyScenario(scenario, 'attack').actors.get(0).dealt.toward(0).hits.map(({ swing }) => swing);
    assert.deepEqual(swingsOf([attack(0, 2, 2), attack(0, 1, 2)]), [1, 1, 2, 2, 3, 3]);
    const part = (index) => ({ cmd: 'attack', from: 'player', pos: 0, damage: { [index]: [hit(1)] }, total_attack_num: 3 });
    assert.equal(new Set(swingsOf([part(0), part(1), part(2), attack(0, 3)])).size, 6);
    assert.deepEqual(swingsOf([{ ...attack(0, 1), companion_weapon_flag: true }]), [undefined], '不是本人打的');
  });

  it('奥义和奥义连锁分开记', () => {
    const scenario = [
      chargeAttack(0, 5_000_000),
      chargeAttack(1, 4_000_000),
      { cmd: 'chain_cutin', chain_num: 2 },
      { cmd: 'damage', to: 'boss', list: [hit(3_000_000)] },
    ];
    const { total, chainBurst, actors } = tallyScenario(scenario, 'attack');
    const dealt = total.toward(0);
    assert.equal(measure(count('caCount'), dealt), 2);
    assert.equal(measure(count('chainBurst'), dealt), 1);
    assert.equal(measure(count('damage', { source: 'ca' }), dealt), 9_000_000);
    assert.equal(measure(count('damage'), dealt), 12_000_000);
    assert.equal(measure(count('damage'), chainBurst.toward(0)), 3_000_000);
    assert.equal(measure(count('damage'), actors.get(1).dealt.toward(0)), 4_000_000);
  });

  it('轮到敌人行动后的伤害不算', () => {
    const scenario = [attack(0, 1), bossTurn, { cmd: 'damage', to: 'boss', list: [hit(9_999_999)] }];
    assert.equal(measure(count('damage'), tallyMain(scenario, 'attack')), 100_000);
    const superFirst = [attack(0, 1), { cmd: 'super', pos: 0, name: 'x' }, attack(1, 1)];
    assert.equal(measure(count('hits'), tallyMain(superFirst, 'attack')), 1);
  });

  it('技能伤害记作技能来源，未命中不计', () => {
    const scenario = [
      { cmd: 'ability', pos: 0, to: 'player', name: 'x' },
      { cmd: 'damage', to: 'boss', color: '6', list: [hit(500_000), hit(500_000), hit(0, { miss: 1 })] },
    ];
    const dealt = tallyMain(scenario, 'ability');
    assert.equal(measure(count('hits', { source: 'skill' }), dealt), 2);
    assert.equal(measure(count('damage', { source: 'skill' }), dealt), 1_000_000);
    assert.equal(measure(count('damage', { source: 'plain' }), dealt), 0);
  });

  it('无属性伤害单独可数，阈值条件只数达标的', () => {
    const scenario = [{ cmd: 'damage', to: 'boss', color: '0', list: [hit(999_999), hit(2_500_000), hit(3_000_000)] }];
    const dealt = tallyMain(scenario, 'ability');
    assert.equal(measure(count('damage', { source: 'plain' }), dealt), 6_499_999);
    assert.equal(measure(count('hits', { source: 'any', threshold: 2_000_000 }), dealt), 2);
  });

  it('用技能后跟着触发的被动另外标出来，不是技能本身的伤害', () => {
    const used = { cmd: 'ability', pos: 0, to: 'player', name: '技能' };
    const passive = { cmd: 'ability', pos: 2, to: 'player', name: '被动' };
    const damage = (value) => ({ cmd: 'damage', to: 'boss', color: '1', list: [hit(value)] });
    const { hits } = tallyMain([used, damage(500_000), damage(400_000), passive, damage(90_000)], 'ability');
    assert.deepEqual(hits.map(({ value, extra = false }) => [value, extra]), [[500_000, false], [400_000, false], [90_000, true]]);
  });

  it('一回合出手几次就记几次，出手后触发的伤害算在那一次里', () => {
    const passive = [{ cmd: 'ability', pos: 0, to: 'player' }, { cmd: 'loop_damage', to: 'boss', color: '1', list: [[hit(7)]] }];
    const { actors } = tallyScenario([attack(0, 3), ...passive, attack(0, 2), chargeAttack(1, 5_000_000), attack(1, 1)], 'attack');
    const actionsOf = (pos) => actors.get(pos).actions.map(({ isCharge, swings, dealt }) => [isCharge, swings, dealt.toward(0).hits.length]);
    assert.deepEqual(actionsOf(0), [[false, 3, 4], [false, 2, 2]]);
    assert.deepEqual(actionsOf(1), [[true, 0, 1], [false, 1, 1]]);
  });

  it('敌人自己受到的反应伤害不算在谁头上', () => {
    const reaction = [{ cmd: 'ability', pos: 0, to: 'boss', name: '烙印' }, { cmd: 'damage', to: 'boss', list: [hit(2_000_000)] }];
    const { total, actors } = tallyScenario([attack(0, 1), ...reaction], 'attack');
    assert.equal(measure(count('hits'), total.toward(0)), 2);
    assert.equal(actors.get(0).dealt.toward(0).hits.length, 1);
  });

  it('弱体和驱散从消息里统计，MISS 和无效不计', () => {
    const messages = [
      { pos: 0, text: '攻撃DOWN', type: '2' },
      { pos: 0, text: '灼熱', type: '2' },
      { pos: 0, text: '防御DOWN', type: '2', miss: 1 },
      { pos: 0, text: '強化効果無効化', dispel: 1 },
    ];
    const dealt = tallyMain([{ cmd: 'message', data: { boss: { 0: messages } } }], 'ability');
    assert.equal(measure(count('debuff'), dealt), 2);
    assert.equal(measure(count('dispel'), dealt), 1);
    assert.equal(measure(count('status', { statuses: ['burn'] }), dealt), 1);
    assert.equal(measure(count('status', { statuses: ['defDown'] }), dealt), 0);
  });

  it('多个敌人时只算打在预兆那一只身上的', () => {
    const scenario = [{ cmd: 'damage', to: 'boss', list: [hit(1, { pos: 0 }), hit(1, { pos: 1 }), hit(1, { pos: 1 })] }];
    const { total } = tallyScenario(scenario, 'ability');
    assert.equal(measure(count('hits'), total.toward(0)), 1);
    assert.equal(measure(count('hits'), total.toward(1)), 2);
  });

  it('遇到不认识或残缺的指令不会出错', () => {
    const scenario = [{ cmd: 'unknown' }, { cmd: 'damage', to: 'boss' }, { cmd: 'message' }, { cmd: 'special', pos: 0 }, {}];
    assert.equal(measure(count('hits'), tallyMain(scenario, 'attack')), 0);
  });
});
