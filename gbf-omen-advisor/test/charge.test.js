import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chargeFrom, chargeRate, keepGains, measureGains } from '../src/core/charge.js';
import { attack, bossTurn, chargeAttack } from './fixtures.js';

const recast = (pos, value) => ({ cmd: 'recast', to: 'player', pos, value });
const front = (...charges) => charges.map((charge) => ({ charge, chargeMax: 100 }));
const ratiosOf = (scenario, members) => measureGains(scenario, members).map(({ pos, ratio }) => [pos, Number(ratio.toFixed(2))]);

describe('奥义槽', () => {
  it('普攻一击 10%，二连 22%，三连 37%', () => assert.deepEqual([0, 1, 2, 3, 6].map(chargeFrom), [0, 10, 22, 37, 74]));

  it('普攻之后涨了多少，和平常的比', () => {
    assert.deepEqual(ratiosOf([attack(0, 3), recast(0, 56), attack(1, 1), recast(1, 30)], front(0, 20)), [[0, 1.51], [1, 1]]);
  });

  it('有人放了奥义，其他还没放过的涨 10%', () => {
    const scenario = [chargeAttack(0, 1), recast(0, 0), recast(1, 65), recast(2, 34), chargeAttack(1, 1), recast(1, 0), recast(0, 14), recast(2, 48)];
    assert.deepEqual(ratiosOf(scenario, front(100, 50, 20)), [[1, 1.5], [2, 1.4], [2, 1.4]], '放过的又涨了是别的效果给的，不算');
  });

  it('涨满了的、别的效果给的、连锁和敌人行动之后的都不算', () => {
    assert.deepEqual(ratiosOf([attack(0, 3), recast(0, 100)], front(80)), []);
    assert.deepEqual(ratiosOf([attack(0, 1), recast(0, 30), recast(0, 50)], front(20)), [[0, 1]], '只看出手之后的第一次');
    assert.deepEqual(ratiosOf([recast(0, 50), chargeAttack(1, 1), { cmd: 'chain_cutin' }, recast(0, 70)], front(20, 100)), []);
    assert.deepEqual(ratiosOf([attack(0, 1), bossTurn, recast(0, 33)], front(20)), []);
  });

  it('只留最近五次，取中位数；没有记录就当作平常的速度', () => {
    const gains = [9, 1.5, 1.5, 1.4, 3, 1.4].reduce(keepGains, []);
    assert.deepEqual([gains, chargeRate({ chargeGains: gains })], [[1.5, 1.5, 1.4, 3, 1.4], 1.5]);
    assert.deepEqual([chargeRate({ chargeGains: [] }), chargeRate({})], [1, 1]);
  });
});
