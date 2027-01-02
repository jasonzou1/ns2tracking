/**
 * 正在显示的预兆：是什么、不解掉会怎样、条件完成了多少。
 */
import { describeChoice } from '../core/labels.js';
import { MANUAL_CONDITIONS } from '../core/omen-parser.js';
import { card, foldable, h, levelPicker, withOriginal } from './dom.js';
import { crowd, withImages } from './game-image.js';

/* ---------- 解除条件 ---------- */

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
    'fieldset',
    { className: 'rule-form', dataset: { key: goal.key } },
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

/* ---------- 不解掉会受到的伤害 ---------- */

const OUTCOME_CLASSES = { safe: 'good', guard: 'warn', down: 'bad', unknown: 'muted' };

function renderThreat({ outcome, summary, basis, members }, id, actions) {
  const names = withImages(members);
  const table = () =>
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ['角色', 'HP', '不防御', '防御', '结果'].map((title) => h('th', { scope: 'col' }, title)))),
      h(
        'tbody',
        {},
        members.map((member, i) =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, names[i], member.shields.map((name) => h('span', { className: 'shield' }, name))),
            h('td', {}, member.hp),
            h('td', {}, member.damage),
            h('td', {}, member.guarded),
            h('td', { className: OUTCOME_CLASSES[member.outcome] }, member.label),
          ),
        ),
      ),
    );
  return h(
    'div',
    { className: 'threat' },
    h('p', { className: OUTCOME_CLASSES[outcome] }, summary),
    members.length > 0 && foldable(actions, `threat:${id}`, '每个人会受到多少', table(), h('p', { className: 'note' }, `${basis}。`)),
  );
}

/* ---------- 整张卡片 ---------- */

/** 打谁、打多少、附带什么，接着写成一段，省地方。 @param {[string, Node|string|null][]} items */
const renderFacts = (items) => {
  const known = items.filter(([, text]) => text);
  return known.length > 0 && h('dl', { className: 'run-in' }, known.map(([name, text]) => h('div', {}, h('dt', {}, name), ' ', h('dd', {}, text), ' ')));
};

export function renderOmen(omen, actions) {
  const setAny = (event) => actions.send({ type: 'setAnyMode', key: omen.key, value: event.target.checked });
  const name = omen.name || '（没有名字）';
  const isExplained = Boolean(omen.effect || omen.translation);
  return card(
    'omen',
    h(
      'div',
      { className: 'title' },
      h('h2', {}, h('span', { className: 'eyebrow' }, omen.boss ? `${omen.boss}的预兆 ` : '预兆 '), withOriginal(name, omen.original)),
      omen.level && levelPicker(omen.level, name, 'omen', actions),
    ),
    h('ul', { className: 'goals' }, omen.goals.map((goal) => renderGoal(goal, actions))),
    omen.goals.length > 1 &&
      h(
        'label',
        { className: 'any-mode' },
        h('input', { type: 'checkbox', defaultChecked: omen.mode === 'any', dataset: { focusKey: `any:${omen.key}` }, onchange: setAny }),
        '满足任意一条就行',
      ),
    omen.threat && renderThreat(omen.threat, omen.key, actions),
    renderFacts([['目标', omen.targets ? crowd(omen.targets) : '全体'], ['伤害', omen.hurt.join(' + ')], ['效果', omen.effect], ['说明', omen.translation], ['原文', isExplained ? null : omen.comment]]),
    omen.why && h('p', { className: 'why' }, omen.why),
    isExplained && omen.comment && foldable(actions, `comment:${omen.key}`, '说明原文', h('p', { className: 'muted', lang: 'ja' }, omen.comment)),
  );
}
