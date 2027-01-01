/**
 * 后面会来什么：接下来的预兆和要留的技能，以及这个敌人的全部技能对照。
 */
import { card, foldable, h, levelPicker, levelTag, withOriginal } from './dom.js';
import { gameImage } from './game-image.js';

/* ---------- 接下来的预兆 ---------- */

/** 要留着的技能、召唤石。 */
const renderKeep = (keep) =>
  h(
    'p',
    { className: 'keep' },
    '先留着：',
    keep.map(({ text, face, picture }, i) => [i > 0 && '、', h('span', { className: 'named' }, gameImage(face, text), gameImage(picture, text, { className: 'symbol' }), h('span', {}, text))]),
  );

/** 不能解除的没有重要程度，它的伤害一定会受到。 */
function renderUpcomingOmen({ names, level, needs, hurt, readiness, keep, spent, record }) {
  return h(
    'li',
    {},
    h(
      'div',
      { className: 'title' },
      h('div', {}, names.map(({ name, original }) => h('p', {}, h('strong', {}, withOriginal(name, original))))),
      level && levelTag(level),
    ),
    h('p', { className: 'needs' }, needs),
    hurt.length > 0 && h('p', { className: 'muted' }, `${level ? '不解除' : '伤害'}：${hurt.join(' + ')}`),
    keep.length > 0 && renderKeep(keep),
    spent.length > 0 && h('p', { className: 'muted' }, `这回合要用掉${spent.join('、')}，到时候可能还没转好`),
    readiness && h('p', { className: 'muted' }, readiness),
    record && h('p', { className: 'muted' }, `打过的记录：解除 ${record.cancelled} 次，失败 ${record.fired} 次`),
  );
}

export function renderUpcoming(upcoming) {
  if (upcoming.length === 0) return null;
  return card(
    'upcoming',
    h('h2', {}, '接下来的预兆'),
    upcoming.map(({ wait, trigger, boss, omens }) =>
      h(
        'section',
        { className: 'moment' },
        h('h3', {}, h('span', { className: 'wait' }, wait), [boss, trigger].filter(Boolean).join(' · ')),
        omens.length > 1 && h('p', { className: 'muted' }, '随机出现其中一个'),
        h('ul', {}, omens.map(renderUpcomingOmen)),
      ),
    ),
  );
}

/* ---------- 攻略 ---------- */

/** 一行一个技能，点开看详情。 */
function renderGuideOmen(omen, id, actions) {
  const title = h(
    'div',
    {},
    h('div', { className: 'title' }, h('strong', {}, withOriginal(omen.name, omen.original)), omen.level && levelTag(omen.level)),
    h('div', {}, `${omen.trigger} · ${omen.needs}`),
  );
  return h(
    'li',
    {},
    foldable(
      actions,
      `guide:${id}`,
      title,
      omen.level && levelPicker(omen.level, omen.name, id, actions),
      h(
        'dl',
        { className: 'facts' },
        omen.hurt.length > 0 && [h('dt', {}, '伤害'), h('dd', {}, omen.hurt.join(' + '))],
        omen.effect && [h('dt', {}, '效果'), h('dd', {}, omen.effect)],
      ),
      omen.why && h('p', { className: 'why' }, omen.why),
    ),
  );
}

export function renderGuide({ name, note, tips, omens }, actions) {
  return foldable(
    actions,
    `guide:${name}`,
    `攻略与技能对照：${name}`,
    note && h('p', { className: 'warn' }, note),
    tips.length > 0 && h('ul', { className: 'tips' }, tips.map((tip) => h('li', {}, tip))),
    h('ul', { className: 'guide' }, omens.map((omen, index) => renderGuideOmen(omen, `${name}:${index}`, actions))),
    h('p', { className: 'note' }, '整理自公开攻略，游戏调整后可能有出入。倍数以敌人的一次普攻为 1 倍。'),
  );
}
