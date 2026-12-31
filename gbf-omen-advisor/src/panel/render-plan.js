/**
 * 这回合怎么打：步骤、预计效果、扛的手段。
 */
import { card, foldable, h } from './dom.js';
import { renderOutlook } from './render-attack.js';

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
