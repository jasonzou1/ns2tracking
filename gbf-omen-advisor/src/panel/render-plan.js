/**
 * 这回合怎么打：步骤、预计效果、扛的手段。
 */
import { card, foldable, h, table } from './dom.js';
import { crowd, gameImage, gameImages, skillIcon, WIDE } from './game-image.js';
import { renderOutlook } from './render-attack.js';

/** 谁做什么，动作一样的写在一起。 */
const renderMoves = (moves) => h('span', { className: 'gains moves' }, moves.map(({ label, people }) => h('span', {}, crowd(people), label)));

function renderStep(step, face) {
  return h(
    'li',
    {},
    face,
    step.slot ? skillIcon(step) : gameImage(step.picture, step.name, { className: 'art', sizes: WIDE }),
    h('strong', {}, step.name),
    step.times > 1 && h('span', { className: 'times' }, `用 ${step.times} 次`),
    step.actor && h('span', { className: 'actor' }, step.actor),
    step.guessed && h('span', { className: 'guessed', title: '还没有实战记录，按说明文字估计' }, '估'),
    step.gains.length > 0 && h('span', { className: 'gains' }, step.gains.join(' · ')),
    step.moves && renderMoves(step.moves),
  );
}

function renderSteps(steps) {
  if (steps.length === 0) return null;
  const skills = steps.filter(({ type }) => type === 'skill');
  const faces = gameImages(skills.map(({ actor, face }) => ({ name: actor, picture: face })));
  return h('ol', { className: 'steps' }, steps.map((step) => renderStep(step, faces[skills.indexOf(step)])));
}

function renderForecast(forecast) {
  if (forecast.length === 0) return null;
  const rows = forecast.map(({ label, need, expected, enough }) => [label, need, h('span', { className: enough ? 'good' : 'bad' }, expected)]);
  return table(['条件', '还需', '预计'], rows, { className: 'forecast' });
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
      skills.map(({ actor, face, name, picture, labels }) =>
        h('li', { className: 'named' }, gameImage(face, actor), gameImage(picture, name, { className: 'symbol' }), h('span', {}, `${actor}「${name}」：${labels.join('、')}`)),
      ),
      guards.length > 0 && h('li', { className: 'named' }, h('span', {}, '防御：', crowd(guards))),
    ),
  );
}

export function renderPlan({ plan, outlook }, actions) {
  const { alternative } = plan;
  return card(
    `plan ${plan.verdict}`,
    h('div', { className: 'verdict' }, h('h2', { ariaLive: 'polite' }, plan.headline), h('p', { className: 'detail' }, plan.detail)),
    renderSteps(plan.steps),
    renderForecast(plan.forecast),
    renderOutlook(outlook),
    plan.mitigation && renderMitigation(plan.mitigation),
    plan.notes.map((note) => h('p', { className: 'note' }, note)),
    alternative && foldable(actions, 'alternative', '还是想解的话', renderSteps(alternative.steps), renderForecast(alternative.forecast)),
  );
}
