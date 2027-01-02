/**
 * 资料库里的角色、武器、召唤石 → 练习场能直接用的样子，格式见 pack.js。
 *
 * 英文说明已经由 ../library/ 读成效果；这里补上没写的数值，挑出奥义本身的那一下，
 * 把常驻的被动、自动发动的技能换成引擎认得的写法，并收好角色自己的状态。
 */
import { typicalPotency } from '../damage/infer.js';
import { ABSENT } from '../library/listed.js';
import { baseName, japaneseName } from '../library/match.js';
import { compact } from '../library/names.js';
import { richer } from '../library/own-status.js';
import { isSure, middle, usualPotency } from '../library/potencies.js';
import { versionLabel } from '../library/source.js';
import { slotsOf } from '../library/weapon-slots.js';
import { describeNeeds } from './conditions.js';
import { ALL } from './effects.js';
import { completeCa, completeCharacter, completePassive, completeSummon } from './pack.js';
import { STATUS_BOOK } from './status-book.js';

/* ---------- 效果 ---------- */

const isHit = ({ type, target }) => type === 'damage' && target !== 'self';
/** 固定伤害，或者按敌人 HP 算的伤害。 */
const isFixed = ({ amount, maxHp, currentHp, plain, multiplier, cap }) => [amount, maxHp, currentHp].some((value) => value !== undefined) || (plain && multiplier === undefined && cap !== undefined);
const scale = (value, percent = 0) => Math.round(value * (1 + percent / 100));

/** 条件变化的部分：倍率写的是范围时取中间，「奥义伤害 UP」直接乘进倍率。 */
function toVariant({ when, size: _, multiplier, most, cap, caDamage, caCap, ...change }, base) {
  const strength = multiplier === undefined ? undefined : middle({ multiplier, most });
  return compact({
    when,
    ...change,
    multiplier: strength ?? (caDamage && scale(base.multiplier, caDamage)),
    most,
    cap: cap ?? (caCap && scale(base.cap, caCap)),
  });
}

/** 一次伤害，没写的倍率和上限按常见的补上。 @param {'cas'|'skills'} book @param {string} [element] 没写属性时用这个 */
function toDamage({ size, caDamage, caCap, multiplier, most, cap, variants, ...effect }, book, element) {
  if (isFixed({ ...effect, multiplier, cap })) return compact({ ...effect, ...([effect.maxHp, effect.currentHp].some((value) => value !== undefined) ? { cap } : { amount: effect.amount ?? cap }) });
  const usual = usualPotency(size, book, effect.hits ?? 1);
  const known = middle({ multiplier, most });
  const base = { multiplier: scale(known ?? usual.multiplier, caDamage), cap: scale(cap ?? usual.cap, caCap) };
  const changed = variants?.map((variant) => toVariant(variant, base)).filter((variant) => Object.keys(variant).length > 1);
  return compact({ ...effect, ...base, most, element: effect.element ?? (effect.plain ? undefined : element), variants: changed?.length > 0 ? changed : undefined, isGuess: known === undefined || undefined });
}

/** @param {object[]} effects 读好的效果 @param {'cas'|'skills'} book */
const toEffects = (effects, book = 'skills', element = undefined) =>
  effects.map((effect) => {
    if (effect.effects) return { ...effect, effects: toEffects(effect.effects, book, element) };
    return isHit(effect) ? toDamage(effect, book, element) : effect;
  });

/** 连同一组一组的，里面全部的效果。 */
const flat = (effects) => effects.flatMap((effect) => (effect.effects ? flat(effect.effects) : effect));

/* ---------- 角色自己的状态 ---------- */

/** 资料里的几处合在一起：同一个状态留下写得最详细的。 @param {Record<string, object>[]} books */
export function mergeStatuses(books) {
  const merged = {};
  for (const [id, kind] of books.flatMap(Object.entries)) {
    const known = merged[id];
    const max = Math.max(known?.max ?? 0, kind.max ?? 0);
    merged[id] = { ...richer(known, kind), ...(max > 0 && { max }) };
  }
  return merged;
}

/** 效果、被动里提到状态的每一处：编号，以及当作计数时用到几级。 */
function* mentions(node) {
  if (typeof node !== 'object' || node === null) return;
  if (!Array.isArray(node)) {
    const { status, foeStatus, stack, levels, level, foeLevel, count, type } = node;
    // 「没有某个状态时」不说明它有等级。
    const isLeveled = (range) => range !== undefined && range.max !== 0;
    if (typeof status === 'string') yield { id: status, stack, isCounted: levels !== undefined || type === 'spend' || count > 1 || isLeveled(level) };
    if (typeof foeStatus === 'string') yield { id: foeStatus, isCounted: isLeveled(foeLevel) };
  }
  for (const child of Object.values(node)) yield* mentions(child);
}

/**
 * 补全只有英文名的状态：说明里只提到、没有单独解释的也要登记；会累加的写上最多几级。
 * @param {Record<string, object>[]} books 读说明时登记的
 * @param {object} used 用到状态的所有效果和被动
 */
function ownStatuses(books, used) {
  const own = mergeStatuses(books);
  const most = {};
  for (const { id, stack = 0, isCounted } of mentions(used)) {
    if (STATUS_BOOK[id]) continue;
    own[id] ??= { label: id.replace(/^w:/, ''), side: 'good', turns: null };
    most[id] ??= { stack: 0, isCounted: false };
    most[id] = { stack: Math.max(most[id].stack, stack), isCounted: most[id].isCounted || Boolean(isCounted) };
  }
  for (const [id, { stack, isCounted }] of Object.entries(most)) if (stack > 0 || isCounted) own[id] = { ...own[id], max: stack || ALL };
  return own;
}

/* ---------- 奥义 ---------- */

const isOfForm = (form) => (version) => form && version.form?.toLowerCase() === form.toLowerCase();
/** 奥义的各个版本，默认的排第一。写明了是哪种形态的，跟着技能的形态走。 */
function versionsOf({ versions, best }, form) {
  const first = versions.filter(isOfForm(form)).at(-1) ?? best;
  return first ? [first, ...versions.filter((version) => version !== first).reverse()] : [];
}

/** 突破到这个阶段时用的是哪个版本；比最早的还早的，用最早的。 */
function versionAt({ versions }, form, stage) {
  const own = versions.filter(isOfForm(form));
  const list = own.length > 0 ? own : versions;
  return list.findLast((version) => version.stage <= stage) ?? list[0];
}

/**
 * 认出来的角色用的是哪种形态、哪个奥义版本，换成 options。
 * @param {{forms: {label: string}[], ca: object}} reading
 * @param {{form: number, version: string}} source 见 ../library/source.js
 * @param {number} [stage] 实际突破到了哪个阶段，见 ../library/read-summons.js 的 stageAt；写了就照它选版本
 */
export function optionsFrom({ forms, ca }, { form, version }, stage) {
  const label = forms[form]?.label;
  const used = stage === undefined ? ca.versions[Number(version)] : versionAt(ca, label, stage);
  return [form, Math.max(0, versionsOf(ca, label).indexOf(used))];
}

/** 一定会有的那几组拆开，方便找出奥义本身的伤害。 */
const open = (effects) => effects.flatMap((effect) => (effect.type === 'group' && isSure(effect, 'cas') ? open(effect.effects) : effect));

/** 奥义本身是威力最大的那一下，其余的伤害算追加。 @param {object[]} [added] 武器技能另外加在奥义后面的效果 */
function toCa({ name }, version, element, added = []) {
  if (!version) return undefined;
  const effects = open(version.effects);
  const strengthOf = (effect) => (isHit(effect) && !isFixed(effect) ? toDamage(effect, 'cas').multiplier : -1);
  const strengths = effects.map(strengthOf);
  const main = effects[strengths.indexOf(Math.max(0, ...strengths))];
  const { type: _, target: __, when, ...power } = main ? toDamage(main, 'cas', element) : { multiplier: 0, cap: typicalPotency('cas').cap };
  return completeCa({ name: version.title ?? name, ...power, text: version.text, effects: toEffects([...effects.filter((effect) => effect !== main), ...added], 'skills', element) });
}

/** 奥义槽要攒到多少才能放；大多写在被动里，也有写在奥义里的。 */
function caCostOf(version, passives) {
  const written = /\bonly (?:use CA|be used) when charge bar is at (\d+)%/i.exec(version?.text)?.[1];
  return Math.max(100, Number(written ?? 0), ...passives.map(({ caCost = 0 }) => caCost));
}

/* ---------- 技能和被动 ---------- */

/** 技能的颜色：红色打伤害，绿色回复，蓝色弱体，其余是黄色。 */
function kindOf(effects) {
  const all = flat(effects);
  if (all.some(isHit)) return 'damage';
  if (all.some(({ type }) => ['heal', 'cleanse', 'revive'].includes(type))) return 'heal';
  return all.some(({ type, target = '' }) => ['status', 'dispel', 'ct', 'randomStatus'].includes(type) && target.startsWith('foe')) ? 'debuff' : 'buff';
}

const contentFrom = ({ name, text, effects, when, needs, reuse }) => compact({ name, text, when, needs, reuse, effects: toEffects(effects) });

/** @param {import('../library/library.js').SkillReading} reading */
function toSkill({ name, text, effects, cooldown, marks, states, choices = [], needs, reuse, kind }) {
  // 「不能再次使用」和「某某时可以再用」都写了的，按能用算。
  const isOnce = marks.has('once') && !marks.has('again');
  return compact({
    name,
    text,
    type: kind ?? kindOf([...effects, ...choices.flatMap((choice) => choice.effects)]),
    recast: cooldown.recast ?? 0,
    opening: cooldown.opening,
    uses: isOnce ? 1 : undefined,
    linked: marks.has('linked') || undefined,
    needs,
    reuse,
    effects: toEffects(effects),
    states: states?.map(contentFrom),
    choices: choices.length > 0 ? choices.map(contentFrom) : undefined,
  });
}

/** 这些效果和被动会附加哪些状态。 */
function* givenBy(node) {
  if (typeof node !== 'object' || node === null) return;
  if (node.type === 'status') yield node.status;
  for (const child of Object.values(node)) yield* givenBy(child);
}

/**
 * 使用条件里写的状态，没有哪里会附加的，在练习场里永远满足不了：不拦着，只写出来。
 * @returns {(content: {needs?: object[], effects: object[]}) => object}
 */
function easer(body, statuses) {
  const given = new Set(givenBy(body));
  const canHold = (status, level) => status === undefined || level?.max === 0 || Boolean(STATUS_BOOK[status]) || given.has(status);
  const isPossible = ({ status, level, foeStatus, foeLevel }) => canHold(status, level) && canHold(foeStatus, foeLevel);
  return ({ needs = [], effects, ...content }) => {
    const [kept, dropped] = [needs.filter(isPossible), needs.filter((need) => !isPossible(need))];
    return compact({ ...content, needs: kept.length > 0 ? kept : undefined, effects: dropped.length > 0 ? [...effects, { type: 'note', text: describeNeeds(dropped, statuses) }] : effects });
  };
}

/** 会自己发动的技能，换成发动它的被动。每回合最多一次，是假设。 */
const autoPassives = (skills) =>
  skills.flatMap(({ name, effects }, i) => {
    const on = flat(effects).find(({ type }) => type === 'auto')?.on;
    return on ? { name, on, limit: { perTurn: 1 }, effects: [{ type: 'cast', target: 'self', skill: i + 1 }] } : [];
  });

/** 被动分成三种：某个时刻发动的，常驻的，和没读懂的。 */
function splitPassives(passives) {
  const events = [];
  const traits = [];
  const unread = [];
  for (const { name, traits: read, unread: lines } of passives) {
    if (lines.length > 0) unread.push({ name, lines });
    for (const { on, limit = {}, effects, ...trait } of read) {
      if (on) events.push(compact({ name, on, ...trait, limit, effects: toEffects(effects) }));
      else traits.push({ name, ...trait });
    }
  }
  return { events, traits, unread };
}

/* ---------- 角色 ---------- */

/** 这个等级学会了没有，「Lvl 1 (enhanced at Lvl 75)」是一开始就有。不知道几级的，当作都学会了。 */
const learnedAt = (level = Infinity) => ({ learned = '' }) => !(Number(/^Lvl (\d+)/i.exec(learned)?.[1]) > level);

/**
 * @param {number[]} options 第几种形态，第几个奥义版本
 * @param {import('../library/listed.js').Measures} [measures] 实际练到什么程度，没写的按练满的算
 */
export function characterFrom(entry, reading, id, [form = 0, version = 0] = [], { level, attack = entry.attack, hp = entry.hp } = {}) {
  const { label, skills: all } = reading.forms[form] ?? reading.forms[0] ?? { label: '', skills: [] };
  const skills = all.filter(learnedAt(level));
  const known = reading.passives.filter(learnedAt(level));
  const versions = versionsOf(reading.ca, label);
  const chosen = versions[version] ?? versions[0];
  const { events, traits, unread } = splitPassives(known);
  const body = {
    ca: chosen && { ...toCa(reading.ca, chosen, undefined), needs: chosen.needs },
    skills: skills.map(toSkill),
    passives: [...autoPassives(skills), ...events],
    traits,
  };
  const books = [chosen?.own ?? {}, ...skills.flatMap(({ own, states = [], choices = [] }) => [own, ...[...states, ...choices].map((each) => each.own)]), ...known.map(({ own }) => own)];
  const statuses = ownStatuses(books, body);
  const ease = easer(body, statuses);
  const { needs: caNeeds, ...ca } = body.ca ? ease(body.ca) : {};
  return completeCharacter({
    id,
    name: japaneseName(entry.name),
    entry: entry.id,
    element: entry.element,
    race: entry.race,
    kinds: entry.kinds,
    attack,
    hp,
    da: entry.da ?? 7,
    ta: entry.ta ?? 3,
    chargeMax: Math.max(100, ...known.map(({ chargeMax = 0 }) => chargeMax)),
    caCost: caCostOf(chosen, known),
    ...(chosen?.cost && { caBy: chosen.cost }),
    ...((chosen?.marks.has('forced') || known.some(({ caForced }) => caForced)) && { caForced: true }),
    ...(caNeeds && { caNeeds }),
    ...body,
    ca: body.ca && ca,
    skills: body.skills.map(({ states, ...skill }) => ({ ...ease(skill), ...(states && { states: states.map(ease) }) })),
    unread,
    statuses,
  });
}

/* ---------- 武器 ---------- */

/** 有的技能要数同系列的武器有几把：Militis 系列看名字，Epic 系列看技能。 */
const seriesOf = ({ id }, skills) => [id.endsWith('_Militis') && 'militis', skills.some(({ parts }) => parts.some(({ type }) => type === 'Grand Epic')) && 'epic'].filter(Boolean);

/** 技能里像角色的被动那样发动的部分，换成引擎认得的写法。 */
function toGridSkill({ held, ca: _, ...skill }) {
  if (!held) return skill;
  const { events, traits } = splitPassives([{ name: skill.name, traits: held.traits, unread: [] }]);
  return { ...skill, held: { passives: events.map(completePassive), traits, isMainOnly: held.isMainOnly } };
}

/**
 * @param {number[]} options 每格技能选的是第几种，还没解锁的是 ABSENT
 * @param {import('../library/listed.js').Measures} [measures]
 */
export function weaponFrom(entry, reading, id, options = [], { skillLevel = entry.skillLevel, attack = entry.attack, hp = entry.hp } = {}) {
  const chosen = slotsOf(reading.skills).flatMap((slot, i) => (options[i] === ABSENT ? [] : [slot[options[i]] ?? slot[0]]));
  const skills = chosen.map(toGridSkill);
  const version = reading.ca?.best;
  const bonuses = chosen.flatMap(({ ca: bonus }) => bonus ?? []);
  const ca = version && toCa(reading.ca, version, entry.element, bonuses.flatMap(({ effects }) => effects));
  return compact({
    id,
    name: entry.name,
    entry: entry.id,
    element: entry.element,
    kind: entry.kind,
    attack,
    hp,
    skillLevel,
    series: seriesOf(entry, chosen),
    skills,
    ca,
    statuses: ownStatuses([version?.own ?? {}, ...bonuses.map(({ own }) => own)], [ca, skills.map(({ held }) => held)]),
  });
}

/* ---------- 召唤石 ---------- */

/** 突破到哪个阶段，读说明的时候已经照着取了。 @param {import('../library/listed.js').Measures} [measures] */
export function summonFrom(entry, { aura, subAura, call }, id, _options = [], { attack = entry.attack, hp = entry.hp } = {}) {
  const effects = call.text ? toEffects(call.effects, 'skills', entry.element) : [{ type: 'note', text: '资料里没有写召唤效果' }];
  return completeSummon({
    id,
    name: entry.name,
    entry: entry.id,
    element: entry.element,
    attack,
    hp,
    aura: aura.lines,
    subAura: subAura.lines,
    call: { name: entry.name, text: call.text, effects, recast: call.recast === undefined ? 9 : call.recast, opening: call.opening ?? 0 },
    unread: [...aura.unread, ...subAura.unread].length > 0 ? [{ name: '加护', lines: [...aura.unread, ...subAura.unread] }] : [],
    statuses: ownStatuses([call.own], effects),
  });
}

/* ---------- 可以选的样子 ---------- */

const FROM = { characters: characterFrom, weapons: weaponFrom, summons: summonFrom };

/**
 * @param {'characters'|'weapons'|'summons'} kind
 * @param {ReturnType<typeof import('../library/library.js').createLibrary>} library
 * @param {string} entryId 资料库里的编号
 * @param {string} id 在编队里用的编号，见 ../library/listed.js
 * @param {number[]} options
 * @param {import('../library/listed.js').Measures} [measures]
 * @param {string} [name] 显示成这个名字，省略时照资料库的。角色是哪个版本，游戏里的名字看不出来，照旧写在后面
 */
export function itemFrom(kind, library, entryId, id, options, measures = {}, name = undefined) {
  const entry = library.find(kind, entryId);
  const version = kind === 'characters' ? entry?.name.slice(baseName(entry.name).length) : '';
  return entry && FROM[kind](name ? { ...entry, name: name + version } : entry, library.read(kind, entryId, measures.stage), id, options, measures);
}

/**
 * 同一件东西有几种样子可以选：角色的形态和奥义版本、武器每格技能换成哪一种。
 * 顺序和 options 一致；只有一种的也在里面，界面上不用显示。
 * @returns {{label: string, choices: string[]}[]}
 */
export function optionsOf(kind, library, entryId, [form = 0] = []) {
  const reading = library.read(kind, entryId);
  if (!reading || kind === 'summons') return [];
  if (kind === 'weapons') return slotsOf(reading.skills).map((slot, i) => ({ label: `技能 ${i + 1}`, choices: slot.map(({ name, isGate }) => (isGate ? '还没选钥匙' : name.replace(/ \(alternate.*\)$/i, ''))) }));
  const { forms, ca } = reading;
  return [
    { label: '形态', choices: forms.map(({ label }) => label) },
    { label: '奥义', choices: versionsOf(ca, forms[form]?.label).map(versionLabel) },
  ];
}
