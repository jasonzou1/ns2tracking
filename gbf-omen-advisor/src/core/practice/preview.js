/**
 * 编队时看的介绍：一个角色、一把武器、一个召唤石能做什么，以及整支队伍加起来是多少。
 */
import { BONUSES } from '../damage/bonuses.js';
import { ELEMENTS } from '../elements.js';
import { viewCa, viewEffects, viewPassives } from './contents.js';
import { describeMods } from './describe.js';
import { amongLabel } from './effects.js';
import { amountsFrom, auraKindOf, composeTeam, DEFAULT_SKILL_LEVEL, GRID_TRAIT } from './setup.js';
import { STATUS_BOOK } from './status-book.js';

/**
 * @typedef {import('./contents.js').Content & {label: string, name: string, note: string, type?: string, original?: string}} Section
 *   label 是「技能 1」「主加护」这样的，note 是间隔之类的补充，type 是技能的颜色
 */

const section = (label, name, content, { note = '', ...rest } = {}) => ({ label, name, note, lines: [], remarks: [], unknown: [], ...content, ...rest });

/* ---------- 角色 ---------- */

const recastNote = ({ recast, opening = 0, uses }) =>
  [recast > 0 ? `间隔 ${recast} 回合` : uses === undefined && '没有间隔', opening > 0 && `开场要等 ${opening} 回合`, uses !== undefined && `整场 ${uses} 次`].filter(Boolean).join('，');

function viewSkill(skill, index, statuses) {
  const { name, type, effects, states = [], choices = [], text = '' } = skill;
  const more = [...states.slice(1).map((state) => [`会变成`, state]), ...choices.map((choice) => ['可以选', choice])];
  return [
    section(`技能 ${index + 1}`, name, viewEffects(effects, statuses), { note: recastNote(skill), type, original: text }),
    ...more.map(([label, content]) => section(label, content.name, viewEffects(content.effects, statuses), { type, original: content.text })),
  ];
}

const viewCharacter = ({ ca, skills, ...rest }, statuses) => [
  ...skills.flatMap((skill, index) => viewSkill(skill, index, statuses)),
  section('奥义', ca.name, viewCa(ca, statuses)),
  ...viewPassives(rest, statuses).map(({ name, ...content }) => section('被动', name ?? '', content)),
];

/* ---------- 武器 ---------- */

const NO_AURA = { normal: 0, magna: 0 };
const AURA_NOTES = { normal: '受通常系加护增强', magna: '受方阵系加护增强' };
const whoGets = (among) => (among.includes('leader') ? '只对主角有效' : `只对${among.map(amongLabel).join('、')}的队员有效`);

/** 浑身、背水随 HP 变，写出满血和最强的时候。 */
function describeAmounts(skill, skillLevel) {
  const at = (hpPercent) => amountsFrom(skill, { aura: NO_AURA, hpPercent, skillLevel });
  const [full, low] = [at(100), at(1)];
  return [...new Set([...Object.keys(full), ...Object.keys(low)])].flatMap((key) => {
    const [high, least] = [full[key] ?? 0, low[key] ?? 0];
    const [text] = describeMods({ [key]: Math.max(high, least) });
    if (!text) return [];
    if (high === least) return text;
    return high > least ? `${text}（HP 满时，越低越弱）` : `${text}（HP 快没有时，越高越弱）`;
  });
}

function viewWeaponSkill(skill, index, skillLevel) {
  const { name = '', text = '', among, isMainOnly, isGuess } = skill;
  const lines = describeAmounts(skill, skillLevel);
  const note = [AURA_NOTES[auraKindOf(skill)], among?.length > 0 && whoGets(among), isMainOnly && '只在主手有效', isGuess && lines.length > 0 && '数值是估计的'].filter(Boolean).join('，');
  return section(`技能 ${index + 1}`, name, { lines, unknown: lines.length === 0 && text ? [text] : [] }, { note, original: text });
}

const viewWeapon = ({ skills, ca }, statuses, skillLevel) => [
  ...skills.map((skill, index) => viewWeaponSkill(skill, index, skillLevel)),
  ...(ca ? [section('主手奥义', ca.name, viewCa(ca, statuses))] : []),
];

/* ---------- 召唤石 ---------- */

const AURA_BOOSTS = { normal: '通常系武器技能的效果', magna: '方阵系武器技能的效果' };

const describeAura = ({ element, normal = 0, magna = 0, mods = {} }) => {
  const boosts = Object.entries({ normal, magna }).flatMap(([key, value]) => (value > 0 ? [`${AURA_BOOSTS[key]} +${value}%`] : []));
  return `${element === 'any' ? '全部' : ELEMENTS[element].label}属性：${[...boosts, ...describeMods(mods)].join('、')}`;
};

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
 * @param {{statuses?: Record<string, object>, skillLevel?: number}} [options]
 * @returns {Section[]}
 */
export function previewItem(kind, item, { statuses = {}, skillLevel = DEFAULT_SKILL_LEVEL } = {}) {
  const known = { ...STATUS_BOOK, ...item.statuses, ...statuses };
  if (kind === 'weapons') return viewWeapon(item, known, skillLevel);
  return kind === 'summons' ? viewSummon(item, known) : viewCharacter(item, known);
}

/* ---------- 整支队伍 ---------- */

const HALF = 50;
const amountText = (value, isFlat) => (isFlat ? value.toLocaleString('en-US') : `${Math.round(value * 10) / 10}%`);

/**
 * 每个人的攻击、HP，和主角吃到的加成合计。
 * @param {import('./setup.js').Team} team
 * @param {import('./setup.js').Catalog} catalog
 */
export function viewTeam(team, catalog) {
  const { units, element } = composeTeam(team, catalog);
  const [first] = units;
  const [full, half] = first ? [first.bonusesAt(100), first.bonusesAt(HALF)] : [{}, {}];
  const others = first?.traits?.find(({ name }) => name === GRID_TRAIT)?.mods ?? {};
  return {
    element,
    members: units.map(({ slot, name, element: own, attack, hp }) => ({ slot, name, element: own, attack, hp })),
    bonuses: [
      ...Object.entries(BONUSES).flatMap(([key, { label, limit, isFlat }]) => {
        const [value, low] = [full[key] ?? 0, half[key] ?? 0];
        if (value === 0 && low === 0) return [];
        return { key, label, text: amountText(value, isFlat), half: low === value ? null : amountText(low, isFlat), isMax: limit !== undefined && value >= limit };
      }),
      ...describeMods(others).map((text) => ({ key: text, label: text.slice(0, text.lastIndexOf(' ')), text: text.slice(text.lastIndexOf(' ') + 1), half: null, isMax: false })),
    ],
  };
}
