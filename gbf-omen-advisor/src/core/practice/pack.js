/**
 * 资料包：角色、武器、召唤石、Boss 的数据，一个 JSON 文件。怎么写见 docs/practice-pack.md。
 * 这里检查写得对不对，并补上没写的项目。
 */
import { BONUSES } from '../damage/bonuses.js';
import { typicalPotency } from '../damage/infer.js';
import { labelOf, skillList } from '../damage/skill-kinds.js';
import { SKILL_LEVELS } from '../damage/weapon-skills.js';
import { toGuideBoss } from '../../data/library.js';
import { conditionRule, foeWhenRule, levelRule, whenRule } from './conditions.js';
import { effectRule, POWER_FIELDS, UNIT_EVENTS } from './effects.js';
import { REAL_ELEMENTS } from '../elements.js';
import { check, flag, list, number, object, oneOf, optional, orNull, record, text } from './schema.js';
import { readCallText, readSkillText } from './skill-text.js';
import { EXTRA_MODS } from './mods.js';
import { FLAGS, STATUS_BOOK } from './status-book.js';

export const FORMAT = 'gbf-practice-pack';
const VERSION = 1;

/** 技能的种类，和游戏里图标的四种颜色一一对应。 */
export const SKILL_TYPES = { damage: 1, heal: 2, buff: 3, debuff: 4 };

const positive = number({ min: 0 });
const whole = number({ min: 0, integer: true });
const percent = number({ min: 0, max: 100 });
const effects = optional(list(effectRule), []);
/** 图片：缓存图片的键（`npc/m/3040036000_01`），省略时按编号自动找。 */
const image = optional(text);
/** 改变哪些数值，键是 EXTRA_MODS 或者 bonuses.js 的加成。 */
const changes = record((value, at, report) => {
  const key = /「([^」]+)」$/.exec(at)?.[1];
  if (!EXTRA_MODS[key] && !BONUSES[key]) report(at, `没有这个项目，可以用：${[...Object.keys(EXTRA_MODS), ...Object.keys(BONUSES)].join('、')}`);
  return number()(value, at, report);
});
const flags = list(oneOf(Object.keys(FLAGS)));

/* ---------- 角色 ---------- */

const chargeAttack = object({
  name: optional(text, '奥义'),
  /** 倍率和上限不知道时按常见的算。 */
  multiplier: optional(positive),
  cap: optional(number({ min: 1 })),
  hits: optional(number({ min: 1, integer: true })),
  element: optional(oneOf(REAL_ELEMENTS)),
  plain: optional(flag),
  ...POWER_FIELDS,
  text: optional(text),
  effects: optional(list(effectRule)),
});

const usableWhen = optional(list(whenRule));
const reuse = optional(list(object({ when: optional(whenRule), times: optional(number({ min: 1, integer: true }), 1) })));

/** 技能的一种内容；when 是满足什么条件时变成它，只有 states 用。 */
const content = object({
  name: text,
  text: optional(text),
  when: optional(whenRule),
  effects: optional(list(effectRule)),
  needs: usableWhen,
  reuse,
});

const skill = object({
  name: text,
  text: optional(text),
  type: optional(oneOf(Object.keys(SKILL_TYPES)), 'damage'),
  recast: optional(whole, 0),
  /** 开场要等几回合才能用。 */
  opening: optional(whole, 0),
  /** 一场战斗最多用几次。 */
  uses: optional(number({ min: 1, integer: true })),
  /** 不写就按说明文字推测。 */
  effects: optional(list(effectRule)),
  /** 和其他同样写着 linked 的技能共用间隔。 */
  linked: optional(flag),
  /** 会变成哪几种：写了 when 的，满足条件时是它；都没写就是用过之后依次变，最后一种之后回到第一种。 */
  states: optional(list(content)),
  /** 按下去之后从里面选一种，和 effects 一起发动。 */
  choices: optional(list(content)),
  /** 都满足才能用。会变的技能写在 states 里。 */
  needs: usableWhen,
  /** 用过之后，这回合里还能马上再用几次。会变的技能写在 states 里。 */
  reuse,
  image,
});

const limit = optional(object({ perTurn: optional(number({ min: 1, integer: true })), total: optional(number({ min: 1, integer: true })) }), {});
/** 站在哪里才有用：前排、后备，或者都行。 */
const where = optional(oneOf(['front', 'back', 'both']));

const passive = object({
  name: optional(text, '被动'),
  text: optional(text),
  on: oneOf(Object.keys(UNIT_EVENTS)),
  where,
  when: optional(whenRule),
  limit,
  effects,
});

/** 常驻的被动：自己或者全队的数值变化、固定的作用。 */
const trait = object({
  name: optional(text),
  where,
  when: optional(whenRule),
  target: optional(oneOf(['self', 'others', 'party']), 'self'),
  /** 只对这种属性、擅长这种武器、这个种族的队员有效。 */
  among: optional(text),
  mods: optional(changes),
  flags: optional(flags),
  /** flags 的强度：乱击几段、单次伤害最多多少、反击百分之几。 */
  value: optional(number({ min: 0 })),
  /** 反击几下。 */
  hits: optional(whole),
  /** 单次伤害的上限只管这种属性。 */
  element: optional(oneOf(REAL_ELEMENTS)),
});

const character = object({
  id: text,
  name: text,
  race: optional(text),
  /** 擅长的武器，写法见 effects.js 的 AMONG。 */
  kinds: optional(list(text), []),
  /** any：跟随主手武器的属性，主角就是这样。 */
  element: optional(oneOf([...REAL_ELEMENTS, 'any']), 'any'),
  /** 主角只能放在第一个位置。 */
  leader: optional(flag, false),
  attack: optional(positive, 10_000),
  hp: optional(number({ min: 1 }), 2_000),
  da: optional(positive, 7),
  ta: optional(positive, 3),
  chargeMax: optional(number({ min: 100 }), 100),
  /** 奥义槽要有多少才能放奥义，放一次用掉这么多。 */
  caCost: optional(number({ min: 1 }), 100),
  /** 奥义不看奥义槽，靠消耗自己的状态发动：身上有几级就放，攒到两倍连放两次。 */
  caBy: optional(object({ status: text, element: optional(oneOf(REAL_ELEMENTS)), count: optional(whole, 1) })),
  /** 设成不放奥义时也会放。 */
  caForced: optional(flag),
  /** 都满足才能放奥义。 */
  caNeeds: usableWhen,
  ca: optional(chargeAttack, {}),
  skills: optional(list(skill), []),
  passives: optional(list(passive), []),
  traits: optional(list(trait), []),
  image,
});

/* ---------- 武器和召唤石 ---------- */

/** 现成的武器技能，编号有两百多个，写错时只列出名字相近的。 */
const weaponSkillId = (value, at, report) => {
  if (skillList().has(value)) return value;
  const words = new Set(String(value).split('-'));
  const likeness = (id) => id.split('-').filter((word) => words.has(word)).length;
  const near = [...skillList().keys()].filter((id) => likeness(id) > 0).sort((a, b) => likeness(b) - likeness(a));
  report(at, `没有「${value}」这种武器技能${near.length > 0 ? `，相近的有：${near.slice(0, 8).join('、')}` : ''}`);
  return value;
};

/** 用现成的武器技能（use），或者自己写加多少（mods）。 */
const weaponSkill = object({
  name: optional(text),
  text: optional(text),
  use: optional(weaponSkillId),
  level: optional(oneOf(SKILL_LEVELS), 15),
  /** 自己写的加成受哪种加护增强：神石（normal）、方阵（magna）或禁祸（odious）。 */
  aura: optional(oneOf(['normal', 'magna', 'odious'])),
  mods: optional(changes),
});

const weapon = object({
  id: text,
  name: text,
  element: oneOf(REAL_ELEMENTS),
  /** 哪一种武器，写法见 effects.js 的 AMONG。拿在主手时，主角就当作擅长它。 */
  kind: optional(text),
  /** 属于哪个系列，有的武器技能要数同系列的有几把。 */
  series: optional(list(oneOf(['militis', 'epic']))),
  attack: optional(positive, 2_500),
  hp: optional(positive, 200),
  skills: optional(list(weaponSkill), []),
  /** 拿在主手时主角的奥义。 */
  ca: optional(chargeAttack),
  image,
});

/** 加护：normal、magna、odious 是增强那一系的武器技能多少，mods 是直接加多少。 */
const aura = object({
  element: optional(oneOf([...REAL_ELEMENTS, 'any']), 'any'),
  normal: optional(positive),
  magna: optional(positive),
  odious: optional(positive),
  mods: optional(changes),
});

const summon = object({
  id: text,
  name: text,
  element: oneOf(REAL_ELEMENTS),
  attack: optional(positive, 2_500),
  hp: optional(positive, 800),
  aura: optional(list(aura), []),
  subAura: optional(list(aura), []),
  call: optional(
    object({
      name: optional(text),
      text: optional(text),
      effects: optional(list(effectRule)),
      /** null：一场只能召唤一次。 */
      recast: optional(orNull(whole), 9),
      opening: optional(whole, 0),
    }),
    {},
  ),
  image,
});

/* ---------- Boss ---------- */

const conditions = list(conditionRule);

/** 解除条件：null 是解不掉；{variants} 是每次用其中一组。 */
const cancel = (value, at, report) => {
  if (value === null) return null;
  return Array.isArray(value) ? conditions(value, at, report) : object({ variants: list(conditions) })(value, at, report);
};

/** 除了时机，还要满足这些才会出现。 */
const needsRule = object({
  level: optional(levelRule),
  /** 敌人身上有、没有这个状态。 */
  status: optional(text),
  without: optional(text),
  /** 前面这么多次机会先跳过。 */
  skip: optional(whole),
});
const needs = optional(needsRule);
const range = { from: optional(percent, 100), to: optional(percent, 0), needs };

const TRIGGERS = {
  /** 一开战就直接发动，不出预兆。 */
  opening: { needs },
  hp: { percents: list(percent), needs },
  ct: range,
  every: { turns: number({ min: 1, integer: true }), offset: optional(whole, 0), ...range },
  turn: { turn: number({ min: 1, integer: true }), needs },
  /** name 是另一个预兆的名字；missed：只有没解掉时才接着来。 */
  after: { name: text, missed: optional(flag), needs },
  /** 我方打出的伤害或次数每累计到这么多，下回合就来。anyOf 里任何一条满足都算。 */
  dealt: { anyOf: conditions, once: optional(flag), needs },
  /** 全队一回合受到这么多伤害的下一回合。 */
  hurt: { amount: positive, needs },
  /** 计数到了这么多；at 是负数时，是降到这么多。resets：放完之后计数清零。 */
  level: { name: text, at: number(), resets: optional(flag), needs },
  /** 漏掉这么多次 CT 预兆。 */
  missed: { count: number({ min: 1, integer: true }), needs },
  /** 抢在攻击之前解掉 CT 预兆时，有几率出现。 */
  early: { chance: percent, needs },
  /** 过了这么多回合，而且 HP 在范围里。 */
  past: { turn: number({ min: 1, integer: true }), ...range },
  /** 没法自动判断，只能手动让它出现。 */
  special: { text, needs },
};

const trigger = (value, at, report) => {
  if (!Object.hasOwn(TRIGGERS, value?.type)) {
    report(at, `不认识的时机「${value?.type}」，可以用：${Object.keys(TRIGGERS).join('、')}`);
    return value;
  }
  return object({ type: text, ...TRIGGERS[value.type] })(value, at, report);
};

const hurt = object({
  target: oneOf(['all', 'random', 'single']),
  count: optional(number({ min: 1, integer: true })),
  /** 以敌人的一次普攻为 1。 */
  times: optional(positive),
  amount: optional(positive),
  maxHp: optional(percent),
  currentHp: optional(percent),
  ko: optional(flag),
  exceptLeader: optional(flag),
  pierce: optional(flag),
  /** 按这个计数翻倍。 */
  perLevel: optional(text),
  /** 按这个人身上的弱体数量翻倍。 */
  perDebuff: optional(flag),
  /** 计数都在范围里才有这份伤害。 */
  needs: optional(list(levelRule)),
});

/** 持续好几回合的预兆。 */
const lasting = object({
  turns: number({ min: 1, integer: true }),
  /** 期间敌人还打不打人。 */
  attacks: optional(flag, false),
  /** 期间敌人身上的状态。 */
  statuses: optional(list(effectRule), []),
  /** 每回合结束时发生的事。 */
  each: optional(list(effectRule), []),
  /** 对敌人用这几类技能会被反击。 */
  punish: optional(object({ skills: list(oneOf(Object.keys(SKILL_TYPES))), effects: list(effectRule) })),
});

const strike = object({
  ignoresCut: optional(flag),
  ignoresDefense: optional(flag),
  sureHit: optional(flag),
  noRevive: optional(flag),
  everyone: optional(flag),
  alsoAttacks: optional(flag),
  aim: optional(oneOf(['lowestHp', 'highestHp'])),
});

const omenFields = {
  name: text,
  names: optional(list(text)),
  when: (value, at, report) => (Array.isArray(value) ? list(trigger)(value, at, report) : trigger(value, at, report)),
  cancel,
  hurt: optional(list(hurt), []),
  /** 文字说明；没写 effects 时按它推测。 */
  effect: optional(text),
  effects: optional(list(effectRule)),
  strike: optional(strike),
  once: optional(flag, false),
  lasting: optional(lasting),
  /** 每出现这么多次，要求就再加一倍。 */
  harderEvery: optional(number({ min: 1, integer: true })),
};

const normalAttack = object({
  target: optional(oneOf(['all', 'random', 'single']), 'single'),
  /** 随机或单体时打几下。 */
  hits: optional(number({ min: 1, integer: true }), 1),
  da: optional(percent, 0),
  ta: optional(percent, 0),
});

/** Boss 身上的事件，见 foes.js。 */
export const FOE_EVENTS = {
  battleStart: '战斗开始',
  turnEnd: '每回合结束',
  special: '放了特殊技',
  missed: 'CT 预兆没解掉',
  cancelled: '预兆被解除',
  hp: 'HP 降到这些百分比',
  each: '我方每累计这么多',
  skill: '我方用技能',
  fatalChain: '我方用 FC',
};

const foeRule = object({
  on: oneOf(Object.keys(FOE_EVENTS)),
  /** on 是 hp 时用。 */
  percents: optional(list(percent)),
  /** on 是 each 时用：每满足一次这个条件就发生一次。 */
  each: optional(conditionRule),
  /** 只看这几个预兆。 */
  omens: optional(list(text)),
  when: optional(foeWhenRule),
  limit,
  effects,
});

/** 有名字的计数，例如「灭焰」。 */
const mark = object({
  name: text,
  /** 作用在敌人身上，还是我方全队身上。 */
  on: optional(oneOf(['foe', 'party']), 'foe'),
  start: optional(number(), 0),
  /** 开场随机是哪一级。 */
  startsRandom: optional(flag, false),
  min: optional(number(), 0),
  max: optional(number(), 10),
  /** 超过 max 之后回到 min，用来写轮流变换的形态。 */
  wraps: optional(flag, false),
  /** 每一级叫什么，例如形态的名字。 */
  labels: optional(record(text)),
  /** 每一级加多少，键见 mods.js 的 EXTRA_MODS 和 bonuses.js。 */
  perLevel: optional(record(number()), {}),
  /** 正好在这一级时加多少。 */
  mods: optional(record(record(number())), {}),
  /** 到了这一级时发生的事。 */
  reach: optional(list(object({ at: number(), effects })), []),
});

const phase = { attack: optional(positive), defense: optional(number({ min: 1 })), normal: optional(orNull(normalAttack)), ct: optional(number({ min: 1, integer: true })) };

const bossFields = {
  id: text,
  name: text,
  names: optional(list(text)),
  element: optional(oneOf([...REAL_ELEMENTS, 'none'])),
  hp: number({ min: 1 }),
  /** 普攻一下，打在有利属性的角色身上是多少。 */
  attack: optional(positive),
  defense: optional(number({ min: 1 })),
  /** 单次伤害封顶：660 万、1310 万，或者不封。 */
  ceiling: optional(oneOf(['low', 'high', 'none'])),
  /** 弱体耐性，百分比。 */
  resist: optional(number()),
  /** 对这些弱体免疫。 */
  immune: optional(list(text)),
  /** CT 要攒几格；null 是没有 CT。 */
  ct: optional(orNull(number({ min: 1, integer: true }))),
  /** 放了 HP 预兆之后 CT 不清零。 */
  keepsCt: optional(flag),
  /** null 是没有普攻。 */
  normal: optional(orNull(normalAttack)),
  /** HP 降到 below 以下之后改成什么样。 */
  phases: optional(list(object({ below: percent, ...phase })), []),
  marks: optional(list(mark), []),
  rules: optional(list(foeRule), []),
  /** 这个预兆结束之前，HP 不会低于 at%。 */
  locks: optional(list(object({ at: percent, until: text })), []),
  tips: optional(list(text), []),
  /** 哪些数值是假设的、哪些机制没有模拟。 */
  notes: optional(list(text), []),
  image,
};

const boss = object({ ...bossFields, omens: optional(list(object(omenFields)), []) });

/** 策略库里的 Boss 只要补充这些，见 boss-profiles.js。 */
export const profileRule = object({
  ...bossFields,
  id: optional(text),
  name: optional(text),
  hp: optional(number({ min: 1 })),
  /** 键是预兆的中文名，同名的写成「名字#第几条」。 */
  omens: optional(
    record(
      object({
        ...omenFields,
        name: optional(text),
        when: optional(omenFields.when),
        cancel: optional(cancel),
        hurt: optional(list(hurt)),
        once: optional(flag),
        /** 加在原有的每个时机上。 */
        needs,
        /** 在按文字推测的效果后面再加这些。 */
        extra: optional(list(effectRule)),
        /** 没有模拟的部分，省略时用文字里没认出来的。 */
        unknown: optional(list(text)),
      }),
    ),
    {},
  ),
});

/* ---------- 整个资料包 ---------- */

const pack = object({
  format: oneOf([FORMAT]),
  version: number({ max: VERSION }),
  name: optional(text, '未命名的资料包'),
  note: optional(text),
  characters: optional(list(character), []),
  weapons: optional(list(weapon), []),
  summons: optional(list(summon), []),
  bosses: optional(list(boss), []),
  /** 自己定义的状态，写法和状态表一样。 */
  statuses: optional(
    record(
      object({
        label: text,
        side: oneOf(['good', 'bad']),
        value: optional(number()),
        turns: optional(orNull(number({ min: 1, integer: true })), 3),
        uses: optional(number({ min: 1, integer: true })),
        /** 会累加的计数，最多几级。 */
        max: optional(number({ min: 1, integer: true })),
        unit: optional((value) => value),
        text: optional(text),
        /** 没有模拟的作用，照这里写的显示出来。 */
        unknown: optional(text),
        mods: optional(changes),
        flat: optional(changes),
        flags: optional(flags),
        foeFlags: optional(flags),
        lanes: optional(oneOf(['kind', 'self', 'side', 'reach', 'source', 'single'])),
        steps: optional(list(number())),
        odds: optional(list(number({ min: 0 }))),
        known: optional(flag),
        amount: optional(number()),
        byHp: optional(oneOf(['high', 'low'])),
        least: optional(number()),
        perTurn: optional(oneOf(['damage', 'loss', 'heal', 'charge', 'fill', 'vigor'])),
        foeValue: optional(number()),
        byDebuffs: optional(number({ min: 1 })),
      }),
    ),
    {},
  ),
});

/** 资料里所有的对象，连嵌套的一起。 */
function* walk(node) {
  if (typeof node !== 'object' || node === null) return;
  if (!Array.isArray(node)) yield node;
  for (const child of Object.values(node)) yield* walk(child);
}

/** Boss 里提到的预兆和计数都要存在，否则机制永远不会发动。 */
function checkBoss({ name, omens, rules, marks, locks }, problems) {
  const names = new Set(omens.flatMap((omen) => [omen.name, ...(omen.names ?? [])]));
  const mentioned = [...rules.flatMap((rule) => rule.omens ?? []), ...locks.map(({ until }) => until), ...omens.flatMap(({ when }) => [when].flat().flatMap((trigger) => (trigger.type === 'after' ? [trigger.name] : [])))];
  for (const other of new Set(mentioned)) if (!names.has(other.replace(/#\d+$/, ''))) problems.push(`Boss「${name}」：没有叫「${other}」的预兆`);

  const parts = [...walk([omens, rules, marks])];
  const changes = parts.filter(({ type, amount, set, at }) => type === 'level' && at === undefined && (amount !== undefined || set !== undefined));
  const levels = new Set([...marks, ...changes].map((mark) => mark.name));
  const needed = parts.flatMap(({ type, at, level, needs, perLevel, name: own }) => [
    type === 'level' && at !== undefined && own,
    level?.name,
    typeof perLevel === 'string' && perLevel,
    ...(Array.isArray(needs) ? needs.map((need) => need.name) : []),
  ]);
  for (const other of new Set(needed.filter(Boolean))) {
    if (!levels.has(other)) problems.push(`Boss「${name}」：没有叫「${other}」的计数，先在 marks 里写上，或者用效果让它增加`);
  }
}

/** 编号不能重复，用到的状态要认得。 */
function crossCheck(value, problems) {
  for (const [kind, label] of [['characters', '角色'], ['weapons', '武器'], ['summons', '召唤石'], ['bosses', 'Boss']]) {
    const seen = new Set();
    for (const { id, name } of value[kind]) {
      if (seen.has(id)) problems.push(`${label}「${name}」的编号「${id}」和前面的重复`);
      seen.add(id);
    }
  }
  const known = (id) => Object.hasOwn(STATUS_BOOK, id) || Object.hasOwn(value.statuses, id);
  for (const [kind, label] of [['characters', '角色'], ['summons', '召唤石'], ['weapons', '武器'], ['bosses', 'Boss']]) {
    for (const item of value[kind]) {
      for (const { type, status } of walk(item)) if (type === 'status' && !known(status)) problems.push(`${label}「${item.name}」：没有「${status}」这种状态`);
    }
  }
  for (const boss of value.bosses) checkBoss(boss, problems);
}

/* ---------- 补上没写的 ---------- */

/** 没写打几下的伤害打一下；没写倍率、上限的，按常见的算。 */
function fillDamage({ hits = 1, ...rest }) {
  const effect = { ...rest, hits };
  if ([effect.amount, effect.maxHp, effect.currentHp].some((value) => value !== undefined)) return effect;
  const typical = typicalPotency('skills', hits);
  return { ...effect, multiplier: effect.multiplier ?? typical.multiplier, cap: effect.cap ?? typical.cap, ...(effect.multiplier === undefined && { isGuess: true }) };
}

/** 一组效果里的也要补。 */
const fill = (effect) => (effect.effects ? { ...effect, effects: effect.effects.map(fill) } : effect.type === 'damage' ? fillDamage(effect) : effect);

/** 有 effects 就用，没有就按说明文字推测。 */
const effectsOf = ({ effects: written, text: words }, iconType) => (written ?? (words ? readSkillText(words, iconType) : [])).map(fill);

export function completeSkill(value) {
  const icon = SKILL_TYPES[value.type];
  const contents = Object.fromEntries(['states', 'choices'].flatMap((key) => (value[key] ? [[key, value[key].map((each) => ({ ...each, effects: effectsOf(each, icon) }))]] : [])));
  return { ...value, ...contents, effects: effectsOf(value, icon), isGuessed: !value.effects && Boolean(value.text) };
}

/** 奥义本身的伤害写在 multiplier 这几项里，不写就按常见的算；effects 是伤害以外的效果。 */
export function completeCa({ name = '奥义', multiplier, cap, hits = 1, element, plain, variants, grow, most, isGuess, ...rest } = {}) {
  const typical = typicalPotency('cas');
  // 奥义的说明里也写着「造成伤害」，那一份已经由倍率表示了。
  const extra = effectsOf(rest, SKILL_TYPES.damage).filter((effect) => rest.effects || effect.type !== 'damage');
  const power = { multiplier: multiplier ?? typical.multiplier, cap: cap ?? typical.cap, hits, element, plain, variants, grow, most, isGuess: isGuess ?? (multiplier === undefined || undefined) };
  return { name, ...Object.fromEntries(Object.entries(power).filter(([, value]) => value !== undefined)), effects: extra, ...(rest.text && { text: rest.text }) };
}

export const completePassive = (entry) => ({ ...entry, limit: entry.limit ?? {}, effects: entry.effects.map(fill) });

export const completeCharacter = ({ ca, skills = [], passives = [], ...rest }) => ({
  da: 7,
  ta: 3,
  chargeMax: 100,
  caCost: 100,
  leader: false,
  element: 'any',
  kinds: [],
  traits: [],
  ...rest,
  ca: completeCa(ca),
  skills: skills.map(completeSkill),
  passives: passives.map(completePassive),
});

/** 武器技能换成 grid.js 用的样子：现成的照表，自己写的是固定的数值。 */
function completeGridSkill({ use, level, aura: kind = null, mods, name = use && labelOf(skillList().get(use)), text: words = '' }) {
  const parts = [];
  if (use) parts.push({ ...skillList().get(use), level });
  if (mods) parts.push({ type: name ?? '自定义', aura: kind, gains: Object.entries(mods).map(([key, value]) => ({ key, value })), level });
  return { name: name ?? '', text: words, parts, unread: [] };
}

export const completeWeapon = ({ ca, skills = [], ...rest }) => ({ ...rest, skills: skills.map(completeGridSkill), ...(ca && { ca: completeCa(ca) }) });

export function completeSummon({ call, ...rest }) {
  const effects = call.effects ?? (call.text ? readCallText(call.text) : [{ type: 'damage', target: 'foes', hits: 1, element: rest.element }]);
  return { ...rest, call: { ...call, name: call.name ?? rest.name, effects: effects.map(fill) } };
}

/**
 * @typedef {ReturnType<typeof readPack>['pack']} Pack
 * @param {unknown} json
 * @returns {{pack: object|null, problems: string[]}} 有问题时 pack 是 null
 */
export function readPack(json) {
  if (json?.format !== FORMAT) return { pack: null, problems: [`这不是练习场的资料包：文件开头要有 "format": "${FORMAT}"`] };
  const { value, problems } = check(pack, json, '资料包');
  if (problems.length === 0) crossCheck(value, problems);
  if (problems.length > 0) return { pack: null, problems };
  return {
    pack: {
      ...value,
      characters: value.characters.map(completeCharacter),
      weapons: value.weapons.map(completeWeapon),
      summons: value.summons.map(completeSummon),
      bosses: value.bosses.map(({ omens, name, names = [name], ...rest }) => ({
        ...rest,
        guide: toGuideBoss({ id: rest.id, names, zh: name, hp: [rest.hp], tips: rest.tips, omens: omens.map(toLibraryOmen) }),
      })),
    },
    problems,
  };
}

/** 资料包里的预兆换成策略库的写法。 */
const toLibraryOmen = ({ name, names = [name], effect = '', ...omen }) => ({ ...omen, names: [...new Set([...names, name])], zh: name, effect });
