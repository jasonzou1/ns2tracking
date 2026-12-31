/**
 * 这回合怎么打：步骤、预计效果、扛的手段和预计伤害。
 */
import { card, foldable, h } from './dom.js';

/** 技能图标的颜色和位置与游戏里一致，方便一眼找到。 */
const skillIcon = (iconType, text) => h('span', { className: `skill-icon icon-${iconType}` }, text);

function renderStep(step) {
  return h(
    'li',
    {},
    step.slot && skillIcon(step.iconType, String(step.slot)),
    h('strong', {}, step.name),
    step.actor && h('span', { className: 'actor' }, step.actor),
    step.gains.length > 0 && h('span', { className: 'gains' }, step.gains.join(' · ')),
    step.guessed && h('span', { className: 'guessed', title: '还没有实战记录，按说明文字估计' }, '估'),
  );
}

const renderSteps = (steps) => steps.length > 0 && h('ol', { className: 'steps' }, steps.map(renderStep));

function renderForecast(forecast) {
  if (forecast.length === 0) return null;
  return h(
    'table',
    { className: 'forecast' },
    h('thead', {}, h('tr', {}, ['条件', '还需', '预计'].map((title) => h('th', { scope: 'col' }, title)))),
    h(
      'tbody',
      {},
      forecast.map(({ label, need, expected, enough }) =>
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, label),
          h('td', {}, need),
          h('td', { className: enough ? 'good' : 'bad' }, expected),
        ),
      ),
    ),
  );
}

function renderMitigation({ skills, guards }) {
  if (skills.length + guards.length === 0) return null;
  return h(
    'div',
    { className: 'mitigation' },
    h('h3', {}, '承受攻击时可以用'),
    h(
      'ul',
      {},
      skills.map(({ actor, name, labels }) => h('li', {}, `${actor}「${name}」：${labels.join('、')}`)),
      guards.length > 0 && h('li', {}, `防御：${guards.join('、')}`),
    ),
  );
}

/** 照上面的打法，预计造成多少伤害、会不会打到下一条触发线。 */
export function renderOutlook(outlook) {
  if (!outlook) return null;
  const { damage, hpAfter, crossed } = outlook;
  return h(
    'div',
    { className: 'outlook' },
    h('p', {}, '预计造成 ', h('strong', {}, damage), ' 伤害', hpAfter !== null && `，敌人剩约 ${hpAfter}%`),
    crossed.map(({ percent, names, isDangerous }) =>
      h(
        'p',
        { className: isDangerous ? 'bad' : 'warn' },
        `会打到 HP ${percent}%，触发「${names.join('」「')}」。`,
        isDangerous && '到时候估计解不掉，可以先收着打，等技能转好再过线。',
      ),
    ),
  );
}

export function renderPlan({ plan, outlook }, actions) {
  const { alternative } = plan;
  return card(
    `plan ${plan.verdict}`,
    h('h2', { ariaLive: 'polite' }, plan.headline),
    h('p', { className: 'detail' }, plan.detail),
    renderSteps(plan.steps),
    renderForecast(plan.forecast),
    renderOutlook(outlook),
    plan.mitigation && renderMitigation(plan.mitigation),
    plan.notes.map((note) => h('p', { className: 'note' }, note)),
    alternative && foldable(actions, 'alternative', '还是想解的话', renderSteps(alternative.steps), renderForecast(alternative.forecast)),
  );
}
