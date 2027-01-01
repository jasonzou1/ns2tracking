/**
 * 武器技能和加护的说明：给谁、给多少、什么时候才有。数值都是加护加强之前的。
 */
import { amountsOf } from '../damage/weapon-skills.js';
import { ELEMENTS } from '../elements.js';
import { viewPassives } from './contents.js';
import { describeMods, modKind } from './describe.js';
import { amongLabel, WEAPON_KINDS } from './effects.js';

const commas = (value) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });

/** 三系武器技能，加护加强的就是它们。 */
export const AURAS = { normal: '通常系', magna: '方阵系', odious: '禁祸系' };

/** 不是数值变化的几项，见 grid.js 的 MOMENTS；加强加护的也在这里。 */
const SPECIAL = {
  startShield: { label: '开场的护盾', unit: '', tell: (amount) => `开场得到 ${amount} 的护盾` },
  startLoss: { label: '开场失去的 HP', unit: '%', tell: (amount) => `开场失去最大 HP 的 ${amount}（连后备一起）` },
  turnLoss: { label: '每回合失去的 HP', unit: '%', tell: (amount) => `每回合结束时失去最大 HP 的 ${amount}` },
  ...Object.fromEntries(Object.entries(AURAS).map(([kind, label]) => [`${kind}Aura`, { label: `${label}武器技能的效果`, unit: '%' }])),
};

/** 合计里的一项：叫什么、多少。 @param {string} key @param {number} value */
export function describeSum(key, value) {
  const { label, unit } = SPECIAL[key] ?? modKind(key);
  return { label, text: `${value < 0 ? '-' : ''}${commas(Math.abs(value))}${unit}` };
}
const strengthOf = (key, value) => describeSum(key, value).text;
function describeAmount(key, value) {
  const { label, text } = describeSum(key, value);
  return SPECIAL[key]?.tell?.(text) ?? `${label} ${value < 0 ? '' : '+'}${text}`;
}

/* ---------- 一项加成 ---------- */

/** 按把数叠加的，数的是哪一种武器。 */
const COUNTED = { magna: '同属性的方阵武器', odious: '同属性的禁祸武器', militis: 'Militis 武器', epic: 'Epic 武器' };
const NO_AURA = { normal: 0, magna: 0, odious: 0 };
const HIGH_AURA = { ...NO_AURA, normal: 300 };

/** 一项加成：写成多少，以及它随什么变。 @param {import('../damage/weapon-skills.js').Gain} gain @returns {{text: string, note: string}} */
function describeGain(gain, level) {
  const { key, curve, byHp, perHp, perTurn, per, count, most, until, boosted, single } = gain;
  const at = (moment) => amountsOf({ aura: null, gains: [gain] }, { level, hpPercent: 100, aura: NO_AURA, ...moment })[key];
  const upTo = (value) => value !== undefined && `最多 ${strengthOf(key, value)}`;
  const written = (value, ...notes) => ({ text: value === 0 ? '' : describeAmount(key, value), note: [...notes, until !== undefined && `前 ${until} 回合`, single && '几个只算最高的'].filter(Boolean).join('，') });

  if (curve || byHp) {
    const [full, low] = [at({ hpPercent: 100 }), at({ hpPercent: 1 })];
    const least = Math.min(full, low);
    const floor = least > 0 && `最少 ${strengthOf(key, least)}`;
    return full > low ? written(full, 'HP 满时，越低越弱', floor) : written(low, 'HP 快没有时，越高越弱', floor);
  }
  if (perHp) return written(most, `最大 HP 有 ${commas(Math.ceil((most / perHp) * 100))} 时，越少越弱`);
  if (perTurn) return written(at({ turn: 2 }), '每过一回合', upTo(most), Number.isFinite(perTurn) && `最多 ${perTurn} 回合`);
  if (per) return written(at({ grid: [{ id: '', kind: per, series: [per] }] }), `盘里每有一把${COUNTED[per] ?? WEAPON_KINDS[per]}`, count && `最多算 ${count} 把`, upTo(most));
  return written(at({}), boosted !== undefined && `加护 280% 以上时 ${strengthOf(key, at({ aura: HIGH_AURA }))}`);
}

/* ---------- 一个技能 ---------- */

const NEEDS = {
  same: (value) => `盘里同一种武器有 ${value} 把以上时`,
  copies: (value) => `盘里同一把武器有 ${value} 把以上时`,
  types: (value) => `生效的武器技能有 ${value} 种以上时`,
  boost: (value) => `有一系的加护达到 ${value}% 以上时`,
};

/** 一部分加成写成一句，随什么变一样的写在一起。 */
function describePart({ gains, needs = {} }, level) {
  const groups = new Map();
  for (const { text, note } of gains.map((gain) => describeGain(gain, level))) {
    if (text) groups.set(note, [...(groups.get(note) ?? []), text]);
  }
  if (groups.size === 0) return '';
  const conditions = Object.entries(needs).map(([key, value]) => `${NEEDS[key](value)}，`);
  return `${conditions.join('')}${[...groups].map(([note, texts]) => `${texts.join('、')}${note && `（${note}）`}`).join('；')}`;
}

/** 给谁：没写的只给同属性的队员。 */
function whoGets({ among, element }, weaponElement) {
  if (!among) return element && element !== weaponElement && `只对${ELEMENTS[element].label}属性的队员有效`;
  if (among.length === 0) return '对全部队员有效';
  return among.includes('leader') ? '只对主角有效' : `只对${among.map(amongLabel).join('、')}的队员有效`;
}
const MAIN_ONLY = '只在主手有效';
const notesOf = (part, weaponElement) =>
  [part.aura && `受${AURAS[part.aura]}加护增强`, whoGets(part, weaponElement), part.isMainOnly && MAIN_ONLY, part.isGuess && '数值是估计的'].filter(Boolean).join('，');

/**
 * 一个武器技能做什么。
 * @param {{text?: string, parts: object[], held?: object, unread?: string[], isGate?: boolean}} skill
 * @param {{element: string, level: number, statuses: object}} options element 是武器的属性，level 是技能等级
 * @returns {import('./contents.js').Content & {note: string}} note 是对谁有效之类的
 */
export function describeGridSkill({ text = '', parts, held, unread = [], isGate }, { element, level, statuses }) {
  const own = parts.find((part) => part.level)?.level ?? level;
  const passives = held ? viewPassives(held, statuses) : [];
  const entries = [
    ...parts.map((part) => ({ line: describePart(part, own), note: notesOf(part, element) })),
    ...passives.flatMap(({ lines }) => lines.map((line) => ({ line, note: held.isMainOnly ? MAIN_ONLY : '' }))),
  ].filter(({ line }) => line);
  const isSame = new Set(entries.map(({ note }) => note)).size <= 1;
  const isLeveled = parts.some(({ gains }) => gains.some(({ values }) => values));
  const unknown = [...unread, ...parts.flatMap(({ misses = [] }) => misses), ...passives.flatMap((each) => each.unknown)];
  return {
    lines: entries.map(({ line, note }) => (isSame || !note ? line : `${line}［${note}］`)),
    remarks: [...(isGate ? ['这一格要装上钥匙才有效果：放进武器盘之后，在这一格的选择框里选。'] : []), ...passives.flatMap(({ remarks }) => remarks)],
    unknown: entries.length === 0 && unknown.length === 0 && !isGate && text ? [text] : unknown,
    note: [isLeveled && `技能等级 ${own}`, isSame && entries[0]?.note].filter(Boolean).join('，'),
  };
}

/* ---------- 召唤石 ---------- */

/** 加护的一条，例如「火属性：通常系武器技能的效果 +140%」。 @param {import('./grid.js').AuraLine} line */
export const describeAura = ({ element, mods = {}, ...lifts }) =>
  `${element === 'any' ? '全部' : ELEMENTS[element].label}属性：${[...Object.keys(AURAS).flatMap((kind) => (lifts[kind] > 0 ? describeAmount(`${kind}Aura`, lifts[kind]) : [])), ...describeMods(mods)].join('、')}`;
