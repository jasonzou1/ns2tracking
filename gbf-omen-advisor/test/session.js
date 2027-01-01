/** 和后台一样的流水线：每一步之后返回面板看到的内容。 */
import assert from 'node:assert/strict';
import { buildView } from '../src/core/advisor.js';
import { reduceBattle } from '../src/core/battle-state.js';
import { createLearned, learn } from '../src/core/learner.js';
import { recordOmens } from '../src/core/omen-book.js';
import { abilityResponse, omen, startResponse } from './fixtures.js';

export function createSession(settings = {}) {
  const context = {
    state: null,
    learned: createLearned(),
    book: {},
    rules: {},
    anyModes: {},
    preferences: {},
    priorities: {},
    ...settings,
  };
  let now = 0;
  const step = (endpoint, request, response) => {
    now += 1;
    const result = reduceBattle(context.state, { endpoint, request, response }, context.statusNames);
    if (result.outcome) learn(context.learned, result.outcome, now);
    if (result.state) recordOmens(context.book, result, now);
    context.state = result.state;
    const view = buildView(context);
    assert.deepEqual(JSON.parse(JSON.stringify(view)), view, '面板内容必须能存进 storage');
    return view;
  };
  return {
    context,
    start: (texts, overrides) =>
      step('start', null, startResponse({ special_skill_indicate: texts ? [omen(texts)] : [], ...overrides })),
    skill: (id, scenario, status) => step('ability_result', { ability_id: String(id) }, abilityResponse(scenario, status)),
    attack: (scenario, status) => step('normal_attack_result', {}, abilityResponse(scenario, status)),
  };
}

/** 接口里的 CT 是倒着数的：一共 `ctMax` 格，亮了 `ct` 格。 */
export const rawCt = (ct, ctMax) => ({ recast: String(ctMax + 1 - ct), recastmax: String(ctMax + 1) });

/** 换成指定的敌人；hp 是百分比。 */
export function bossWith({ names, hpMax, hp = 100, ct = 0, ctMax = 3, enemyId = names[0] }) {
  const { boss } = startResponse();
  const [ja, en = ja] = names;
  const param = { ...boss.param[0], name: { ja, en }, enemy_id: enemyId, hpmax: hpMax, hp: (hpMax * hp) / 100, ...rawCt(ct, ctMax) };
  return { boss: { ...boss, param: [param] } };
}
