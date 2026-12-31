/**
 * 效果：技能、奥义、召唤、被动和敌人的特殊技都由一串效果组成，依次发生。
 * 这里定义有哪些效果、各要填什么、怎么用一句话说明；真正执行在 battle/run-effects.js。
 */
import { describeNeed } from '../labels.js';
import { KINDS } from '../omen-parser.js';
import { ELEMENTS } from '../elements.js';
import { flag, list, number, object, oneOf, optional, orNull, text } from './schema.js';
import { STATUS_BOOK } from './status-book.js';

/** 作用在谁身上。敌人的效果里，「自身」是敌人自己，「我方」指玩家的队伍。 */
export const TARGETS = {
  self: '自身',
  party: '我方全体',
  others: '其他队员',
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

/** 灼热这一类每回合掉血的弱体，在敌人身上是固定数值；没写多少时用这个。 */
export const FOE_DRAIN = 30_000;

/** 清除、驱散、缩短写这么大的数，就是「全部」。 */
export const ALL = 99;

/* ---------- 条件 ---------- */

/**
 * 效果和被动可以带条件，写了几条就要同时满足几条。
 * @typedef {object} When
 * @property {number} [hpBelow]        使用者的 HP 百分比
 * @property {number} [hpAbove]
 * @property {number} [targetHpBelow]  只对 HP 够低的对象生效
 * @property {string} [status]         使用者身上有这个状态
 * @property {string} [foeStatus]      敌人身上有这个状态
 * @property {{name: string, min?: number, max?: number}} [level] 敌人的计数在这个范围里
 * @property {import('../omen-parser.js').Condition} [unless]     这回合我方没做到这件事，只有敌人的机制能用
 * @property {number} [every]          每几回合一次
 * @property {number} [from]           从第几回合起
 * @property {number} [chance]
 */
const percentRule = number({ min: 0, max: 100 });
const count = (fallback) => optional(number({ min: 1, integer: true }), fallback);

/** 解除条件、累计多少这一类，和 omen-parser.js 认出来的结构一样。 */
export const conditionRule = object({
  kind: oneOf(Object.keys(KINDS).filter((kind) => !['wait', 'unknown'].includes(kind))),
  need: optional(number({ min: 1 }), 1),
  source: optional(oneOf(['any', 'attack', 'skill', 'ca', 'plain'])),
  /** 单次伤害至少要达到多少才算。 */
  threshold: optional(number({ min: 0 })),
  statuses: optional(list(text)),
  skillType: optional(oneOf(['damage', 'heal', 'buff', 'debuff'])),
});
export const levelRule = object({ name: text, min: optional(number()), max: optional(number()) });

const WHEN_FIELDS = {
  hpBelow: optional(percentRule),
  hpAbove: optional(percentRule),
  targetHpBelow: optional(percentRule),
  status: optional(text),
  foeStatus: optional(text),
  level: optional(levelRule),
  every: optional(number({ min: 1, integer: true })),
  from: optional(number({ min: 1, integer: true })),
  chance: optional(percentRule),
};
export const whenRule = object(WHEN_FIELDS);
export const foeWhenRule = object({ ...WHEN_FIELDS, unless: optional(conditionRule) });

export function describeLevel({ name, min, max }) {
  if (min !== undefined && max !== undefined) return min === max ? `「${name}」是 ${min}` : `「${name}」${min}～${max}`;
  return min !== undefined ? `「${name}」${min} 以上` : `「${name}」${max} 以下`;
}

/** @param {When} when */
export function describeWhen({ hpBelow, hpAbove, targetHpBelow, status, foeStatus, level, unless, every, from, chance } = {}, statuses = STATUS_BOOK) {
  return [
    hpBelow !== undefined && `HP ${hpBelow}% 以下`,
    hpAbove !== undefined && `HP ${hpAbove}% 以上`,
    targetHpBelow !== undefined && `对方 HP ${targetHpBelow}% 以下时`,
    status && `有「${statuses[status]?.label ?? status}」时`,
    foeStatus && `敌人有「${statuses[foeStatus]?.label ?? foeStatus}」时`,
    level && describeLevel(level),
    unless && `这回合没做到「${describeNeed(unless)}」时`,
    from && `第 ${from} 回合起`,
    every && `每 ${every} 回合`,
    chance !== undefined && `${chance}% 几率`,
  ].filter(Boolean);
}

/* ---------- 说明文字用的小函数 ---------- */

const commas = (value) => Math.round(value).toLocaleString('en-US');
const signed = (value, unit = '') => `${value < 0 ? '-' : '+'}${Math.abs(value)}${unit}`;
const amountOf = (value) => (value >= ALL ? '全部' : `${value} 个`);
const lasting = (turns) => (turns === null ? '' : `，${turns} 回合`);

function describeDamage({ multiplier, cap, hits, element, plain, amount, maxHp, currentHp }) {
  const times = hits > 1 ? `造成 ${hits} 次` : '造成';
  const kind = `${plain ? '无属性' : element ? `${ELEMENTS[element].label}属性` : ''}伤害`;
  if (amount !== undefined) return `${times}固定 ${commas(amount)} 的${kind}`;
  if (maxHp !== undefined) return `${times}最大 HP ${maxHp}% 的${kind}`;
  if (currentHp !== undefined) return `${times}当前 HP ${currentHp}% 的${kind}`;
  return `${times} ${multiplier ?? 0}% ${kind}${cap ? `（每次上限约 ${commas(cap)}）` : ''}`;
}

/** 写明了属性的状态，名字里也写出来，例如「暗属性减伤」。 */
export const statusName = ({ label }, element) => (element ? label.replace('属性', `${ELEMENTS[element].label}属性`) : label);

/** @param {Record<string, import('./status-book.js').StatusKind>} statuses */
function describeStatus({ status, target, value, turns, uses, element, stack, rate }, statuses) {
  const kind = statuses[status];
  if (!kind) return `附加「${status}」`;
  const label = statusName(kind, element);
  const isFixed = kind.perTurn === 'damage' && (target === 'foe' || target === 'foes');
  const amount = value ?? (isFixed ? FOE_DRAIN : kind.value);
  const strength = kind.unit === undefined || amount === undefined ? '' : isFixed ? `（每回合 ${commas(amount)}）` : ` ${commas(Math.abs(amount))}${kind.unit}`;
  const limit = uses ?? kind.uses;
  return [
    `${label}${strength}`,
    stack && `（可叠加 ${stack} 次）`,
    limit > 1 && `，${limit} 次`,
    lasting(turns === undefined ? kind.turns ?? null : turns),
    rate !== undefined && rate < 100 && `，成功率 ${rate}%`,
  ]
    .filter(Boolean)
    .join('');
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
const turns = optional(orNull(number({ min: 1, integer: true })));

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
      element: optional(oneOf(Object.keys(ELEMENTS))),
      plain: optional(flag, false),
      /** 下面三种不看攻击力：固定数值、最大 HP 或当前 HP 的百分比。 */
      amount: optional(number({ min: 0 })),
      maxHp: optional(percentRule),
      currentHp: optional(percentRule),
    },
    describe: describeDamage,
  },
  status: {
    label: '附加状态',
    target: 'self',
    fields: {
      status: text,
      value: optional(amount),
      turns,
      uses: optional(number({ min: 1, integer: true })),
      element: optional(oneOf(Object.keys(ELEMENTS))),
      /** 每次附加都加强一级，最多这么多级。 */
      stack: optional(number({ min: 2, integer: true })),
      /** 弱体的基础成功率。 */
      rate: optional(percentRule),
      /** 不能清除、不能驱散。 */
      fixed: optional(flag, false),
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
    fields: { percent: optional(percentRule), cap: optional(number({ min: 1 })), amount: optional(number({ min: 0 })) },
    describe: ({ percent, cap, amount: fixed }) =>
      fixed !== undefined ? `回复 ${commas(fixed)} HP` : `回复最大 HP 的 ${percent ?? 0}%${cap ? `（最多 ${commas(cap)}）` : ''}`,
  },
  revive: {
    label: '复活',
    target: 'party',
    fields: { percent: optional(percentRule, 50) },
    describe: ({ percent }) => `复活 1 名倒下的队员，HP ${percent}%`,
  },
  charge: { label: '奥义槽', target: 'party', fields: { amount }, describe: ({ amount: value }) => `奥义槽 ${signed(value, '%')}` },
  recast: {
    label: '技能间隔',
    target: 'self',
    fields: { amount },
    describe: ({ amount: value }) => (value <= -ALL ? '技能立刻可用' : `技能间隔 ${signed(value, ' 回合')}`),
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
  attack: { label: '追加普攻', target: 'self', fields: {}, describe: () => '不消耗回合，普攻一轮' },
  cast: { label: '发动技能', target: 'self', fields: { skill: number({ min: 1, integer: true }) }, describe: ({ skill }) => `发动自己的第 ${skill} 个技能` },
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
  /** 从这回合起，每回合结束时都发生一次。 */
  repeat: {
    label: '每回合',
    target: null,
    fields: { turns: orNull(number({ min: 1, integer: true })), effects: (value, at, report) => list(effectRule)(value, at, report) },
    describe: ({ turns: n, effects }, statuses) => `${n === null ? '之后' : `接下来 ${n} 回合`}每回合结束时，${describeEffects(effects, statuses).join('；')}`,
  },
  cancelOmen: { label: '解除预兆', target: null, fields: {}, describe: () => '直接解除预兆' },
  /** 说明里有、但没有模拟的部分，照原文显示出来。 */
  note: { label: '没模拟', target: null, fields: { text }, describe: ({ text: words }) => `没模拟：${words}` },
};

/** 目标是「随机队员」时要几个人。 */
const peopleRule = count(1);

/** @type {import('./schema.js').Rule} */
export const effectRule = (value, at, report) => {
  const type = Object.hasOwn(EFFECT_TYPES, value?.type) ? EFFECT_TYPES[value.type] : null;
  if (!type) {
    report(at, `不认识的效果「${value?.type}」，可以用：${Object.keys(EFFECT_TYPES).join('、')}`);
    return value;
  }
  return object({
    type: text,
    ...(type.target && { target: optional(oneOf(Object.keys(TARGETS)), type.target), people: peopleRule }),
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
  return [conditions.length > 0 && `${conditions.join('、')}，`, target && `${people}：`].filter(Boolean).join('');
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
