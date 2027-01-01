/**
 * 把预兆的解除条件文本解析成结构化条件。
 *
 * 游戏服务器只给一句显示用的文字（`interrupt_display_text`），没有结构化字段，
 * 所以这里靠关键词和数字的单位来判断。认不出来的条件会标成 `unknown`，
 * 由玩家在面板上指定一次，之后同样句式都会按指定的规则处理。
 */
import { digitizeKanji, findNumbers, normalizeText, textPattern } from './text.js';
import { findStatuses } from './statuses.js';

/**
 * @typedef {object} Condition
 * @property {string} kind         见 KINDS
 * @property {number} need         文本写的目标数量
 * @property {number} [done]       文本自带的进度（`12/40` 里的 12）
 * @property {boolean} [countdown] 文本写的是「还差多少」
 * @property {boolean} [perTurn]   只统计一个回合之内的量
 * @property {string} [source]     伤害来源：any / skill / ca / attack / plain
 * @property {number} [threshold]  单次伤害至少要达到多少才计数
 * @property {string[]} [statuses] 指定的弱体状态
 * @property {string} [skillType]  指定的技能类型：damage / heal / buff / debuff
 * @property {boolean} [cleared]   文本表示已经达成
 */

/** 条件种类。`amount` 表示目标是伤害量，其余都是次数。 */
export const KINDS = {
  hits: { label: '命中' },
  damage: { label: '伤害', amount: true },
  debuff: { label: '弱体命中' },
  status: { label: '指定弱体' },
  dispel: { label: '驱散强化' },
  caCount: { label: '发动奥义' },
  skillUse: { label: '使用技能' },
  ta: { label: '三连击' },
  attackAction: { label: '攻击行动' },
  elements: { label: '不同属性的伤害' },
  chainBurst: { label: '奥义连锁' },
  fatalChain: { label: 'FC' },
  summon: { label: '召唤' },
  heal: { label: '回复' },
  /** 不用解，等几回合就会结束。 */
  wait: { label: '经过回合' },
  unknown: { label: '未识别的条件' },
};

const WORDS = {
  damage: /ダメージ|アビダメ|奥義ダメ|伤害|傷害|\bdamage\b|\bdmg\b/i,
  hit: /ヒット|命中|\bhits?\b|攻撃|攻击/i,
  skill: /アビリティ|アビ(?!リ)|スキル|技能|\bskills?\b|\babilit(?:y|ies)\b/i,
  ca: /奥義|奥义|\bcharge attacks?\b|\bC\.?A\.?s?\b/i,
  debuff: /弱体(?!アビ|技能)|弱化(?!技能)|デバフ|减益|\bdebuffs?\b(?! (?:skills?|abilit))/i,
  dispel: /ディスペル|強化効果[^/]{0,12}(?:無効|消去|解除|はがす)|(?:驱散|消除|解除|消去)[^/]{0,8}(?:强化|增益|buff)|\bdispel|\bremov\w*[^/]{0,12}\bbuffs?\b/i,
  ta: /トリプルアタック|三连击|三連撃|\btriple attacks?\b|\bTAs?\b/i,
  fatalChain: /フェイタルチェイン|フェイテッドチェイン|宿命(?:锁链|连锁)|\bfat(?:al|ed) chains?\b|\bFC\b/i,
  chainBurst: /チェインバースト|奥义(?:连锁|连击)|\bchain bursts?\b/i,
  attack: /通常攻撃|普通攻击|普攻|\bnormal attacks?\b/i,
  attackAction: /攻撃行動|攻击行动|\battack actions?\b/i,
  elements: /[種种]類?(?:以上)?(?:の|的)?(?:異なる|不同(?:的)?)?属性|属性[^/]{0,4}[種种]類|\b(?:different|separate|unique) elements?\b|\btypes? of elemental\b/i,
  wait: /ターン(?:が)?経過|经过[^/]{0,4}回合|回合(?:后|经过)|\bturns? (?:pass|elapse|later)|\bafter \d+ turns?\b/i,
  plain: /無属性|无属性|\bplain\b/i,
  summon: /召喚|召唤|\bsummon/i,
  heal: /回復|回复|恢复|\bheal/i,
  cleared: /達成|完了|クリア|已完成|\bcomplete|\bcleared?\b|\bachieved\b/i,
};

const SKILL_TYPES = [
  { type: 'damage', words: /(?:攻撃|ダメ(?:ージ)?|攻击|伤害)(?:系)?(?:アビ|技能)|\b(?:damage|attack) (?:skill|abilit)/i },
  { type: 'heal', words: /(?:回復|回复|恢复)(?:系)?(?:アビ|技能)|\bhealing (?:skill|abilit)/i },
  { type: 'buff', words: /(?:強化|强化)(?:系)?(?:アビ|技能)|\bbuff(?:ing)? (?:skill|abilit)/i },
  { type: 'debuff', words: /(?:弱体|弱化)(?:系)?(?:アビ|技能)|\bdebuff(?:ing)? (?:skill|abilit)/i },
];

/** 次数不会上万，所以达到这个数就当作伤害量。 */
const MIN_AMOUNT = 10000;

const TURN_AFTER = /^\s*(?:ターン|回合|T(?![a-z])|turns?\b)/i;
const COUNTDOWN_BEFORE = /(?:あと|残り|还差|还需|剩余|剩下)\s*$/;
const COUNTDOWN_AFTER = /^\s*(?:more\b|left\b|remaining\b)/i;
const PER_TURN = /(?<!\d)1\s*(?:ターン(?:中|に|で|の間)|回合(?:内|中))|同一回合|\b(?:in|within) (?:1|one|a single|the same) turn\b/i;

/** 「3回攻撃4回」是三连击 4 次：前面的数字说的是连击几下，不是目标。二连击之类的没有对应的种类，留给玩家指定。 */
const COMBO = /([2-4])回(?:攻撃|攻击)(?=\s*\d+\s*[回次])/;
const spellOutCombo = (text) => text.replace(COMBO, (_, swings) => (swings === '3' ? 'トリプルアタック' : ''));

/** 把数字按角色分开：进度、次数、伤害量；回合数和百分比不参与。 */
function classifyNumbers(text) {
  const result = { counts: [], amounts: [], progress: null, countdown: false };
  const numbers = findNumbers(text);
  for (let i = 0; i < numbers.length; i += 1) {
    const number = numbers[i];
    const next = numbers[i + 1];
    const after = text.slice(number.end);

    if (TURN_AFTER.test(after) || /^\s*%/.test(after)) continue;
    if (COUNTDOWN_BEFORE.test(text.slice(0, number.start)) || COUNTDOWN_AFTER.test(after)) result.countdown = true;

    if (next && /^\s*\/\s*$/.test(text.slice(number.end, next.start))) {
      result.progress = { done: number.value, total: next.value };
      i += 1;
    } else {
      (number.value >= MIN_AMOUNT ? result.amounts : result.counts).push(number.value);
    }
  }
  return result;
}

function pickNeed(candidates, progress, fallback) {
  return candidates[0] ?? progress?.total ?? fallback;
}

function countCondition(kind, numbers, extra = {}) {
  return { kind, need: pickNeed(numbers.counts, numbers.progress, 1), ...extra };
}

/** 伤害类条件：只有伤害量 → 总伤害；只有次数 → 命中数；两者都有 → 达到门槛的命中数。 */
function damageCondition(source, numbers) {
  const { counts, amounts, progress } = numbers;
  if (amounts.length > 0 && (counts.length > 0 || (progress && progress.total < MIN_AMOUNT))) {
    // 「1回200万以上のダメージを10回」里的「1回」只是说单次，真正的次数是最大的那个。
    const need = counts.length > 0 ? Math.max(...counts) : progress.total;
    return { kind: 'hits', source, threshold: amounts[0], need };
  }
  if (amounts.length > 0 || (progress && progress.total >= MIN_AMOUNT)) {
    return { kind: 'damage', source, need: pickNeed(amounts, progress) };
  }
  if (counts.length > 0 || progress) {
    return { kind: 'hits', source, need: pickNeed(counts, progress) };
  }
  return null;
}

function classify(text, numbers) {
  const has = (word) => WORDS[word].test(text);
  const hasAmount = numbers.amounts.length > 0 || numbers.progress?.total >= MIN_AMOUNT;

  if (has('fatalChain')) return countCondition('fatalChain', numbers);
  if (has('chainBurst') && !hasAmount) return countCondition('chainBurst', numbers);
  if (has('dispel')) return countCondition('dispel', numbers);
  if (has('ta')) return countCondition('ta', numbers);
  if (has('attackAction')) return countCondition('attackAction', numbers);
  if (has('elements') && !hasAmount) return countCondition('elements', numbers);

  const statuses = findStatuses(text);
  if (statuses.length > 0) return countCondition('status', numbers, { statuses });

  if (has('skill') && !has('debuff')) {
    const skillType = SKILL_TYPES.find(({ words }) => words.test(text))?.type;
    if (has('damage') && !skillType) return damageCondition('skill', numbers);
    return countCondition('skillUse', numbers, skillType ? { skillType } : {});
  }
  if (has('debuff')) return countCondition('debuff', numbers);
  if (has('ca')) {
    return has('damage') && hasAmount ? damageCondition('ca', numbers) : countCondition('caCount', numbers);
  }
  if (has('summon')) return countCondition('summon', numbers);
  if (has('damage') || has('hit') || has('plain')) {
    const source = has('plain') ? 'plain' : has('attack') ? 'attack' : 'any';
    return damageCondition(source, numbers);
  }
  if (has('heal')) return countCondition('heal', numbers);
  if (has('wait')) return { kind: 'wait', need: turnsIn(text) };
  return null;
}

/** @returns {Condition} */
function parseCondition(raw) {
  const text = spellOutCombo(raw);
  const numbers = classifyNumbers(text);
  const condition = classify(text, numbers) ?? { kind: 'unknown', need: 1 };
  if (numbers.progress) condition.done = numbers.progress.done;
  if (numbers.countdown) condition.countdown = true;
  if (PER_TURN.test(text)) condition.perTurn = true;
  if (WORDS.cleared.test(text)) condition.cleared = true;
  return condition;
}

function turnsIn(text) {
  return findNumbers(text).find(({ end }) => TURN_AFTER.test(text.slice(end)))?.value ?? 1;
}

/** 「6ターン以内に」之类的期限；只有一回合的不算，那本来就是当回合要完成的。 */
function turnLimitOf(text) {
  const limit = findNumbers(text).find(({ value, end }) => value > 1 && TURN_AFTER.test(text.slice(end)));
  return limit?.value ?? null;
}

const OR_SEPARATOR = /\s*(?:または|もしくは|あるいは|或者|或|いずれか|\bor\b(?!\s+(?:more|higher|greater|above|over)))\s*/i;

function splitAlternatives(text) {
  return text.split(OR_SEPARATOR).filter((part) => part.length > 0);
}

/**
 * @typedef {object} Rule 玩家手动指定的条件含义
 * @property {Pick<Condition, 'kind'|'source'>} condition
 * @property {number} numberIndex 目标数量是文本里的第几个数字
 */

/** 手动指定时可以选的含义。 */
export const MANUAL_CONDITIONS = [
  { kind: 'hits', source: 'any' },
  { kind: 'hits', source: 'skill' },
  { kind: 'damage', source: 'any' },
  { kind: 'damage', source: 'skill' },
  { kind: 'damage', source: 'ca' },
  { kind: 'damage', source: 'attack' },
  { kind: 'damage', source: 'plain' },
  { kind: 'debuff' },
  { kind: 'dispel' },
  { kind: 'skillUse' },
  { kind: 'caCount' },
  { kind: 'ta' },
  { kind: 'attackAction' },
  { kind: 'elements' },
  { kind: 'chainBurst' },
  { kind: 'fatalChain' },
  { kind: 'summon' },
  { kind: 'heal' },
];

function applyRule(rule, text) {
  const condition = { ...rule.condition, need: findNumbers(text)[rule.numberIndex]?.value ?? 1 };
  const { progress } = classifyNumbers(text);
  if (progress) condition.done = progress.done;
  return condition;
}

/**
 * 解析一条解除条件。多个写法用「或」连接时，满足其中任意一个即可。
 * @param {string} raw 游戏给的原始文本
 * @param {Record<string, Rule>} [rules] 玩家指定的规则，以 key 为键
 * @returns {{raw: string, key: string, anyOf: Condition[], turnLimit: number|null}}
 */
export function parseRequirement(raw, rules = {}) {
  const display = normalizeText(raw);
  const text = digitizeKanji(display);
  const key = textPattern(text);
  const rule = Object.hasOwn(rules, key) ? rules[key] : null;
  const anyOf = rule ? [applyRule(rule, text)] : splitAlternatives(text).map(parseCondition);
  return {
    raw: display,
    key,
    anyOf: anyOf.length > 0 ? anyOf : [{ kind: 'unknown', need: 1 }],
    turnLimit: anyOf.some(({ kind }) => kind === 'wait') ? null : turnLimitOf(text),
  };
}
