/**
 * 把 advisor.js 整理好的内容变成页面元素。
 */
import { describeChoice } from '../core/labels.js';
import { MANUAL_CONDITIONS } from '../core/omen-parser.js';

/** 创建元素。文字都作为文本节点插入，游戏文本里的标签不会被当成 HTML。 */
function h(tag, props, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

const card = (className, ...children) => h('section', { className: `card ${className}` }, ...children);

/** 折叠区，重新显示后保持原来的展开状态。 */
function foldable({ openSections }, id, title, ...children) {
  const ontoggle = (event) => openSections[event.target.open ? 'add' : 'delete'](id);
  return h('details', { open: openSections.has(id), ontoggle }, h('summary', {}, title), ...children);
}

/* ---------- 顶部：敌人状态 ---------- */

function renderHeader({ turn, bosses }) {
  return h(
    'header',
    {},
    h('p', { className: 'turn' }, `第 ${turn} 回合`),
    bosses.map(({ name, hpPercent, ct, ctMax }) =>
      h(
        'div',
        { className: 'boss' },
        h('h1', {}, name),
        h('span', { className: 'boss-hp' }, `HP ${hpPercent}%`),
        ctMax > 0 && h('span', { className: 'boss-ct', title: '蓄力' }, `CT ${ct}/${ctMax}`),
      ),
    ),
  );
}

function renderResolved(resolved) {
  return resolved.map(({ name, result }) =>
    h('p', { className: `resolved ${result}` }, `「${name}」${result === 'cancelled' ? '已解除' : '已发动'}`),
  );
}

/* ---------- 方案 ---------- */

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

function renderForecast(forecast) {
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
          h('td', { className: enough ? 'enough' : 'short' }, expected),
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

function renderPlan(plan) {
  return card(
    `plan ${plan.verdict}`,
    h('h2', { ariaLive: 'polite' }, plan.headline),
    h('p', { className: 'detail' }, plan.detail),
    plan.steps.length > 0 && h('ol', { className: 'steps' }, plan.steps.map(renderStep)),
    plan.forecast.length > 0 && renderForecast(plan.forecast),
    plan.mitigation && renderMitigation(plan.mitigation),
    plan.notes.map((note) => h('p', { className: 'note' }, note)),
  );
}

/* ---------- 预兆条件 ---------- */

/** 让玩家指定一条文字是什么意思，同样句式以后都按这个来。 */
function renderRuleForm(goal, { send }) {
  const setRule = (value) => send({ type: 'setRule', key: goal.key, value });
  const meaning = h(
    'select',
    {},
    MANUAL_CONDITIONS.map((condition, index) => h('option', { value: String(index) }, describeChoice(condition))),
  );
  const number = h(
    'select',
    {},
    goal.numbers.map((value, index) => h('option', { value: String(index) }, value.toLocaleString('zh-CN'))),
  );
  const save = () => setRule({ condition: MANUAL_CONDITIONS[Number(meaning.value)], numberIndex: Number(number.value) });
  return h(
    'div',
    { className: 'rule-form' },
    h('label', {}, '它要求的是', meaning),
    goal.numbers.length > 1 && h('label', {}, '目标数量', number),
    h(
      'div',
      { className: 'buttons' },
      h('button', { type: 'button', onclick: save }, '保存'),
      goal.manual && h('button', { type: 'button', onclick: () => setRule(null) }, '恢复自动识别'),
    ),
  );
}

function renderGoal(goal, actions) {
  return h(
    'li',
    { className: goal.met ? 'goal met' : 'goal' },
    h('p', { className: 'raw' }, goal.raw),
    goal.known
      ? goal.alternatives.map(({ label, progress, done, total }) =>
          h(
            'div',
            { className: 'progress' },
            h('progress', { value: progress, max: 1, ariaLabel: label }),
            h('span', {}, `${label} ${done} / ${total}`),
          ),
        )
      : h('p', { className: 'unknown' }, '没认出这个条件，请指定一次：'),
    goal.known
      ? foldable(actions, `rule:${goal.key}`, goal.manual ? '已手动指定' : '认错了？', renderRuleForm(goal, actions))
      : renderRuleForm(goal, actions),
  );
}

function renderOmen(omen, actions) {
  const setAny = (event) => actions.send({ type: 'setAnyMode', key: omen.key, value: event.target.checked });
  return card(
    'omen',
    h('p', { className: 'eyebrow' }, omen.boss ? `${omen.boss}的预兆` : '预兆'),
    h('h2', {}, omen.name || '（没有名字）'),
    omen.targets && h('p', { className: 'detail' }, `目标：${omen.targets}`),
    omen.comment && h('p', { className: 'detail' }, omen.comment),
    h('ul', { className: 'goals' }, omen.goals.map((goal) => renderGoal(goal, actions))),
    omen.goals.length > 1 &&
      h(
        'label',
        { className: 'any-mode' },
        h('input', { type: 'checkbox', checked: omen.mode === 'any', onchange: setAny }),
        '满足任意一条就行',
      ),
  );
}

/* ---------- 没有预兆的回合 ---------- */

function renderKeep({ verdict, keep }) {
  if (verdict === 'unknown') return '条件还没认出来';
  if (verdict === 'impossible') return '按现在的 CD，下次出现时估计解不掉';
  if (keep.length === 0) return '不用特意留技能';
  return `建议先留着：${keep.map(({ actor, name }) => `${actor}「${name}」`).join('、')}`;
}

function renderQuiet(known) {
  return card(
    'quiet',
    h('h2', {}, '现在没有预兆'),
    h(
      'p',
      { className: 'detail' },
      known.length > 0
        ? '正常输出就好。这个敌人出现过下面这些预兆，可以提前留好技能。'
        : '正常输出就好。遇到预兆后会记下来，下次再打时提前提醒你留技能。',
    ),
    h(
      'ul',
      { className: 'known' },
      known.map((omen) =>
        h(
          'li',
          {},
          h('strong', {}, omen.name),
          h('span', { className: 'seen' }, `HP ${omen.hpPercent}% 时出现 · 解除 ${omen.cancelled} 次，失败 ${omen.fired} 次`),
          h('span', { className: 'raw' }, omen.texts.join(' / ')),
          h('span', { className: 'keep' }, renderKeep(omen)),
        ),
      ),
    ),
  );
}

/* ---------- 技能一览 ---------- */

function preferenceButton(skill, value, label, title, { send }) {
  const isOn = skill.preference === value;
  const onclick = () => send({ type: 'setPreference', key: skill.id, value: isOn ? null : value });
  return h('button', { type: 'button', ariaPressed: String(isOn), title, onclick }, label);
}

function renderSkill(skill, actions) {
  const status = skill.ready ? '可用' : skill.recast > 0 ? `CD ${skill.recast}` : '不可用';
  const basis = skill.observed > 0 ? `实测 ${skill.observed} 次` : '按说明估计';
  return h(
    'li',
    { className: skill.ready ? 'skill' : 'skill off' },
    h('span', { className: `skill-mark icon-${skill.iconType}` }),
    h(
      'div',
      { className: 'skill-text' },
      h('strong', {}, skill.name),
      h('span', {}, [status, ...skill.effects, basis].join(' · ')),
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
        h('p', { className: 'detail' }, '刷新游戏页面通常可以恢复。如果反复出现，请在下面下载诊断文件反馈。'),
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
    view.plan ? renderPlan(view.plan) : renderQuiet(view.known),
    ...view.omens.map((omen) => renderOmen(omen, actions)),
    renderParty(view.party, actions),
  ];
}
