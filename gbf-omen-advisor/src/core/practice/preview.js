/**
 * 编队时看的介绍：一个角色、一把武器、一个召唤石能做什么，以及整支队伍加起来是多少。
 */
import { BONUSES } from '../damage/bonuses.js';
import { formatCount } from '../labels.js';
import { measuresIn } from '../library/listed.js';
import { chargeNote, usageNotes, viewCa, viewEffects, viewPassives } from './contents.js';
import { AURAS, describeAura, describeGridSkill, describeSum } from './grid-text.js';
import { AUTO_LEVEL, levelOf } from './grid.js';
import { composeTeam } from './setup.js';
import { STATUS_BOOK } from './status-book.js';

/**
 * @typedef {import('./contents.js').Content & {label: string, name: string, note: string, type?: string, original?: string}} Section
 *   label 是「技能 1」「主加护」这样的，note 是间隔之类的补充，type 是技能的颜色
 */

const section = (label, name, content, { note = '', ...rest } = {}) => ({ label, name, note, lines: [], remarks: [], unknown: [], ...content, ...rest });

/* ---------- 角色 ---------- */

const recastNote = ({ recast, opening = 0, uses }, usage = []) =>
  [recast > 0 ? `间隔 ${recast} 回合` : uses === undefined && '没有间隔', opening > 0 && `开场要等 ${opening} 回合`, uses !== undefined && `整场 ${uses} 次`, ...usage].filter(Boolean).join('，');

function viewSkill(skill, index, statuses) {
  const { name, type, effects, states = [], choices = [], text = '' } = skill;
  const more = [...states.slice(1).map((state) => [`会变成`, state]), ...choices.map((choice) => ['可以选', choice])];
  return [
    section(`技能 ${index + 1}`, name, viewEffects(effects, statuses), { note: recastNote(skill, usageNotes(states[0] ?? skill, statuses)), type, original: text }),
    ...more.map(([label, content]) => section(label, content.name, viewEffects(content.effects, statuses), { note: usageNotes(content, statuses).join('，'), type, original: content.text })),
  ];
}

const viewCharacter = ({ ca, skills, ...rest }, statuses) => [
  ...skills.flatMap((skill, index) => viewSkill(skill, index, statuses)),
  section('奥义', ca.name, viewCa(ca, statuses), { note: chargeNote(rest, statuses) }),
  ...viewPassives(rest, statuses).map(({ name, ...content }) => section('被动', name ?? '', content)),
];

/* ---------- 武器 ---------- */

function viewWeapon({ element, skills, ca, ...weapon }, statuses, skillLevel) {
  const options = { element, statuses, level: levelOf(weapon, skillLevel) };
  return [
    ...skills.map((skill, index) => section(`技能 ${index + 1}`, skill.name, describeGridSkill(skill, options), { original: skill.text })),
    ...(ca ? [section('主手奥义', ca.name, viewCa(ca, statuses))] : []),
  ];
}

/* ---------- 召唤石 ---------- */

const viewSummon = ({ aura, subAura, call, unread = [] }, statuses) => [
  section('主加护', '', { lines: aura.map(describeAura), unknown: unread.flatMap(({ lines }) => lines) }),
  ...(subAura.length > 0 ? [section('副加护', '', { lines: subAura.map(describeAura) })] : []),
  section('召唤', call.name, viewEffects(call.effects, statuses), {
    note: call.recast === null ? '整场 1 次' : recastNote(call),
    original: call.text ?? '',
  }),
];

/**
 * @param {'characters'|'weapons'|'summons'} kind
 * @param {object} item 见 pack.js
 * @param {{statuses?: Record<string, object>, skillLevel?: number|'auto'}} [options]
 * @returns {Section[]}
 */
export function previewItem(kind, item, { statuses = {}, skillLevel = AUTO_LEVEL } = {}) {
  const known = { ...STATUS_BOOK, ...item.statuses, ...statuses };
  if (kind === 'weapons') return viewWeapon(item, known, skillLevel);
  return kind === 'summons' ? viewSummon(item, known) : viewCharacter(item, known);
}

const starsOf = (stage) => (stage > 5 ? `超越 ${stage - 5} 段` : `${stage}★`);

/** 从游戏里带进来的，实际练到了什么程度；自己从资料库里挑的按练满的算，是空的。 @param {'characters'|'weapons'|'summons'} kind @param {string} id */
export function describeMeasures(kind, id) {
  const { level, skillLevel, stage, attack, hp } = measuresIn(kind, id);
  return [level && `${level} 级`, skillLevel && `技能 ${skillLevel} 级`, stage !== undefined && starsOf(stage), attack !== undefined && `攻击力 ${formatCount(attack)}`, hp !== undefined && `HP ${formatCount(hp)}`].filter(Boolean).join('，');
}

/* ---------- 整支队伍 ---------- */

/** 合计随 HP 和回合变，除了刚开场的，再看半血时和打了很多回合之后。 */
const MOMENTS = { full: [100, 1], half: [50, 1], late: [100, 100] };

/** 一个队员吃到的各项加成，先写伤害公式里的。 */
function viewBonuses({ aura = {}, gridAt }) {
  const sums = Object.fromEntries(Object.entries(MOMENTS).map(([name, at]) => [name, gridAt(...at)]).map(([name, { bonuses, others }]) => [name, { ...bonuses, ...others }]));
  const keys = new Set([...Object.keys(BONUSES), ...Object.values(sums).flatMap(Object.keys)]);
  const rows = [...keys].flatMap((key) => {
    const [full, half, late] = Object.keys(MOMENTS).map((name) => sums[name][key] ?? 0);
    if ([full, half, late].every((value) => value === 0)) return [];
    const other = (value) => (value === full ? null : describeSum(key, value).text);
    return { key, ...describeSum(key, full), half: other(half), late: other(late), isMax: full >= (BONUSES[key]?.limit ?? Infinity) };
  });
  const lifts = Object.keys(AURAS).flatMap((kind) => (aura[kind] > 0 ? { key: `${kind}Aura`, ...describeSum(`${kind}Aura`, aura[kind]), half: null, late: null, isMax: false } : []));
  return [...lifts, ...rows];
}

/**
 * 每个人的攻击、HP，和主角吃到的加成合计。
 * @param {import('./setup.js').Team} team
 * @param {import('./setup.js').Catalog} catalog
 */
export function viewTeam(team, catalog) {
  const { units, element } = composeTeam(team, catalog);
  return {
    element,
    members: units.map(({ slot, name, element: own, attack, hp }) => ({ slot, name, element: own, attack, hp })),
    bonuses: units.length > 0 ? viewBonuses(units[0]) : [],
  };
}
