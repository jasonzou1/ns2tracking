/**
 * 把 advisor.js 整理好的内容变成页面元素。
 */
import { card, foldable, h, withOriginal } from './dom.js';
import { renderGuide, renderUpcoming } from './render-ahead.js';
import { renderAttack } from './render-attack.js';
import { renderOmen } from './render-omen.js';
import { renderPlan } from './render-plan.js';

/* ---------- 顶部：敌人状态 ---------- */

function renderHeader({ turn, bosses }) {
  return h(
    'header',
    {},
    h('p', { className: 'turn' }, `第 ${turn} 回合`),
    bosses.map(({ name, original, hpPercent, ct, ctMax }) =>
      h(
        'div',
        { className: 'boss' },
        h('h1', {}, withOriginal(name, original)),
        h('span', { className: 'boss-hp' }, `HP ${hpPercent}%`),
        ctMax > 0 && h('span', { className: ct === ctMax ? 'boss-ct full' : 'boss-ct', title: '蓄力，满了这回合就放特殊技' }, `CT ${ct}/${ctMax}`),
      ),
    ),
  );
}

function renderResolved(resolved) {
  return resolved.map(({ name, result }) =>
    h('p', { className: `resolved ${result === 'cancelled' ? 'good' : 'bad'}` }, `「${name}」${result === 'cancelled' ? '已解除' : '已发动'}`),
  );
}

/* ---------- 没有预兆的回合 ---------- */

function renderQuiet({ upcoming, danger }) {
  const advice = danger ? '先处理上面的危险，再正常输出' : '正常输出就好';
  return card(
    'quiet',
    h('h2', {}, '现在没有预兆'),
    h(
      'p',
      { className: 'detail' },
      upcoming.length > 0 ? `${advice}，下面写了要留的技能先别用。` : `${advice}。遇到预兆后会记下来，下次再打时提前提醒你留技能。`,
    ),
  );
}

/** 敌人照常攻击就可能打倒人时的提醒。 */
const renderDanger = ({ summary, basis }) =>
  card(
    'danger',
    h('h2', {}, summary),
    h('p', { className: 'detail' }, '可以让他防御、先回血，或者用无敌、减伤、援护。'),
    h('p', { className: 'muted' }, `${basis}。`),
  );

/* ---------- 技能一览 ---------- */

function preferenceButton(skill, value, label, title, { send }) {
  const isOn = skill.preference === value;
  const onclick = () => send({ type: 'setPreference', key: skill.id, value: isOn ? null : value });
  return h('button', { type: 'button', ariaPressed: String(isOn), title, onclick, dataset: { focusKey: `${value}:${skill.id}` } }, label);
}

function renderSkill(skill, actions) {
  const status = skill.ready ? '可用' : skill.recast > 0 ? `CD ${skill.recast}` : '不可用';
  const basis = skill.observed > 0 ? `实测 ${skill.observed} 次` : '按说明估计';
  const damage = skill.damage && `平均伤害 ${skill.damage}`;
  return h(
    'li',
    { className: skill.ready ? 'skill' : 'skill off' },
    h('span', { className: `skill-mark icon-${skill.iconType}` }),
    h(
      'div',
      { className: 'skill-text' },
      h('strong', {}, skill.name),
      h('span', {}, [status, ...skill.effects, damage, basis].filter(Boolean).join(' · ')),
    ),
    preferenceButton(skill, 'avoid', '保留', '除非没别的办法，否则不建议用它', actions),
    preferenceButton(skill, 'prefer', '优先', '效果差不多时先用它', actions),
  );
}

function renderParty(party, actions) {
  return foldable(
    actions,
    'party',
    '技能一览与偏好',
    party.map(({ name, skills }) =>
      h('div', { className: 'member' }, h('h3', {}, name), h('ul', {}, skills.map((skill) => renderSkill(skill, actions)))),
    ),
  );
}

/* ---------- 入口 ---------- */

/** @returns {Node[]} */
export function renderView(view, actions) {
  if (view.phase === 'waiting') {
    return [
      card(
        'quiet',
        h('h2', {}, '等待战斗数据'),
        h('p', { className: 'detail' }, '进入战斗后这里会自动显示。已经在战斗里的话，刷新一下游戏页面。'),
      ),
    ];
  }
  if (view.phase === 'error') {
    return [
      card(
        'plan impossible',
        h('h2', {}, '处理战斗数据时出错了'),
        h('p', { className: 'detail' }, '刷新游戏页面通常可以恢复。如果反复出现，请在「设置」里下载诊断文件反馈。'),
        h('pre', {}, view.message),
      ),
    ];
  }
  if (view.phase === 'ended') {
    return [
      renderHeader(view),
      ...renderResolved(view.resolved),
      card('quiet', h('h2', {}, '战斗已结束'), h('p', { className: 'detail' }, '下一场战斗开始后，这里会自动更新。')),
    ];
  }
  return [
    renderHeader(view),
    ...renderResolved(view.resolved),
    view.danger && renderDanger(view.danger),
    view.plan ? renderPlan(view, actions) : renderQuiet(view),
    renderAttack(view.attack, actions),
    ...view.omens.map((omen) => renderOmen(omen, actions)),
    renderUpcoming(view.upcoming),
    ...view.guides.map((guide) => renderGuide(guide, actions)),
    renderParty(view.party, actions),
  ].filter(Boolean);
}
