/**
 * 这回合能打多少：现在按攻击会怎样、照方案打完会怎样，会不会打到下一条触发线。
 */
import { chanceOf } from './damage/simulate.js';
import { forecastDamage } from './damage/forecast.js';
import { describeMove, formatDamage } from './labels.js';
import { hpPercentOf } from './omen-book.js';
import { personOf } from './pictures.js';

/** 机会小于前者就不提，大于后者就当作一定会。 */
const NEGLIGIBLE = 0.05;
const ALMOST_SURE = 0.95;

/** 只按攻击、不用技能。`caOn` 为空时按现在的奥义开关。 */
export const justAttack = ({ caLocked }, caOn = !caLocked) => ({ keys: [], caOn });

/** 有好几个敌人时分不清打在谁身上，就不推算剩余 HP。 */
function onlyEnemy({ bosses }) {
  const enemies = bosses.filter(({ alive }) => alive);
  return enemies.length === 1 && enemies[0].hpMax > 0 ? enemies[0] : null;
}

/** 可能会打到的触发线。`ahead` 见 strategy.js 的 planAhead。 */
function viewCrossed(boss, outcomes, ahead) {
  return ahead
    .filter(({ trigger }) => trigger.type === 'hp')
    .map(({ trigger, omens }) => ({ percent: trigger.percents[0], omens }))
    .map((line) => ({ ...line, chance: chanceOf(outcomes, boss.hp - (boss.hpMax * line.percent) / 100) }))
    .filter(({ chance }) => chance >= NEGLIGIBLE)
    .map(({ percent, omens, chance }) => ({
      percent,
      chance: chance >= ALMOST_SURE ? null : Math.round(chance * 100),
      names: omens.map(({ guide, entry }) => guide?.zh ?? entry.name),
      isDangerous: omens.some(({ level, verdict }) => level === 'must' && verdict === 'impossible'),
    }));
}

/** 打倒敌人的机会：null 是没什么可能，100 是基本能打倒。 */
function chanceToWin(boss, outcomes) {
  const chance = chanceOf(outcomes, boss.hp);
  if (chance < NEGLIGIBLE) return null;
  return chance >= ALMOST_SURE ? 100 : Math.round(chance * 100);
}

/** 预计造成多少伤害、敌人剩多少 HP（只算自己打的）。 */
export function viewOutlook({ state }, forecast, ahead) {
  if (!forecast) return null;
  const { low, average, high, outcomes } = forecast;
  const [from, to] = [formatDamage(low), formatDamage(high)];
  const boss = onlyEnemy(state);
  const winChance = boss && chanceToWin(boss, outcomes);
  return {
    damage: formatDamage(average),
    range: from === to ? '' : `${from}～${to}`,
    hpAfter: boss && hpPercentOf({ ...boss, hp: boss.hp - average }),
    winChance,
    // 都能打倒了，过哪条线就不重要了。
    crossed: boss && winChance !== 100 ? viewCrossed(boss, outcomes, ahead) : [],
  };
}

const BASIS = { measured: ({ count }) => `实测 ${count} 次`, teammates: () => '参考队友', computed: () => '按武器盘算', guess: () => '粗估' };

/** 数字不太可靠时说明原因，只说最要紧的一条。 */
function describeDoubt(members) {
  if (members.some(({ basis }) => basis.kind === 'computed')) return '这队人还没有攻击记录，先按编队页上的武器盘算，没算增益和防御 DOWN。打过一回合就用实战的数字。';
  const namesOf = (test) => members.filter(({ basis }) => test(basis)).map(({ name, cas }) => `${name}的${cas > 0 ? '奥义' : '普攻'}`).join('、');
  const guessed = namesOf(({ kind }) => kind === 'guess');
  if (guessed) return `还没见过${guessed}，先按大概的水平估计，打过一次就准了。`;
  const borrowed = namesOf(({ kind }) => kind === 'teammates');
  if (borrowed) return `还没见过${borrowed}，先参考队友的水平。`;
  if (members.some(({ basis }) => basis.isOther)) return '武器盘换过了，有的记录是带着以前那套打的，再打一回合就准了。';
  return members.some(({ basis }) => !basis.isClose) ? '现在的增减益和记录里差得比较多，数字只供参考。' : '';
}

/**
 * 「现在按攻击」的预测。
 * @param {import('./solver.js').SolverContext} context
 * @param {import('./damage/forecast.js').Forecast|null} forecast 按现在的奥义开关攻击
 * @param {'open'|'shut'|'doubtful'} [access] 敌人打不打得进去，见 foe-guard.js
 */
export function viewAttack(context, forecast, ahead, access = 'open') {
  if (!forecast) return null;
  const { state } = context;
  const members = forecast.members.map((member) => ({ ...member, ...personOf(state.members[state.formation[member.pos]]) }));

  // 开关奥义会有区别时，把另一种打法也算出来。
  const plan = justAttack(state, state.caLocked);
  const other = forecastDamage(context, plan);
  const isDifferent = [forecast, other].some((result) => result.members.some(({ cas }) => cas > 0));
  return {
    ...viewOutlook(context, forecast, ahead),
    members: members.map(({ name, picture, damage, basis, ...move }) => ({
      name,
      picture,
      move: describeMove(move),
      damage: formatDamage(damage),
      basis: BASIS[basis.kind](basis),
    })),
    chain: forecast.chain > 0 ? formatDamage(forecast.chain) : '',
    after: forecast.after > 0 ? formatDamage(forecast.after) : '',
    doubt: access === 'shut' ? '敌人现在打不进去，这是按打得进去算的。' : describeDoubt(members),
    other: isDifferent ? { caOn: plan.caOn, ...viewOutlook(context, other, ahead) } : null,
  };
}
