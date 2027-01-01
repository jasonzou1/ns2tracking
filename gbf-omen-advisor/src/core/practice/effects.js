/**
 * 效果：技能、奥义、召唤、被动和敌人的特殊技都由一串效果组成，依次发生。
 * 这里定义有哪些效果、各要填什么、怎么用一句话说明；真正执行在 battle/run-effects.js。
 */
import { ELEMENTS } from '../elements.js';
import { describeWhen, nameIn, percentRule, statusName, whenRule } from './conditions.js';
import { describeMods } from './mods.js';
import { flag, list, number, object, oneOf, optional, orNull, text } from './schema.js';
import { STATUS_BOOK } from './status-book.js';

/** 作用在谁身上。敌人的效果里，「自身」是敌人自己，「我方」指玩家的队伍。 */
export const TARGETS = {
  self: '自身',
  party: '我方全体',
  others: '其他队员',
  next: '后一位队员',
  beside: '前后两位队员',
  ally: '选择的 1 名队员',
  lowestHp: 'HP 最低的队员',
  highestHp: 'HP 最高的队员',
  leader: '主角',
  random: '随机队员',
  hit: '被打中的队员',
  back: '后备队员',
  everyone: '全队（连后备）',
  foe: '敌人',
  foes: '敌方全体',
};

export const WEAPON_KINDS = { sword: '剑', dagger: '短剑', spear: '枪', axe: '斧', staff: '杖', gun: '铳', melee: '格斗', bow: '弓', harp: '琴', katana: '刀' };
export const RACES = { human: '人族', erune: '兽耳族', draph: '角族', harvin: '小人族', primal: '星晶兽', unknown: '种族不明' };
/** 只对一部分队员有效时，写属性、擅长的武器或者种族。 */
const AMONG = { ...Object.fromEntries(Object.entries(WEAPON_KINDS).map(([kind, label]) => [kind, `擅长${label}`])), ...RACES, leader: '主角' };
export function amongLabel(among) {
  const held = heldBy(among);
  if (held) return `有「${STATUS_BOOK[held.status]?.label ?? held.status.replace(/^w:/, '')}」的`;
  return ELEMENTS[among] ? `${ELEMENTS[among].label}属性` : (AMONG[among] ?? among);
}

/** 「身上有某种状态的人」写进 among：has: 加上状态的编号，纹章再加 @ 和属性。 @param {{status: string, element?: string}} wanted */
export const holding = ({ status, element }) => `has:${status}${element ? `@${element}` : ''}`;
/** among 说的是哪种状态；不是看状态的就是 null。 */
export function heldBy(among = '') {
  const [, status, element] = /^has:(.+?)(?:@(\w+))?$/.exec(among) ?? [];
  return status ? { status, element } : null;
}

/** 只对一部分队员有效时，这个人算不算。 @param {{element: string, kinds?: string[], race?: string, leader?: boolean}} unit @param {string} [among] */
export const belongs = ({ element, kinds = [], race = '', leader }, among) => !among || [element, ...kinds, ...race.toLowerCase().split(/[\s/]+/), leader && 'leader'].includes(among);

/** 被动什么时候发动。 */
export const UNIT_EVENTS = {
  battleStart: '战斗开始',
  turnStart: '每回合开始',
  turnEnd: '每回合结束',
  attack: '自己普攻之后',
  ta: '自己三连击之后',
  ca: '自己放奥义之后',
  allyCa: '队友放奥义之后',
  chain: '奥义连锁之后',
  fatalChain: '用 FC 之后',
  skill: '自己用技能之后',
  damaged: '自己受到伤害之后',
  dodged: '自己回避之后',
  foeSpecial: '敌人放特殊技之后',
  omenCancelled: '解除预兆之后',
  down: '有队员倒下之后',
};

/** 灼热这一类每回合掉血的弱体，在敌人身上是固定数值；没写多少、状态表里也没有的，用这个。 */
export const FOE_DRAIN = 10_000;

/** 清除、驱散、缩短写这么大的数，就是「全部」。 */
export const ALL = 99;

/* ---------- 说明文字用的小函数 ---------- */

const commas = (value) => Math.round(value).toLocaleString('en-US');
const count = (fallback) => optional(number({ min: 1, integer: true }), fallback);
const signed = (value, unit = '') => `${value < 0 ? '-' : '+'}${Math.abs(value)}${unit}`;
const amountOf = (value) => (value >= ALL ? '全部' : `${value} 个`);
const lasting = (turns) => (turns === null ? '' : `，${turns} 回合`);

/** 伤害里有条件的部分：「有「X」时倍率变成 600%」。 */
const VARIED = {
  multiplier: (value) => `倍率变成 ${value}%`,
  cap: (value) => `上限变成 ${commas(value)}`,
  amount: (value) => `变成固定 ${commas(value)}`,
  hits: (value) => `变成 ${value} 次`,
  element: (value) => `变成${ELEMENTS[value].label}属性`,
  plain: () => '变成无属性',
};
const describeVariant = ({ when, ...change }, statuses) =>
  `${describeWhen(when, statuses).join('、')}${Object.entries(change).flatMap(([key, value]) => (VARIED[key] ? VARIED[key](value) : [])).join('、')}`;

/** 威力按什么增加。 */
const COUNTED = { debuffs: '敌人的弱体个数', buffs: '自己的强化个数', casts: '用过的次数' };
const describeGrowth = ({ status, element, count: counted, hits, times }, statuses) =>
  `按${COUNTED[counted] ?? `${nameIn(statuses, status, element)}的级数`}增加，最多 ${hits ? `${hits} 次` : `${times} 倍`}`;

function describePower({ multiplier, most, cap, hits, element, plain, amount, maxHp, currentHp, isGuess }) {
  const times = hits > 1 ? `造成 ${hits} 次` : '造成';
  const kind = `${plain ? '无属性' : element ? `${ELEMENTS[element].label}属性` : ''}伤害`;
  if (amount !== undefined) return `${times}固定 ${commas(amount)} 的${kind}`;
  if (maxHp !== undefined) return `${times}最大 HP ${maxHp}% 的${kind}`;
  if (currentHp !== undefined) return `${times}当前 HP ${currentHp}% 的${kind}`;
  const limit = cap && `每次上限约 ${commas(cap)}`;
  const notes = [isGuess ? '没写倍率，按常见的算' : null, most && `说明写 ${multiplier * 2 - most}%～${most}%，按中间算`, limit].filter(Boolean).join('，');
  return `${times} ${multiplier ?? 0}% ${kind}${notes && `（${notes}）`}`;
}

const describeDamage = ({ variants = [], grow, ...power }, statuses) =>
  [describePower(power), grow && describeGrowth(grow, statuses), ...variants.map((variant) => describeVariant(variant, statuses))].filter(Boolean).join('，');

/** 状态的数值：「50%」「30%～10%」「200%，2 下」。说明里没写、按常见的算的，前面写「约」。 */
function describeStrength({ value, amount, least, percent, hits }, kind, isFixed) {
  const main = value ?? (isFixed ? (kind.foeValue ?? FOE_DRAIN) : kind.value);
  if (kind.unit === undefined || main === undefined) return '';
  const about = value === undefined && !kind.known ? '约 ' : '';
  if (isFixed) return `（每回合${about || ' '}${commas(main)}）`;
  if (kind.byHp) return ` ${about}${commas(least ?? (main * kind.least) / kind.value)}～${commas(main)}${kind.unit}（HP 越${kind.byHp === 'high' ? '高' : '低'}越强）`;
  if (percent !== undefined) return ` 最大 HP 的 ${percent}%（最多 ${commas(main)}）`;
  const second = amount ?? kind.amount;
  const chance = second === undefined ? '' : ` 几率${kind.mods?.crit ? '多打' : '减少'} ${second}%`;
  return ` ${about}${commas(Math.abs(main))}${kind.unit}${chance}${hits > 1 ? ` × ${hits} 下` : ''}`;
}

/** 有等级的状态，一级有什么作用写在 text 里，这里写加几级、最多几级。 */
const describeLevels = ({ levels, stack }, { max, odds }) =>
  `${levels === undefined && odds ? '，级数随机' : ` +${levels ?? 1} 级`}${stack < max ? `（最多 ${stack} 级）` : ''}`;

/** 持续几回合，null 是一直有效。写了几次却没写多久的，用完为止。 */
export const turnsOf = ({ turns, uses }, kind) => (turns !== undefined ? turns : uses !== undefined ? null : (kind.turns ?? null));

/** 秒数写成大约多少分钟没有意义，照原样写。 */
const durationOf = (effect, kind) => (effect.turns === undefined && effect.seconds ? `，${effect.seconds} 秒` : lasting(turnsOf(effect, kind)));

/** 状态表里关于一种状态的说明：固定的增减、补充说明，和没有模拟的部分。 @param {import('./status-book.js').StatusKind} kind @returns {string[]} */
export const aboutStatus = ({ flat = {}, text: words, unknown }) => [describeMods(flat).join('、'), words, unknown && `没模拟：${unknown}`].filter(Boolean);

/** @param {Record<string, import('./status-book.js').StatusKind>} statuses */
function describeStatus(effect, statuses) {
  const { status, target, uses, levels, element, stack, rate, fragile, gain } = effect;
  const kind = statuses[status];
  if (!kind) return `附加「${status}」`;
  const isFixed = kind.perTurn === 'damage' && (target === 'foe' || target === 'foes');
  const limit = uses ?? kind.uses ?? 0;
  const isCounted = limit > 1 || (limit === 1 && !kind.uses);
  const isLeveled = kind.max !== undefined;
  return [
    `${statusName(kind, element)}${isLeveled ? describeLevels(effect, kind) : describeStrength(effect, kind, isFixed)}`,
    !isLeveled && levels > 1 && ` +${levels} 级`,
    aboutStatus(kind).map((words) => `（${words}）`).join(''),
    gain && `（每打中一下奥义槽 +${gain}%）`,
    !isLeveled && stack && `（可叠加 ${stack} 次）`,
    isCounted && limit < ALL && `，${limit} 次`,
    durationOf(effect, kind),
    fragile && `，受到${fragile > 1 ? ` ${fragile} 次` : ''}伤害就消失`,
    rate !== undefined && rate < 100 && `，成功率 ${rate}%`,
  ]
    .filter(Boolean)
    .join('');
}

const SKILL_KIND_LABELS = { damage: '伤害', heal: '回复', buff: '强化', debuff: '弱体' };
function describeRecast({ amount: value, skill, kind, others, random }) {
  const which = skill !== undefined ? `第 ${skill} 个技能` : `${random ? '随机 1 个' : ''}${others ? '其他' : ''}${kind ? SKILL_KIND_LABELS[kind] : ''}技能`;
  return value <= -ALL ? `${which}立刻可用` : `${which}间隔 ${signed(value, ' 回合')}`;
}

function describeHeal({ percent, cap, amount: fixed, ofDealt }) {
  if (fixed !== undefined) return `回复 ${commas(fixed)} HP`;
  const limit = cap ? `（最多 ${commas(cap)}）` : '';
  return ofDealt === undefined ? `回复最大 HP 的 ${percent ?? 0}%${limit}` : `回复造成伤害的 ${ofDealt}%${limit}`;
}

function describeExtend({ turns: n, side, status, longOnly }, statuses) {
  const what = status ? nameIn(statuses, status) : side === 'bad' ? '弱体' : side === 'good' ? '强化' : '状态';
  return `${what}${n < 0 ? '缩短' : '延长'} ${Math.abs(n)} 回合${longOnly ? '（只剩 1 回合的除外）' : ''}`;
}

/* ---------- 效果种类 ---------- */

/**
 * @typedef {object} EffectType
 * @property {string} label
 * @property {string|null} target 没写作用对象时是谁；null 表示和对象无关
 * @property {Record<string, import('./schema.js').Rule>} fields
 * @property {(effect: object, statuses: object) => string} describe 不含作用对象
 */

const amount = number();
const whole = number({ min: 1, integer: true });
const turns = optional(orNull(whole));
const elementRule = oneOf(Object.keys(ELEMENTS));
/** 效果里面还有效果。 */
const inner = (value, at, report) => list(effectRule)(value, at, report);

/** 伤害里会变的部分，奥义也用。 */
export const POWER_FIELDS = {
  /** 满足条件时改成这些数值，后面的优先。 */
  variants: optional(
    list(object({ when: whenRule, multiplier: optional(number({ min: 0 })), most: optional(number()), cap: optional(number({ min: 1 })), amount: optional(number({ min: 0 })), hits: optional(whole), element: optional(elementRule), plain: optional(flag) })),
  ),
  /** 按状态的级数，或者强化、弱体的个数增加：最多打几次，或者倍率最多乘几。casts 是这个技能每用一次多打一下。 */
  grow: optional(object({ status: optional(text), element: optional(elementRule), foe: optional(flag), count: optional(oneOf(Object.keys(COUNTED))), hits: optional(whole), times: optional(whole) })),
  /** 说明写的是一个范围时，最高是多少；multiplier 填中间的数。 */
  most: optional(number({ min: 0 })),
  /** 倍率是猜的。 */
  isGuess: optional(flag),
};

/** @type {Record<string, EffectType>} */
export const EFFECT_TYPES = {
  damage: {
    label: '伤害',
    target: 'foe',
    fields: {
      /** 每一次的倍率和上限，450 表示普攻一下的 450%。 */
      multiplier: optional(number({ min: 0 })),
      cap: optional(number({ min: 1 })),
      hits: count(1),
      element: optional(elementRule),
      plain: optional(flag, false),
      /** 下面三种不看攻击力：固定数值、最大 HP 或当前 HP 的百分比。 */
      amount: optional(number({ min: 0 })),
      maxHp: optional(percentRule),
      currentHp: optional(percentRule),
      ...POWER_FIELDS,
    },
    describe: describeDamage,
  },
  status: {
    label: '附加状态',
    target: 'self',
    fields: {
      status: text,
      value: optional(amount),
      /** 第二个数值，见 status-book.js 的 StatusKind。 */
      amount: optional(amount),
      least: optional(amount),
      /** 按最大 HP 的百分之几回复，护盾也可以这样写，value 是最多多少。 */
      percent: optional(percentRule),
      /** 反击几下，每打中一下自己涨多少奥义槽。 */
      hits: optional(whole),
      gain: optional(number({ min: 0 })),
      turns,
      /** 说明按秒写的持续时间，换成几回合由练习场的设定决定。 */
      seconds: optional(number({ min: 1 })),
      uses: optional(whole),
      element: optional(elementRule),
      /** 每次附加都加强，最多这么多级；一次加不止一级时写 levels。 */
      stack: optional(number({ min: 2, integer: true })),
      levels: optional(whole),
      /** 算在哪一边：同名的状态，不同边的加在一起，同一边的只留强的。没写的看从哪里来，见 battle/statuses.js 的 LANES。 */
      lane: optional(text),
      /** 弱体的基础成功率，可以超过 100。 */
      rate: optional(number({ min: 0 })),
      /** 不能清除、不能驱散。 */
      fixed: optional(flag, false),
      /** 受到这么多次伤害就消失。 */
      fragile: optional(whole),
    },
    describe: describeStatus,
  },
  randomStatus: {
    label: '随机状态',
    target: 'party',
    fields: { side: oneOf(['good', 'bad']), count: count(1), turns, fixed: optional(flag, false) },
    describe: ({ side, count: n }) => `随机 ${n} 个${side === 'good' ? '强化' : '弱体'}`,
  },
  heal: {
    label: '回复 HP',
    target: 'party',
    /** ofDealt：回复刚才造成的伤害的百分之几。 */
    fields: { percent: optional(percentRule), cap: optional(number({ min: 1 })), amount: optional(number({ min: 0 })), ofDealt: optional(number({ min: 0 })) },
    describe: describeHeal,
  },
  revive: {
    label: '复活',
    target: 'party',
    fields: { percent: optional(percentRule, 50) },
    describe: ({ percent }) => `复活 1 名倒下的队员，HP ${percent}%`,
  },
  charge: {
    label: '奥义槽',
    target: 'party',
    /** 「奥义槽上升量」没有影响的两种：fixed 是直接涨到这么多，exact 是正好涨这么多。 */
    fields: { amount, fixed: optional(flag, false), exact: optional(flag, false) },
    describe: ({ amount: value, fixed, exact }) => (fixed ? `奥义槽直接到 ${value}%` : `奥义槽 ${signed(value, '%')}${exact ? '（不受上升量影响）' : ''}`),
  },
  recast: {
    label: '技能间隔',
    target: 'self',
    /** skill：只管第几个技能；kind：只管哪一类技能；others：不算正在用的这一个；random：随机挑一个。 */
    fields: { amount, skill: optional(whole), kind: optional(oneOf(Object.keys(SKILL_KIND_LABELS))), others: optional(flag), random: optional(flag) },
    describe: describeRecast,
  },
  dispel: { label: '驱散强化', target: 'foe', fields: { count: count(1) }, describe: ({ count: n }) => `消除${n >= ALL ? '' : ' '}${amountOf(n)}强化` },
  cleanse: { label: '清除弱体', target: 'party', fields: { count: count(1) }, describe: ({ count: n }) => `清除${n >= ALL ? '' : ' '}${amountOf(n)}弱体` },
  shorten: {
    label: '强化缩短',
    target: 'party',
    /** perHit：每被打中一次都缩短这么多。 */
    fields: { turns: number({ min: 1, integer: true }), perHit: optional(flag, false) },
    describe: ({ turns: n, perHit }) => `${perHit ? '每被打中一次，' : ''}强化缩短 ${n} 回合`,
  },
  /** 剩下的回合增加（负数是减少），写明是哪个状态，或者全部强化、全部弱体。longOnly：只剩 1 回合的不算。 */
  extend: { label: '延长', target: 'self', fields: { turns: number({ integer: true }), status: optional(text), side: optional(oneOf(['good', 'bad'])), longOnly: optional(flag) }, describe: describeExtend },
  spend: {
    label: '消耗状态',
    target: 'self',
    fields: { status: text, element: optional(elementRule), count: count(1) },
    describe: ({ status, element, count: n }, statuses) => `消耗${n >= ALL ? '全部' : ` ${n} 级`}${nameIn(statuses, status, element)}`,
  },
  attack: { label: '追加普攻', target: 'self', fields: {}, describe: () => '不消耗回合，普攻一轮' },
  cast: { label: '发动技能', target: 'self', fields: { skill: whole }, describe: ({ skill }) => `发动自己的第 ${skill} 个技能` },
  /** 前面写的效果再来几遍。 */
  encore: { label: '再发动', target: null, fields: { times: whole }, describe: ({ times }) => `以上效果再发动 ${times} 次` },
  /** 一组效果共用条件，或者「发动某某」。 */
  group: {
    label: '一组效果',
    target: null,
    fields: { title: optional(text), effects: inner },
    describe: ({ title, effects }, statuses) => `${title ? `「${title}」：` : ''}${describeEffects(effects, statuses).join('；')}`,
  },
  /** 只发生其中一种，随机挑；count 是挑几种。 */
  oneOf: {
    label: '随机一种',
    target: null,
    fields: { count: count(1), effects: inner },
    describe: ({ count: n = 1, effects }, statuses) => `随机${n > 1 ? ` ${n} 种` : '一种'}：${effects.map((effect) => describeEffect(effect, statuses)).join(' / ')}`,
  },
  potion: {
    label: '药水',
    target: null,
    fields: { kind: oneOf(['green', 'blue']), count: count(1) },
    describe: ({ kind, count: n }) => `${kind === 'green' ? '绿' : '蓝'}药水 +${n}`,
  },
  gauge: { label: 'FC 槽', target: null, fields: { amount }, describe: ({ amount: value }) => `FC 槽 ${signed(value, '%')}` },
  ct: {
    label: '敌人 CT',
    target: 'foe',
    fields: { amount },
    describe: ({ amount: value }) => (value >= ALL ? 'CT 直接满' : `CT ${signed(value)}`),
  },
  summonRecast: {
    label: '召唤间隔',
    target: null,
    fields: { amount },
    describe: ({ amount: value }) => (value >= ALL ? '召唤石全部重新等待' : `召唤石等待 ${signed(value, ' 回合')}`),
  },
  /** 有名字的计数，例如「灭焰」。涨到一定程度会触发别的事情，见 foes.js。 */
  level: {
    label: '计数',
    target: null,
    fields: { name: text, amount: optional(amount), set: optional(amount) },
    describe: ({ name, amount: value, set }) => (set !== undefined ? `「${name}」变成 ${set}` : `「${name}」${signed(value ?? 1)}`),
  },
  down: { label: '倒下', target: 'random', fields: {}, describe: () => '直接倒下' },
  shuffle: { label: '打乱站位', target: null, fields: {}, describe: () => '打乱前排的站位' },
  retreat: { label: '换下场', target: 'hit', fields: {}, describe: () => '和后备队员换位置' },
  remove: {
    label: '去掉状态',
    target: 'self',
    fields: { status: text },
    describe: ({ status }, statuses) => `去掉「${statuses[status]?.label ?? status}」`,
  },
  /** 从这回合起，每回合结束时都发生一次；turns 是 1 时，只在这回合结束时。 */
  repeat: {
    label: '每回合',
    target: null,
    fields: { turns: orNull(whole), effects: inner },
    describe: ({ turns: n, effects }, statuses) => `${n === 1 ? '这回合结束时' : `${n === null ? '之后' : `接下来 ${n} 回合`}每回合结束时`}，${describeEffects(effects, statuses).join('；')}`,
  },
  cancelOmen: { label: '解除预兆', target: null, fields: {}, describe: () => '直接解除预兆' },
  modeCut: { label: '削减 OD 槽', target: 'foe', fields: { amount: optional(amount) }, describe: ({ amount: value }) => `削减 OD 槽${value ? ` ${value}%` : ''}（没模拟）` },
  /** 这个技能会自己发动，真正发动它的是被动。 */
  auto: { label: '自动发动', target: null, fields: { on: oneOf(Object.keys(UNIT_EVENTS)) }, describe: ({ on }) => `${UNIT_EVENTS[on]}自动发动` },
  /** 只是补充说明，不影响战斗。 */
  remark: { label: '附注', target: null, fields: { text }, describe: ({ text: words }) => words },
  /** 说明里有、但没有模拟的部分，照原文显示出来。 */
  note: { label: '没模拟', target: null, fields: { text }, describe: ({ text: words }) => `没模拟：${words}` },
};

/** 目标是「随机队员」时要几个人；among 是只对哪些队员有效。 */
const targetFields = (target) => ({ target: optional(oneOf(Object.keys(TARGETS)), target), people: count(1), among: optional(text) });

/** @type {import('./schema.js').Rule} */
export const effectRule = (value, at, report) => {
  const type = Object.hasOwn(EFFECT_TYPES, value?.type) ? EFFECT_TYPES[value.type] : null;
  if (!type) {
    report(at, `不认识的效果「${value?.type}」，可以用：${Object.keys(EFFECT_TYPES).join('、')}`);
    return value;
  }
  return object({
    type: text,
    ...(type.target && targetFields(type.target)),
    when: optional(whenRule),
    ...type.fields,
  })(value, at, report);
};

/** 什么条件下、对谁。和对象无关的效果是空的。 */
function subjectOf(effect, statuses) {
  const { target } = EFFECT_TYPES[effect.type];
  const who = effect.target ?? target;
  const people = who === 'random' ? `随机 ${effect.people ?? 1} 名队员` : TARGETS[who];
  const conditions = describeWhen(effect.when, statuses);
  return [conditions.length > 0 && `${conditions.join('、')}，`, target && `${people}${effect.among ? `（${amongLabel(effect.among)}）` : ''}：`].filter(Boolean).join('');
}

/**
 * 一句话说明一个效果，例如「我方全体：攻击 UP 30%，3 回合」。
 * @param {object} effect
 * @param {Record<string, import('./status-book.js').StatusKind>} [statuses]
 */
export const describeEffect = (effect, statuses = STATUS_BOOK) => subjectOf(effect, statuses) + EFFECT_TYPES[effect.type].describe(effect, statuses);

/** 一串效果，对象相同的连着写在一句里。随机挑人的每次都重新挑，所以分开写。 @returns {string[]} */
export function describeEffects(effects, statuses = STATUS_BOOK) {
  const lines = [];
  for (const effect of effects) {
    const subject = subjectOf(effect, statuses);
    const text = EFFECT_TYPES[effect.type].describe(effect, statuses);
    if (lines.at(-1)?.subject === subject && effect.target !== 'random') lines.at(-1).texts.push(text);
    else lines.push({ subject, texts: [text] });
  }
  return lines.map(({ subject, texts }) => subject + texts.join('；'));
}
