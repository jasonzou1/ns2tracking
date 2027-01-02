/**
 * 战斗画面的下半部分：FC、奥义开关、防御、药水、攻击，四名队员和他们的技能，召唤石和后备。
 */
import { formatCount } from '../../core/labels.js';
import { h } from '../../panel/dom.js';
import { button, toggle } from '../../panel/pages/parts.js';
import { contentLines, elementBadge, face, gauge, sectionList, statusChips } from '../parts.js';
import { withTip } from '../tooltip.js';

/** 队员那一栏放得下几个状态。 */
const MOST_STATUSES = 6;

/** 同一个操作，不管给谁用、选哪种效果，都是同一个按钮。 */
export const buttonKey = ({ type, unit, skill, index, kind }) => [type, unit, skill, index, kind].filter((part) => part !== undefined).join(':');

/**
 * 技能、召唤、药水的按钮。用不了的时候变灰，停在上面能看到原因。
 * @param {{command: object, name: string, reason: string|null}} action
 */
function actionButton(ui, action, { className, dataset, tip }, ...children) {
  const { command, name, reason } = action;
  const key = buttonKey(command);
  const element = h('button', { type: 'button', className, ariaDisabled: String(Boolean(reason)), dataset: { ...dataset, focusKey: key }, onclick: () => !reason && ui.request(action) }, ...children);
  ui.buttons.set(key, element);
  return withTip(element, () => [h('h3', {}, name), reason && h('p', { className: 'unknown' }, reason), ...tip()]);
}

/* ---------- 攻击那一排 ---------- */

const POTIONS = { green: { name: '绿药水', what: '一名队员回复一半 HP' }, blue: { name: '蓝药水', what: '全队回复 35% HP' } };

export function actions(ui, view) {
  const { front, potions, chainGauge, chainGaugeMax, fatalChainReason, caOn, attackReason } = view;
  const standing = front.filter((unit) => unit && !unit.isDown);
  const isGuarding = standing.length > 0 && standing.every((unit) => unit.isGuarding);
  const guardReason = standing[0]?.guardReason;
  return h(
    'div',
    { className: 'actions' },
    actionButton(ui, { command: { type: 'fatalChain' }, name: 'FC', reason: fatalChainReason, targets: null }, { className: 'chain', tip: () => [`固定造成大量伤害，之后敌人受到的伤害还会增加。放奥义时攒，用一次花掉 100%；这个队伍最多攒到 ${chainGaugeMax}%。`] }, 'FC ', h('b', {}, `${chainGauge}%`)),
    toggle(caOn ? '奥义 开' : '奥义 关', 'ca-on', caOn, () => ui.run({ type: 'caOn', on: !caOn }), { title: '关掉之后，奥义槽满了也只普攻' }),
    toggle('全员防御', 'guard-all', isGuarding, () => ui.run({ type: 'guard', unit: null, on: !isGuarding }), { disabled: Boolean(guardReason) && !isGuarding, title: guardReason ?? '这回合不攻击，受到的伤害大幅减少' }),
    potions.map(({ kind, left, reason }) =>
      actionButton(
        ui,
        { command: { type: 'potion', kind }, name: POTIONS[kind].name, reason, targets: kind === 'green' ? standing.map(({ index }) => index) : null },
        { className: 'potion', dataset: { kind }, tip: () => [POTIONS[kind].what] },
        `${POTIONS[kind].name} ×${left}`,
      ),
    ),
    button('攻击', 'attack', () => ui.run({ type: 'attack' }), { className: 'strong big', disabled: Boolean(attackReason) }),
  );
}

/* ---------- 队员 ---------- */

function skillButton(app, ui, faces, unit, skill, index) {
  const { name, type, recast, recastMax, usesLeft, usage, choices } = skill;
  const icon = faces.skill(unit.id, index);
  const tip = () => [
    h('p', { className: 'muted' }, [recastMax > 0 ? `间隔 ${recastMax} 回合` : '没有间隔', usesLeft !== null && `还能用 ${usesLeft} 次`, ...usage].filter(Boolean).join('，')),
    contentLines(skill),
    choices.length > 0 && [h('p', { className: 'muted' }, '用的时候选一种：'), sectionList(choices.map((choice, i) => ({ ...choice, label: String(i + 1) })))],
  ];
  return actionButton(
    ui,
    skill,
    { className: 'skill', dataset: { type }, tip },
    icon && app.pictures.show(icon, h('img', { alt: '' })),
    h('span', { className: 'skill-name' }, name),
    recast > 0 ? h('b', { className: 'recast' }, recast) : usesLeft !== null && h('small', {}, `×${usesLeft}`),
  );
}

/** 从游戏带进来、资料库里又没有的人，技能要在游戏里见过才知道。 */
const unknownSkills = (isLeader) =>
  withTip(h('p', { className: 'muted' }, '还不知道有哪些技能'), () => [isLeader ? '在游戏里打开一次换主角技能的页面，或者打一场，再开始战斗就有了。' : '在游戏里点开一次 TA 的详细页，再开始战斗就有了。']);

/** 立绘上面停留时看到的：奥义和被动。 */
const about = ({ name, ca, passives }) => [h('h3', {}, name), sectionList([{ label: '奥义', note: '', ...ca }, ...passives.map((passive) => ({ label: '被动', note: '', ...passive }))])];

const chargeText = (value) => `${Math.floor(value)}%`;

function member(app, ui, faces, unit, parts) {
  if (!unit) return h('div', { className: 'member vacant' });
  const { index, id, name, element, leader, hpMax, chargeMax, isDown, isGuarding, guardReason, statuses, skills } = unit;
  const hp = gauge('hp', `${name}的 HP`, hpMax, formatCount);
  const charge = gauge('charge', `${name}的奥义槽`, chargeMax, chargeText);
  hp.set(unit.hp);
  charge.set(unit.charge);
  const pops = h('div', { className: 'pops' });
  const canPick = ui.picking?.targets.includes(index);
  const root = h(
    'section',
    { className: ['member', isDown && 'down', isGuarding && 'guarding', ui.picking && !canPick && 'dimmed'].filter(Boolean).join(' '), ariaLabel: name },
    h(
      'div',
      { className: 'portrait' },
      withTip(h('div', { className: 'figure' }, face(app, faces.of('characters', id), name, element)), () => about(unit)),
      h('div', { className: 'vitals' }, h('p', { className: 'member-name' }, elementBadge(element), ' ', name), hp.element, charge.element),
      pops,
    ),
    h('div', { className: 'states' }, statusChips(app, faces, statuses, MOST_STATUSES)),
    h('div', { className: 'skills' }, skills.length > 0 ? skills.map((skill, i) => skillButton(app, ui, faces, unit, skill, i)) : unknownSkills(leader)),
    !isDown && toggle('防御', `guard:${index}`, isGuarding, () => ui.run({ type: 'guard', unit: index, on: !isGuarding }), { className: 'guard', disabled: Boolean(guardReason) && !isGuarding, title: guardReason ?? '这回合不攻击，受到的伤害大幅减少' }),
    canPick && button(`给${name}`, `pick:${index}`, () => ui.pick(index), { className: 'pick' }),
  );
  parts.units.set(index, { name, root, pops, hp, charge });
  return root;
}

/** 选给谁用的时候，提醒正在选什么。 */
const picking = (ui) => ui.picking && h('p', { className: 'picking', role: 'status' }, `「${ui.picking.name}」给谁用？点一名队员。`, button('取消', 'pick-cancel', ui.cancelPick));

export const party = (app, ui, { front }, parts) => {
  const faces = app.faces();
  return h('div', { className: 'party' }, picking(ui), h('div', { className: 'members-row' }, front.map((unit) => member(app, ui, faces, unit, parts))));
};

/* ---------- 召唤石、后备 ---------- */

function summonButton(app, ui, faces, summon) {
  const { id, name, element, recast, isSpent } = summon;
  return actionButton(
    ui,
    summon,
    { className: 'call', tip: () => [contentLines(summon)] },
    face(app, faces.of('summons', id), name, element),
    h('span', { className: 'slot-name' }, name),
    isSpent ? h('b', { className: 'recast' }, '已用') : recast > 0 && h('b', { className: 'recast' }, recast),
  );
}

const reserve = (app, faces, unit) =>
  withTip(
    h('div', { className: `reserve ${unit.isDown ? 'down' : ''}` }, face(app, faces.of('characters', unit.id), unit.name, unit.element), h('span', { className: 'slot-name' }, unit.name), h('small', {}, unit.isDown ? '倒下' : `HP ${Math.ceil(unit.percent)}%`)),
    () => about(unit),
  );

export function bench(app, ui, { summons, back }) {
  const faces = app.faces();
  return h(
    'div',
    { className: 'below' },
    summons.length > 0 && h('section', {}, h('h3', {}, '召唤'), h('div', { className: 'calls' }, summons.map((summon) => summonButton(app, ui, faces, summon)))),
    back.length > 0 && h('section', {}, h('h3', {}, '后备'), h('div', { className: 'reserves' }, back.map((unit) => reserve(app, faces, unit)))),
  );
}
