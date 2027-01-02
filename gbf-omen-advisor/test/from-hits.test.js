/** 没读到武器盘时，按实战打出的数字估计队伍有多强。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculate, typicalHits } from '../src/core/damage/calculator.js';
import { rollOf, strikeDamage } from '../src/core/damage/formula.js';
import { estimateFromHits } from '../src/core/damage/from-hits.js';
import { composeSetups, editsFor } from '../src/core/damage/setup.js';
import { createRandom } from '../src/core/damage/simulate.js';
import { normalStrike } from '../src/core/damage/strikes.js';
import { createLearned } from '../src/core/learner.js';

const TYPICAL = { multiplier: 450, cap: 1_685_000 };
const member = (id, more = {}) => ({ id, name: id, power: 100, da: 7, ta: 3, charge: 0, ca: { potency: TYPICAL, basis: 'typical' }, skills: [], ...more });
const TEAM = ['leader', 'a', 'b', 'c'].map((id) => member(id));
/** 倒推时假定的条件，见 from-hits.js。 */
const CONDITIONS = { matchup: 'strong', defense: 20, defenseDown: 50, buffs: {}, turns: 5 };

/** 真正的强度已知时，实战里会看到的普攻。 @param {number[]} swings 每一轮打几下 */
function rounds({ raw, weapons = {}, swings = [3, 3, 3, 3, 3, 3] }) {
  const random = createRandom(7);
  return swings.map((count, i) => ({ owner: TEAM[i % 4].id, enemyId: '1', boss: [], self: [], values: Array.from({ length: count }, () => strikeDamage(normalStrike(raw, weapons), rollOf(random))) }));
}
const use = (book, owner, key, values) => ({ book, owner, key, enemyId: '1', boss: [], self: [], times: values.length, values });
const battle = (truth, uses = []) => ({ id: '1', party: 'p', normals: rounds(truth), uses });
const near = (value, wanted, share) => assert.ok(Math.abs(value / wanted - 1) <= share, `${Math.round(value)} 和 ${Math.round(wanted)} 差得太多`);

describe('从普攻倒推', () => {
  it('算出来的普攻和看到的一样：离上限远的、快到上限的、远远超过上限的', () => {
    for (const truth of [{ raw: 120_000 }, { raw: 350_000 }, { raw: 900_000 }, { raw: 2_000_000, weapons: { cap: 20, attackCap: 60, amplify: 10 } }]) {
      const guess = estimateFromHits(battle(truth), TEAM);
      const [{ hit }] = typicalHits({ attack: guess.attack, weapons: guess.weapons, members: TEAM }, CONDITIONS);
      near(hit, strikeDamage(normalStrike(truth.raw, truth.weapons ?? {})), 0.03);
      near(hit, guess.hit, 0.01);
    }
  });

  it('看得出离上限多远：几下之间差得多就是没到上限', () => {
    const reachOf = (truth) => {
      const { attack, weapons } = estimateFromHits(battle(truth), TEAM);
      return typicalHits({ attack, weapons, members: TEAM }, CONDITIONS)[0].hitReach;
    };
    assert.ok(reachOf({ raw: 1_500_000, weapons: { attackCap: 100 } }) > 1, '打满的');
    assert.ok(reachOf({ raw: 500_000, weapons: { attackCap: 100 } }) < 0.5, '上限提升很多，攻击力还不够的');
    assert.deepEqual(estimateFromHits(battle({ raw: 100_000 }), TEAM).weapons.attackCap, 0);
  });

  it('每轮都只打一下时看不出浮动，伤害小的照样不当作打满', () => {
    const swings = [1, 1, 1];
    assert.equal(estimateFromHits(battle({ raw: 200_000, swings }), TEAM).weapons.attackCap, 0);
    assert.ok(estimateFromHits(battle({ raw: 3_000_000, weapons: { attackCap: 100 }, swings }), TEAM).weapons.attackCap > 80);
  });

  it('连击率照实战里的次数，扣掉角色自己的', () => {
    const { da, ta } = estimateFromHits(battle({ raw: 200_000, swings: [3, 3, 3, 1, 2, 2, 1, 1, 3, 3] }), TEAM).weapons;
    assert.deepEqual([da, ta], [33, 47]);
    const always = estimateFromHits(battle({ raw: 200_000 }), TEAM).weapons;
    assert.deepEqual([always.da, always.ta], [0, 97]);
  });

  it('只看这支队伍的人；一轮普攻都没有就估计不了', () => {
    const { normals } = battle({ raw: 200_000 });
    const stranger = { ...normals[0], owner: 'guest', values: [9_000_000] };
    assert.equal(estimateFromHits({ normals: [stranger, ...normals], uses: [] }, TEAM).count, normals.length);
    assert.equal(estimateFromHits({ normals: [stranger], uses: [] }, TEAM), null);
    assert.equal(estimateFromHits({ normals: [], uses: [] }, TEAM), null);
  });
});

describe('奥义和技能', () => {
  const skill = (id) => ({ id, name: id, recastMax: 5, charge: { self: 0, party: 0 }, ta: null, instantCa: null, multiAttack: null, damage: 0, potency: { multiplier: 400, cap: 500_000, hits: 2 }, basis: 'library', found: null });
  const team = [member('leader', { skills: [skill('s1'), skill('s2')] }), ...TEAM.slice(1)];
  const PARTY = { id: 'p', name: '当前编队', place: '', at: 1, isPartial: true, estimate: { strong: 0, even: 0 }, effects: [], aura: { normal: 0, magna: 0 }, members: [{ id: 'leader', name: '主角' }, { id: 'a', name: 'a' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c' }] };
  const truth = { raw: 2_000_000, weapons: { attackCap: 100 } };
  const uses = [use('cas', 'a', 'a', [6_000_000]), use('cas', 'a', 'a', [8_000_000]), use('skills', 'leader', 's1', [1_500_000, 1_700_000])];

  it('打过的记平均，没打过的照打过的那些放大同样多', () => {
    const { cas, skills, weapons, attack } = estimateFromHits(battle(truth, uses), team);
    assert.deepEqual([cas, skills], [{ a: 7_000_000 }, { s1: 3_200_000 }]);
    const [leader, , other] = typicalHits({ attack, weapons, members: team }, CONDITIONS);
    near(other.caHit, 7_000_000, 0.02);
    near(leader.skillUses[1].damage, 3_200_000, 0.02);
  });

  it('一次奥义和技能都没打过时，当作和普攻一样超出上限那么多', () => {
    const { weapons } = estimateFromHits(battle(truth), team);
    assert.ok(weapons.attackCap > 0);
    assert.deepEqual([weapons.caAmplify, weapons.skillAmplify], [weapons.attackCap, weapons.attackCap]);
  });

  const compose = (edits = {}, more = {}) => composeSetups(PARTY, { ...editsFor(PARTY), ...edits }, { icons: {}, roster: {}, traits: {}, potencies: { cas: {}, skills: {} }, inferred: () => null, learned: createLearned(), battle: battle(truth, uses), ...more });

  it('没读到武器盘的队伍用估计的；打过的奥义直接用实战平均', () => {
    const { now, guessed, isSolved, isChanged } = compose();
    assert.ok(now.attack > 0 && guessed.count === 6 && !isSolved && !isChanged);
    assert.deepEqual([now.members[1].ca.basis, now.members[1].ca.damage, now.members[2].ca.basis], ['measured', 7_000_000, 'typical']);
    const { members } = calculate(now, CONDITIONS);
    assert.equal(members[1].caHit, 7_000_000);
    assert.ok(members[1].ca > 0 && members[1].attack > 0);
  });

  it('玩家自己填了倍率的，用玩家的', () => {
    const { now } = compose({}, { potencies: { cas: { a: { multiplier: 900 } }, skills: {} } });
    assert.deepEqual([now.members[1].ca.basis, now.members[1].ca.potency.multiplier], ['typed', 900]);
  });

  it('是别的队伍打的，或者还没打过，就没有攻击力', () => {
    for (const other of [null, { ...battle(truth), party: 'q' }]) assert.deepEqual([compose({}, { battle: other }).now.attack, compose({}, { battle: other }).guessed], [null, null]);
  });
});
