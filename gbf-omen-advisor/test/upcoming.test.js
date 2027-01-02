import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { reduceBattle } from '../src/core/battle-state.js';
import { describeNeed } from '../src/core/labels.js';
import { recordOmens } from '../src/core/omen-book.js';
import { conditionsOf } from '../src/core/guide.js';
import { omenLines, upcomingOmens } from '../src/core/upcoming.js';
import { after, atHp, atTurn, ctMax, debuffs, either, everyTurns, hits, special } from '../src/data/notation.js';
import { abilityResponse, bossTurn, guideWith, omen, startResponse } from './fixtures.js';
import { rawCt } from './session.js';

const HP_MAX = 1000;
const bossParam = (hp, extra) => ({ param: [{ ...startResponse().boss.param[0], hpmax: HP_MAX, hp: hp * 10, ...extra }] });

/** 从 `hp`% 开始的一场战斗；`omens` 是策略库里的条目，`shown` 是正在显示的预兆。 */
function battle({ hp = 100, turn = 1, ct = 0, omens = [], shown = [], sameDifficulty = true } = {}) {
  const response = startResponse({ turn, boss: bossParam(hp, rawCt(ct, 3)), special_skill_indicate: shown });
  const result = reduceBattle(null, { endpoint: 'start', request: null, response });
  const context = { state: result.state, book: {}, rules: {}, anyModes: {} };
  recordOmens(context.book, result, 1);
  const guide = guideWith(omens, HP_MAX);
  return {
    context,
    /** [{回合数, 时机, 名字}]，`loss` 是自己每回合打掉的百分比。 */
    next: (loss = 5) =>
      upcomingOmens(context, [{ guide, sameDifficulty }], loss).map(({ turns, trigger, omens: group }) => ({
        turns,
        trigger,
        names: group.map((item) => item.guide?.zh ?? item.entry.name),
        needs: group.map(({ variants }) => variants.map((variant) => conditionsOf(variant).map(describeNeed).join('+')).join('/')),
      })),
    advance(turn, scenario = [bossTurn], status = {}) {
      const step = reduceBattle(context.state, { endpoint: 'normal_attack_result', request: {}, response: abilityResponse(scenario, { turn, omens: [], ...status }) });
      recordOmens(context.book, step, turn);
      context.state = step.state;
    },
  };
}
const entry = (zh, when, cancel = [hits(30)], extra = {}) => ({ zh, when, cancel, ...extra });
const summary = (list) => list.map(({ turns, names }) => [turns, ...names]);
const hpHit = (percent) => ({ cmd: 'attack', from: 'player', pos: 0, damage: [[{ pos: 0, value: 1, hp: percent * 10 }]], total_attack_num: 1 });

describe('接下来的预兆', () => {
  it('按 HP 触发的，按掉血速度算几回合后到，只算下一条线', () => {
    const omens = [entry('A', atHp(90, 70, 50))];
    assert.deepEqual(battle({ hp: 100, omens }).next(5).map(({ turns, trigger }) => [turns, trigger.percents]), [[2, [90]]]);
    assert.deepEqual(battle({ hp: 90, omens }).next(5).map(({ turns, trigger }) => [turns, trigger.percents]), [[4, [70]]], '正好在线上时算过了');
    assert.deepEqual(battle({ hp: 50, omens }).next(5), []);
    assert.deepEqual(summary(battle({ hp: 100, omens }).next(null)), [[2, 'A']], '还不知道速度时按每回合 5%');
  });

  it('掉血速度也看最近几回合实际掉了多少，队友打的算在内', () => {
    const fight = battle({ hp: 100, turn: 1, omens: [entry('A', atHp(50))] });
    fight.advance(2, [hpHit(90), bossTurn]);
    assert.deepEqual(summary(fight.next(1)), [[4, 'A']]);
  });

  it('按 CT 触发的看还差几格，还要在对应的 HP 段里', () => {
    const omens = [entry('A', ctMax(100, 51)), entry('B', ctMax(50, 0))];
    assert.deepEqual(summary(battle({ hp: 100, ct: 1, omens }).next(5)), [[2, 'A'], [10, 'B']]);
    assert.deepEqual(summary(battle({ hp: 52, ct: 0, omens }).next(5)), [[3, 'B']], '等 CT 满时已经进了下一段');
    assert.deepEqual(summary(battle({ hp: 40, ct: 3, omens }).next(5)), [[1, 'B']]);
  });

  it('CT 预兆正在显示时，下一个要重新攒满', () => {
    const shown = [omen(['敵に30回ダメージを与える'], { special_skill_name: 'A' })];
    assert.deepEqual(summary(battle({ hp: 80, ct: 3, shown, omens: [entry('A', ctMax())] }).next(5)), [[4, 'A']], '下回合从 0 格开始');
  });

  it('没有 CT 的敌人不推算，每回合都满的下回合就来', () => {
    const at = (raw) => {
      const fight = battle({ omens: [entry('A', ctMax())] });
      Object.assign(fight.context.state.bosses[0], raw);
      return summary(fight.next(1));
    };
    assert.deepEqual([at({ ct: 0, ctMax: null }), at({ ct: 0, ctMax: 0 })], [[], [[1, 'A']]]);
  });

  it('每隔几回合的按回合数算，指定回合的只来一次', () => {
    const omens = [entry('每三回合', everyTurns(3)), entry('第一回合起', everyTurns(3, { offset: 1 })), entry('第五回合', atTurn(5))];
    assert.deepEqual(summary(battle({ turn: 1, omens }).next(1)), [[2, '每三回合'], [3, '第一回合起'], [4, '第五回合']]);
    assert.deepEqual(summary(battle({ turn: 5, omens }).next(1)), [[1, '每三回合'], [2, '第一回合起']]);
  });

  it('接在另一个后面的，等前一个来了再加一回合', () => {
    const omens = [entry('A', atHp(90)), entry('B', after('A')), entry('C', after('B'))];
    assert.deepEqual(summary(battle({ hp: 100, omens }).next(5)), [[2, 'A'], [3, 'B'], [4, 'C']]);
    const shown = [omen(['敵に30回ダメージを与える'], { special_skill_name: 'A', is_ct_max: false })];
    assert.deepEqual(summary(battle({ hp: 90.4, shown, omens }).next(5)), [[1, 'B'], [2, 'C']], 'HP 还差一点也算已经触发');
  });

  it('这回合刚解掉的也算，下一个照样接着来', () => {
    const shown = [omen(['敵に30回ダメージを与える'], { special_skill_name: 'A', is_ct_max: false })];
    const fight = battle({ hp: 90, turn: 4, shown, omens: [entry('A', atHp(90)), entry('B', after('A'))] });
    fight.advance(4, [{ cmd: 'special_skill_interrupt', pos: 0 }]);
    assert.deepEqual(summary(fight.next(5)), [[1, 'B']]);
  });

  it('解除过就不会再来的不列，只能靠特殊条件触发的也不列', () => {
    const omens = [entry('A', everyTurns(6), [hits(30)], { once: true }), entry('B', special('倒下 3 人时'))];
    const shown = [omen(['敵に30回ダメージを与える'], { special_skill_name: 'A', is_ct_max: false })];
    const fight = battle({ turn: 6, shown, omens });
    assert.deepEqual(summary(fight.next(1)), [[6, 'A']]);
    fight.advance(7, [{ cmd: 'special_skill_interrupt', pos: 0 }, bossTurn]);
    assert.deepEqual(fight.next(1), []);
  });

  it('同一时机的归成一组，条件会随机换的把几种都列上', () => {
    const omens = [entry('A', ctMax()), entry('B', ctMax(), either([hits(30)], [debuffs(5)]))];
    const [group] = battle({ omens }).next(1);
    assert.deepEqual([group.names, group.needs], [['A', 'B'], ['命中 30 次', '命中 30 次/弱体命中 5 次']]);
  });

  it('难度不同时不照搬攻略的时机，用自己打过的记录', () => {
    const shown = [omen(['敵に20回ダメージを与える'], { special_skill_name: 'A', is_ct_max: false })];
    const fight = battle({ hp: 73.2, shown, omens: [entry('A', atHp(90, 20)), entry('B', atHp(60))], sameDifficulty: false });
    assert.deepEqual(fight.next(5), [], '上次在 75% 附近，这次已经过了');
    fight.context.state = battle({ hp: 100 }).context.state;
    assert.deepEqual(fight.next(5).map(({ turns, trigger, names, needs }) => [turns, trigger.percents, names, needs]), [[5, [75], ['A'], ['命中 20 次']]]);
  });

  it('同一难度但实际条件和攻略不一样时，以见过的为准', () => {
    const shown = [omen(['敵に45回ダメージを与える'], { special_skill_name: 'A' })];
    assert.deepEqual(battle({ ct: 3, shown, omens: [entry('A', ctMax())] }).next(1)[0].needs, ['命中 45 次']);
  });
});

describe('会出预兆的 HP', () => {
  const linesOf = ({ context }, omens, sameDifficulty = true) => omenLines(context, context.state.bosses[0], { guide: guideWith(omens, HP_MAX), sameDifficulty });

  it('打过去的也算，从高到低，不重复；100% 和打死不算线', () => {
    const omens = [entry('A', atHp(70, 50)), entry('B', atHp(95, 50)), entry('C', atHp(100)), entry('D', ctMax())];
    assert.deepEqual(linesOf(battle({ hp: 30, omens }), omens), [95, 70, 50]);
  });

  it('攻略里没有、难度不一样时，看自己打过的记录；都没有就是空的', () => {
    const shown = [omen(['10 hits'], { is_ct_max: false })];
    assert.deepEqual(linesOf(battle({ hp: 48, shown }), [entry('A', atHp(70))], false), [50]);
    assert.deepEqual(linesOf(battle({ hp: 48, shown }), [entry('A', ctMax())]), [50]);
    assert.deepEqual(linesOf(battle({ hp: 48 }), []), []);
  });
});
