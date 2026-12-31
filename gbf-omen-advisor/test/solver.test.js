import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { createContribution } from '../src/core/contribution.js';
import { createLearned } from '../src/core/learner.js';
import { evaluateOmen } from '../src/core/progress.js';
import { CA_TOGGLE_COST, evaluatePlan, isSatisfied, solve, solveProblem } from '../src/core/solver.js';
import { abilities, member, omen, startResponse } from './fixtures.js';

const party = (charges) => ({
  param: ['剣士', '術士', '歌姫', '盾騎士'].map((name, i) => member(name, { recast: String(charges[i]), leader: i === 0 ? 1 : 0 })),
});

function solveFor(texts, { preferences = {}, learned = createLearned(), anyModes = {}, ...overrides } = {}) {
  const response = startResponse({ special_skill_indicate: [omen(texts)], ...overrides });
  const { state } = reduceBattle(null, { endpoint: 'start', request: null, response });
  const omens = state.omens.map((item) => evaluateOmen(item, { rules: {}, anyModes }));
  return solve({ state, learned, preferences }, omens);
}

const skillsOf = ({ plan }) => plan.keys.filter((key) => key.startsWith('skill:')).map((key) => key.slice(6)).sort();

describe('求解器', () => {
  it('光靠普攻就够时不用任何技能', () => {
    const solution = solveFor(['敵に4回ダメージを与える']);
    assert.equal(solution.verdict, 'safe');
    assert.deepEqual(solution.plan.keys, []);
  });

  it('命中次数：选最省的技能组合，普攻补足剩余', () => {
    const solution = solveFor(['敵に14回ダメージを与える']);
    assert.equal(solution.verdict, 'safe');
    assert.deepEqual(skillsOf(solution), ['102']);
    assert.ok(evaluatePlan(solution.safe, solution.plan).total[0] >= 14);
  });

  it('多个条件要同时满足', () => {
    const solution = solveFor(['敵に15回ダメージを与える', '敵の強化効果を1つ消去']);
    assert.equal(solution.verdict, 'safe');
    assert.ok(skillsOf(solution).includes('203'), '需要驱散');
  });

  it('切成「任一即可」后只做最便宜的那条', () => {
    const texts = ['敵に40回ダメージを与える', '敵の強化効果を1つ消去'];
    const anyModes = { '1|カタストロフィ': true };
    assert.deepEqual(skillsOf(solveFor(texts, { anyModes })), ['203']);
  });

  it('奥义次数：算上奥义槽和前面队友的 +10', () => {
    const solution = solveFor(['奥義を4回発動'], { player: party([100, 90, 80, 70]) });
    assert.equal(solution.verdict, 'safe');
    assert.deepEqual(solution.plan, { keys: [], caOn: true, cost: 0 });

    const boosted = solveFor(['奥義を4回発動'], { player: party([70, 60, 50, 40]) });
    assert.deepEqual(skillsOf(boosted), ['301'], '全队 +30% 之后刚好四连');
  });

  it('奥义开关关着时，需要奥义的方案会要求打开', () => {
    const solution = solveFor(['奥義を2回発動'], { player: party([100, 100, 0, 0]), special_skill_flag: 1 });
    assert.equal(solution.plan.caOn, true);
    assert.equal(solution.plan.cost, CA_TOGGLE_COST);
  });

  it('需要三连击时会关掉奥义，避免变成放奥义', () => {
    const texts = ['トリプルアタックを1回発動'];
    const solution = solveFor(texts, { player: party([100, 0, 0, 0]) });
    assert.equal(solution.plan.caOn, false);
    assert.deepEqual(skillsOf(solution), ['103']);
  });

  it('一回合最多召唤一次', () => {
    const solution = solveFor(['召喚を2回行う']);
    assert.equal(solution.verdict, 'impossible');
    assert.equal(solution.reach[0], 1);
  });

  it('「保留」的技能只在非用不可时才动用', () => {
    const texts = ['敵の強化効果を1つ消去'];
    assert.deepEqual(skillsOf(solveFor(texts, { preferences: { 203: 'avoid' } })), ['203']);
    const hits = solveFor(['敵に9回ダメージを与える'], { preferences: { 101: 'avoid' } });
    assert.deepEqual(skillsOf(hits), ['102']);
  });

  it('做不到时说明最多能到多少', () => {
    const solution = solveFor(['敵に200回ダメージを与える']);
    assert.equal(solution.verdict, 'impossible');
    assert.ok(solution.reach[0] > 20 && solution.reach[0] < 60, `reach = ${solution.reach[0]}`);
  });

  it('保守估计不够、平均够时标为不稳', () => {
    // 灼热可能 miss，只有一个技能能上。
    assert.equal(solveFor(['灼熱効果を付与']).verdict, 'risky');
  });

  it('驱散技能在敌人没有强化时用过，不会因此被当成不能驱散', () => {
    const learned = createLearned();
    learned.skills['203'] = { at: 1, samples: [createContribution()] };
    const solution = solveFor(['敵の強化効果を1つ消去'], { learned });
    assert.deepEqual([solution.verdict, skillsOf(solution)], ['safe', ['203']]);
  });

  it('没有条件的预兆无法解除，认不出的条件不硬猜', () => {
    assert.equal(solveFor([]).verdict, 'uncancellable');
    assert.equal(solveFor(['星の力を集める']).verdict, 'unknown');
  });

  it('防御中的角色不参与攻击', () => {
    const { param } = party([0, 0, 0, 0]);
    const guarding = param.map((raw) => ({ ...raw, is_guard_status: 1 }));
    const recasts = Object.fromEntries([101, 102, 103, 201, 202, 203, 301, 302, 401, 402].map((id) => [id, 9]));
    const solution = solveFor(['敵に1回ダメージを与える'], {
      player: { param: guarding },
      ability: abilities(recasts),
      summon_enable: 0,
    });
    assert.equal(solution.verdict, 'impossible');
  });
});

/* ---------- 与穷举对照 ---------- */

/** 可复现的伪随机数。 */
function randomizer(seed) {
  let value = seed;
  return (max) => {
    value = (Math.imul(value, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((value / 0x7fffffff) * max);
  };
}

function randomProblem(random) {
  const size = 1 + random(3);
  const vector = (max) => Array.from({ length: size }, () => random(max));
  const maybe = (options) => options[random(options.length)];
  const candidates = Array.from({ length: 3 + random(6) }, (_, i) => ({
    key: `c${i}`,
    type: random(4) === 0 ? 'summon' : 'skill',
    pos: random(4),
    cost: 0.5 + random(40) / 10,
    gain: random(4) === 0 ? vector(1) : vector(6),
    effect: {
      charge: { self: maybe([0, 0, 30]), party: maybe([0, 0, 0, 10]) },
      instantCa: maybe([null, null, null, 'self']),
      ta: maybe([null, null, null, 'self', 'party']),
      extraAttack: maybe([null, null, null, null, 'self', 'party']),
    },
  }));
  const members = Array.from({ length: 1 + random(4) }, (_, pos) => ({
    pos,
    charge: random(11) * 10,
    chargeMax: 100,
    caCost: 100,
    caAllowed: random(5) > 0,
    sureTa: random(6) === 0,
    attackGain: vector(3),
    taGain: vector(6),
    caGain: vector(5),
  }));
  const indexes = Array.from({ length: size }, (_, i) => i);
  const goals = size === 3 && random(2) ? [[0, 1], [2]] : indexes.map((i) => [i]);
  return {
    needs: indexes.map(() => 3 + random(16)),
    targets: [{ mode: maybe(['all', 'all', 'any']), goals }],
    candidates,
    members,
    chainGain: vector(4),
  };
}

function cheapestByBruteForce(problem, caOnNow) {
  let best = Infinity;
  for (let mask = 0; mask < 1 << problem.candidates.length; mask += 1) {
    const chosen = problem.candidates.filter((_, i) => mask & (1 << i));
    if (chosen.filter(({ type }) => type === 'summon').length > 1) continue;
    for (const caOn of [true, false]) {
      const cost = chosen.reduce((sum, candidate) => sum + candidate.cost, 0) + (caOn === caOnNow ? 0 : CA_TOGGLE_COST);
      const { total } = evaluatePlan(problem, { keys: chosen.map(({ key }) => key), caOn });
      if (cost < best && isSatisfied(problem, total)) best = cost;
    }
  }
  return best;
}

describe('求解器的最优性', () => {
  it('500 个随机小问题的结果与穷举一致', () => {
    const random = randomizer(20240601);
    let solvable = 0;
    for (let round = 0; round < 500; round += 1) {
      const problem = randomProblem(random);
      const caOnNow = random(2) === 0;
      const expected = cheapestByBruteForce(problem, caOnNow);
      const plan = solveProblem(problem, caOnNow);
      assert.ok(Math.abs((plan?.cost ?? Infinity) - expected) < 1e-6 || (!plan && expected === Infinity), `第 ${round} 题：${plan?.cost} ≠ ${expected}`);
      if (plan) {
        solvable += 1;
        assert.ok(isSatisfied(problem, evaluatePlan(problem, plan).total));
      }
    }
    assert.ok(solvable > 100, `有解的题太少：${solvable}`);
  });
});
