/**
 * 收尾：一个行动做完之后，推进预兆，再依次处理它引发的事情，直到没有新的事情为止。
 */
import { act, attackRound, castSkill } from './allies.js';
import { aimAt, hurtFoe, landCounter } from './deal.js';
import { takeLimit } from './events.js';
import { ally, bodyOf, foe, livingFoes, openFrame, pop, specOf } from './fight.js';
import { gainCharge } from './gauges.js';
import { credit, hasFailed } from './omens.js';
import { runEffects } from './run-effects.js';
import { dropShields } from './statuses.js';
import { holds } from './values.js';

/** 被动互相触发停不下来时，处理这么多件就算了。 */
const MAX_TASKS = 400;

const isUp = (fight, who) => bodyOf(fight, who).hp > 0;

const TASKS = {
  passive(fight, { unit, index }) {
    const who = ally(unit);
    const { name, when, limit, effects } = specOf(fight, who).passives[index];
    if (!isUp(fight, who) || !holds(fight, who, when) || !takeLimit(bodyOf(fight, who), index, limit)) return;
    openFrame(fight, 'passive', name, who);
    runEffects(fight, who, effects, { from: { kind: 'passive', name } });
  },
  rule(fight, { foe: enemy, index }) {
    const who = foe(enemy);
    const { when, unless, limit, effects } = specOf(fight, who).rules[index];
    if (!isUp(fight, who) || !holds(fight, who, when) || (unless !== undefined && !hasFailed(fight, enemy, { when }, unless))) return;
    if (takeLimit(bodyOf(fight, who), index, limit)) runEffects(fight, who, effects);
  },
  effects(fight, { by, title, effects }) {
    if (!isUp(fight, by)) return;
    openFrame(fight, 'rule', title, by);
    runEffects(fight, by, effects);
  },
  /** 追加的普攻，奥义槽满了也不放奥义。 */
  attack(fight, { unit }) {
    if (isUp(fight, ally(unit)) && livingFoes(fight).length > 0) attackRound(fight, unit);
  },
  act(fight, { unit }) {
    if (isUp(fight, ally(unit)) && livingFoes(fight).length > 0) act(fight, unit);
  },
  cast(fight, { unit, skill }) {
    if (isUp(fight, ally(unit))) castSkill(fight, unit, skill);
  },
  counter(fight, { unit, foe: enemy, multiplier, hits, gain }) {
    if (!isUp(fight, ally(unit)) || !isUp(fight, foe(enemy))) return;
    openFrame(fight, 'passive', '反击', ally(unit));
    landCounter(fight, aimAt(fight, unit, enemy), { multiplier, hits });
    if (gain > 0) gainCharge(fight, unit, gain * hits);
  },
  reflect(fight, { unit, foe: enemy, amount }) {
    if (!isUp(fight, foe(enemy))) return;
    openFrame(fight, 'passive', '反射', ally(unit));
    hurtFoe(fight, enemy, amount, { source: 'other', element: specOf(fight, ally(unit)).element, by: unit });
  },
};

export function settle(fight) {
  for (let done = 0; ; done += 1) {
    credit(fight);
    dropShields(fight);
    const task = fight.queue.shift();
    if (!task) return;
    if (done === MAX_TASKS) {
      pop(fight, null, { kind: 'note', text: '连锁触发太多次，剩下的不再处理' });
      fight.queue = [];
      return;
    }
    TASKS[task.do](fight, task);
  }
}
