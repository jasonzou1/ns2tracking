/**
 * 把策略库里「没解掉会怎样」的文字变成效果。
 *
 * 文字是我们自己写的，说法比较固定，所以一条规则对应一种说法。对不上的部分不会丢掉，
 * 放在 unknown 里，界面上注明没有模拟。攻略没写幅度的，用状态表里的常见值。
 */
import { ELEMENTS } from '../elements.js';
import { ALL } from './effects.js';

/**
 * @typedef {object} Interpreted
 * @property {object[]} effects 见 effects.js
 * @property {Strike} strike
 * @property {string[]} unknown 没有模拟的部分
 *
 * @typedef {object} Strike 这一下伤害的特点
 * @property {boolean} [ignoresCut]     无视全属性减伤
 * @property {boolean} [ignoresDefense] 无视防御上升
 * @property {boolean} [sureHit]        不能回避
 * @property {boolean} [noRevive]       倒下的不能复活
 * @property {boolean} [everyone]       打到后备队员
 * @property {boolean} [alsoAttacks]    之后还会普攻
 * @property {'lowestHp'|'highestHp'} [aim] 单体攻击打谁，省略是随机
 */

const ELEMENT_BY_LABEL = Object.fromEntries(Object.entries(ELEMENTS).map(([element, { label }]) => [label, element]));
const byLength = (words) => words.sort((a, b) => b.length - a.length).join('|');

/* ---------- 「攻击、防御下降」这一类：几个名词共用一个变化 ---------- */

/** 名词 → 上升、下降时各是什么状态。 */
const NOUNS = {
  攻击: ['atkUp', 'atkDown'],
  伤害: ['amplify', null],
  防御: ['defUp', 'defDown'],
  攻防: [['atkUp', 'defUp'], ['atkDown', 'defDown']],
  二连击率: ['daUp', 'multiDown'],
  三连击率: ['taUp', 'multiDown'],
  连击率: ['multiUp', 'multiDown'],
  回复量: ['healingUp', 'healingDown'],
  弱体耐性: ['resistUp', 'resistDown'],
  奥义槽上升量: ['chargeGainUp', 'chargeGainDown'],
  上升量: ['chargeGainUp', 'chargeGainDown'],
};
const NOUN = `(?:[${Object.keys(ELEMENT_BY_LABEL).join('')}]属性(?:攻击|防御)|${byLength(Object.keys(NOUNS))})`;
const CHANGES = new RegExp(`(${NOUN}(?:(?:、|和)${NOUN})*)(累积|永久|大幅)?(上升|下降)(?: ?(\\d+) 回合)?`, 'g');
/** 「累积」每次变化得少一些，最多叠这么多次。 */
const GROWING = { value: 10, stack: 5, turns: null };
/** 「大幅」没写多少时的数值。 */
const STRONG = 50;

function changesOf([, nouns, manner, direction, turns], side) {
  return nouns.split(/、|和/).flatMap((noun) => {
    const elemental = /^(.)属性(攻击|防御)$/.exec(noun);
    const isUp = direction === '上升';
    const ids = elemental ? `element${elemental[2] === '攻击' ? 'Atk' : 'Def'}${isUp ? 'Up' : 'Down'}` : NOUNS[noun][isUp ? 0 : 1];
    return [ids].flat().map((status) =>
      toStatus(status, side, {
        ...(elemental && { element: ELEMENT_BY_LABEL[elemental[1]] }),
        ...(manner === '累积' && GROWING),
        ...(manner === '永久' && { turns: null, fixed: true }),
        ...(manner === '大幅' && { value: STRONG }),
        ...turnsIn(turns),
      }),
    );
  });
}

/* ---------- 其他说法 ---------- */

/** 作用对象：谁，几个人。 */
const aimAt = ({ target, people }) => ({ target, ...(people && { people }) });
const toStatus = (status, side, rest = {}) => ({ type: 'status', status, ...aimAt(side), ...rest });
const turnsIn = (words) => (words ? { turns: Number(words) } : {});
const forever = { turns: null, fixed: true };
/** 「（永久）」或者写明的回合数。 */
const lastingFor = (words, turns) => (words.includes('永久') ? forever : turnsIn(turns));

/** 有专门名字的弱体，后面可以跟说明和回合数。 */
const NAMED = {
  灼热: 'burn',
  猛毒: 'venom',
  毒: 'poison',
  腐败: 'decay',
  裂伤: 'laceration',
  窒息: 'suffocation',
  水牢: 'waterPrison',
  绝命: 'doom',
  暗闇: 'blind',
  容易打空: 'blind',
  魅了: 'charm',
  错乱: 'confusion',
  麻痹: 'paralyze',
  气绝: 'stun',
  衰弱: 'weaken',
  行动迟缓: 'freeze',
  影缚: 'shadow',
  恐惧: 'terror',
  技能封印: 'noSkill',
  封技能和奥义: ['noSkill', 'noCa'],
  奥义封印: 'noCa',
  虚脱: 'exhaustion',
  强压: 'noHeal',
  诅咒: 'curse',
  不死族: 'undead',
};

/** 括号里写了每回合掉多少、几回合后倒下，就用它。 */
function strengthIn(note = '') {
  const [, percent] = /每回合掉 (\d+)% 最大 HP/.exec(note) ?? [];
  const [, charge] = /每回合 -(\d+)%/.exec(note) ?? [];
  const [, turns] = /^(\d+) 回合后倒下/.exec(note) ?? [];
  return { ...(percent && { value: Number(percent) }), ...(charge && { value: -Number(charge) }), ...turnsIn(turns) };
}

/** 我方中的效果。前面的规则先认，所以说得具体的放在前面。 */
const PARTY_RULES = [
  { words: /给我方 (\d+) 个、给敌人 (\d+) 个随机效果/g, build: ([, ours, theirs]) => [
    { type: 'randomStatus', side: 'bad', target: 'party', count: Number(ours), fixed: true },
    { type: 'randomStatus', side: 'good', target: 'self', count: Number(theirs), fixed: true },
  ] },
  { words: new RegExp(`(?:中|附加)?(${byLength(Object.keys(NAMED))})(?:（([^）]*)）)?(?: ?(\\d+) 回合)?`, 'g'),
    build: ([, name, note, turns], side) => [NAMED[name]].flat().map((id) => toStatus(id, side, { ...strengthIn(note), ...turnsIn(turns) })) },
  { words: /奥义槽不再上升(?: ?(\d+) 回合)?/g, build: ([, turns], side) => [toStatus('noCharge', side, turnsIn(turns))] },
  { words: /奥义槽(?: -(\d+)%|下降)/g, build: ([, amount = 50], side) => [{ type: 'charge', ...aimAt(side), amount: -amount }] },
  { words: /FC 槽 -(\d+)%/g, build: ([, amount]) => [{ type: 'gauge', amount: -amount }] },
  { words: /技能变慢|全队技能 CD \+(\d+) 回合/g, build: ([, amount = 1], side) => [{ type: 'recast', ...aimAt(side), amount: Number(amount) }] },
  { words: /接下来 (\d+) 个强化无效/g, build: ([, uses], side) => [toStatus('buffBlock', side, { uses: Number(uses) })] },
  { words: /消除 (\d+) 个强化/g, build: ([, count], side) => [{ type: 'dispel', ...aimAt(side), count: Number(count) }] },
  { words: /强化(?:全部)?(?:消除|无效)/g, build: (_, side) => [{ type: 'dispel', ...aimAt(side), count: ALL }] },
  { words: /(每被打中一次)?强化(?:时间)?缩短(?: ?(\d+) 回合)?/g, build: ([, perHit, turns = 2], side) => [
    { type: 'shorten', ...aimAt(side), turns: Number(turns), ...(perHit && { perHit: true }) },
  ] },
  { words: /受到的(?:([火水土风光暗])、)?([火水土风光暗])伤害增加/g, build: ([, first, second], side) =>
    [first, second].filter(Boolean).map((label) => toStatus('elementDefDown', side, { element: ELEMENT_BY_LABEL[label], turns: null })) },
  { words: /受到的伤害(?:大增|增加)/g, build: (_, side) => [toStatus('takenUp', side)] },
  { words: /穿孔（防御大降/g, build: (_, side) => [toStatus('defDown', side, { value: STRONG })] },
  { words: /(?:(\d+) 回合)?不能召唤(?:（永久）)?/g, build: ([words, turns], side) => [toStatus('noSummon', side, lastingFor(words, turns))] },
  { words: /不能防御(?: (\d+) 回合)?(?:（永久）)?/g, build: ([words, turns], side) => [toStatus('noGuard', side, lastingFor(words, turns))] },
  { words: /最大 HP 固定为 ([\d,]+)/g, build: ([, value], side) => [toStatus('maxHpFixed', side, { value: Number(value.replaceAll(',', '')), ...forever })] },
  { words: /最大 HP -(\d+)%(?:（会叠加）)?/g, build: ([, value], side) => [toStatus('hpDown', side, { value: Number(value), stack: 3, ...forever })] },
  { words: /一直不能回复 HP/g, build: (_, side) => [toStatus('noHeal', side, forever)] },
  { words: /HP 50% 以下的角色 (\d+) 回合不能行动/g, build: ([, turns], side) => [toStatus('stun', side, { turns: Number(turns), when: { targetHpBelow: 50 } })] },
  { words: /每回合给我方随机弱体/g, build: () => [{ type: 'repeat', turns: null, effects: [{ type: 'randomStatus', side: 'bad', target: 'party', count: 1 }] }] },
  { words: /1 人即死/g, build: () => [{ type: 'down', target: 'random', people: 1 }] },
  { words: /每回合掉(?: (\d+))? HP/g, build: ([, value], side) => [toStatus('drain', side, value ? { value: Number(value) } : {})] },
  { words: /全队 HP 回满/g, build: () => [{ type: 'heal', target: 'party', percent: 100 }] },
  { words: /攻防从此逐回合下降/g, build: () => [
    { type: 'repeat', turns: null, effects: ['atkDown', 'defDown'].map((status) => toStatus(status, { target: 'party' }, { ...GROWING, fixed: true })) },
  ] },
];

const FOE_RULES = [
  { words: /(?:弱点属性|[火水土风光暗]属性|\d+ 种属性)?追击/g, build: (_, side) => [toStatus('echo', side)] },
  { words: /([火水土风光暗])属性(?: ?(\d+)% )?减伤(?: ?(\d+)%)?/g, build: ([, label, before, after = 50], side) => [
    toStatus('elementCut', side, { element: ELEMENT_BY_LABEL[label], value: Number(before ?? after), turns: 3 }),
  ] },
  { words: /技能、奥义减伤/g, build: (_, side) => [toStatus('skillCut', side), toStatus('caCut', side)] },
  { words: /受到的普攻伤害 -(\d+)%/g, build: ([, value], side) => [toStatus('attackCut', side, { value: Number(value) })] },
  { words: /(?:全属性)?减伤(?: ?(\d+)%)?|受到的伤害减少/g, build: ([, value = 30], side) => [toStatus('cut', side, { value: Number(value), turns: 3 })] },
  { words: /受到的伤害变成([火水土风光暗])属性/g, build: ([, label], side) => [toStatus('converts', side, { element: ELEMENT_BY_LABEL[label] })] },
  { words: /受到的伤害变成固定值/g, build: (_, side) => [toStatus('takenFixed', side)] },
  { words: /单次受到的伤害最多 (\d+) 万/g, build: ([, value], side) => [toStatus('takenCap', side, { value: Number(value) * 1e4, ...forever })] },
  { words: /受到的伤害被限制/g, build: (_, side) => [toStatus('takenCap', side)] },
  { words: /(永久)?高扬(?:（[^）]*）)?/g, build: ([, isForever], side) => [toStatus('haste', side, isForever ? { turns: null } : {})] },
  { words: /幻影(?: ?(\d+) 回合)?/g, build: ([, turns], side) => [toStatus('mirror', side, { uses: 3, ...turnsIn(turns) })] },
  { words: /再生|每回合回复 ([\d.]+) 万 HP/g, build: ([, amount], side) => [toStatus('regen', side, { value: Number(amount ?? 100) * 1e4 })] },
  { words: /回复(?:约)? ?([\d.]+) 万 HP/g, build: ([, amount]) => [{ type: 'heal', target: 'self', amount: Number(amount) * 1e4 }] },
  { words: /弱体清空|弱体全部清掉|清掉(?:全部| (\d+) 个)弱体/g, build: ([, count = ALL]) => [{ type: 'cleanse', target: 'self', count: Number(count) }] },
  { words: /弱体无效/g, build: (_, side) => [toStatus('immune', side, { uses: ALL, turns: 4 })] },
  { words: /进入 OD/g, build: (_, side) => [toStatus('overdrive', side)] },
  { words: /进入「([^」]+)」/g, build: ([, name]) => [{ type: 'level', name, set: 1 }] },
  { words: /无敌 (\d+) 回合/g, build: ([, turns], side) => [toStatus('nullify', side, { uses: ALL, turns: Number(turns), fixed: true })] },
  { words: /这两回合敌人不掉血/g, build: (_, side) => [toStatus('nullify', side, { uses: ALL, turns: 2, fixed: true })] },
  { words: /反射伤害(?:（每次 (\d+)）)?(?: ?(\d+) 回合)?/g, build: ([, value, turns], side) => [
    toStatus('reflect', side, { ...(value && { value: Number(value) }), ...turnsIn(turns) }),
  ] },
  { words: /每回合行动两次/g, build: (_, side) => [toStatus('again', side, forever)] },
  { words: /多次(?:行动|攻击)/g, build: (_, side) => [toStatus('again', side, { turns: 3 })] },
  { words: /能挡(?:一次)?驱散/g, build: (_, side) => [toStatus('dispelGuard', side)] },
  { words: /普攻会消除我方强化/g, build: (_, side) => [toStatus('strips', side)] },
  { words: /获得强化/g, build: () => [{ type: 'randomStatus', side: 'good', target: 'self', count: 1 }] },
  { words: /CT 上限 \+(\d+)/g, build: ([, value], side) => [toStatus('gravity', side, { value: Number(value), ...forever })] },
  { words: /CT 直接满/g, build: () => [{ type: 'ct', target: 'self', amount: ALL }] },
  { words: /CT \+(\d+)/g, build: ([, amount]) => [{ type: 'ct', target: 'self', amount: Number(amount) }] },
];

/** 不管说的是谁：计数、全场的变化，以及几句整句的说明。 */
const SHARED_RULES = [
  { words: /「([^」]+)」和「([^」]+)」各 \+(\d+)/g, build: ([, first, second, amount]) => [first, second].map((name) => ({ type: 'level', name, amount: Number(amount) })) },
  { words: /「([^」]+)」(?: ?\+(\d+)|上升)/g, build: ([, name, amount = 1]) => [{ type: 'level', name, amount: Number(amount) }] },
  { words: /「([^」]+)」清空/g, build: ([, name]) => [{ type: 'level', name, set: 0 }] },
  { words: /敌人的 (FC 槽) \+(\d+)%/g, build: ([, name, amount]) => [{ type: 'level', name, amount: Number(amount) }] },
  { words: /(?:敌人)?(.龙龙气|剑光|霸爪|护鳞)(?:等级)? \+(\d+)/g, build: ([, name, amount]) => [{ type: 'level', name, amount: Number(amount) }] },
  { words: /天平(?:再)?往(蓝|红)偏(?: (\d+) 格)?/g, build: ([, color, amount = 2]) => [{ type: 'level', name: '天平', amount: Number(amount) * (color === '红' ? 1 : -1) }] },
  { words: /召唤石全部重新进入 CD/g, build: () => [{ type: 'summonRecast', amount: ALL }] },
  { words: /打乱队员站位/g, build: () => [{ type: 'shuffle' }] },
  { words: /天命眼：之后攻击和弱体必中（永久），幻影、护身都没用了/g, build: () => [toStatus('sureHit', { target: 'self' }, forever)] },
  { words: /之后无视全属性减伤（永久）/g, build: () => [toStatus('piercing', { target: 'self' }, forever)] },
  { words: /之后总是打弱点属性（永久）/g, build: () => [toStatus('exploits', { target: 'self' }, forever)] },
];

const TRAITS = [
  { words: /无视全属性减伤/g, trait: { ignoresCut: true } },
  { words: /无视防御上升的效果/g, trait: { ignoresDefense: true } },
  { words: /不能回避/g, trait: { sureHit: true } },
  { words: /(?:倒下的?(?:角色|后)?)?(?:角色)?不能复活/g, trait: { noRevive: true } },
  { words: /连后备队员一起全灭|打到后备队员/g, trait: { everyone: true } },
  { words: /之后照常普攻|并照常普攻/g, trait: { alsoAttacks: true } },
  { words: /打当前 HP 最低的角色/g, trait: { aim: 'lowestHp' } },
  { words: /打当前 HP 最高的角色/g, trait: { aim: 'highestHp' } },
];

/** 说的是伤害本身，已经写在 hurt 里，或者只是提醒，不用另外模拟。 */
const COVERED =
  /随机打 \d+ 次|全体 \d+ 次.属性大伤害|全体无属性 [\d,]+|目标越少伤害越低|没有 CD 的技能不算次数|神光：之后|敌人 HP 回满后的下一回合|这回合不打人|但下回合一定来「千剑」|等级越高越痛|除主角外全部倒下|身上每有 1 个弱体|就多受约 1 万无属性伤害|（这里按 \d+ [个级]估算）/g;
/** 说的是上一条效果不能消除，或者一直持续。 */
const FIXED = /(?:都|仍然)?不能(?:驱散|消除|提前消除|清除)|（永久）/g;
/** 后面几条效果只在 HP 降到某个数的那一次才有。 */
const LATE = /^(\d+)(?: \/ \d+)?% 那次(?:还会|改为全体 4 倍并)/;
/** 去掉已经认出来的部分之后，只剩这些就算全认出来了。 */
const FILLER = /^(?:[\s、，。（）]|之后敌人|敌人(?:的)?|我方(?:的)?|全队|全体|可以驱散|并|但|附加|获得|等级|中|和|之后|\d+ 人)*$/;

function sideOf(words, before) {
  const people = Number(/^(\d+) 人/.exec(words)?.[1]) || null;
  if (people) return { isFoe: false, target: 'random', people };
  if (/敌人/.test(words) && !/给敌人/.test(words)) return { isFoe: true, target: 'self' };
  if (/^(?:我方|全队|全体)/.test(words)) return { isFoe: false, target: 'party' };
  return before;
}

/**
 * @param {string} text 例如「奥义槽 -200%、技能变慢，敌人获得追击」
 * @returns {Interpreted}
 */
export function interpretOmenText(text) {
  const result = { effects: [], strike: {}, unknown: [] };
  for (const sentence of text.split(/[；。]/)) {
    const start = result.effects.length;
    // 没写给谁的，是被这一下打中的人。
    let side = { isFoe: false, target: 'hit' };
    const left = take(sentence, SHARED_RULES, (rule, match) => result.effects.push(...rule.build(match)));
    // 「2 人技能变慢、2 人影缚」：人数只管到下一个人数为止。
    for (const clause of left.split(/，(?![^（]*）)|、(?=\d+ 人)/)) {
      side = sideOf(clause.trim(), side);
      readClause(clause.trim(), side, result, start);
    }
  }
  return result;
}

/** 依次用每条规则去认，认出来的从文字里去掉，返回剩下的。 */
function take(words, rules, use) {
  return rules.reduce(
    (left, rule) =>
      left.replace(rule.words, (...match) => {
        use(rule, match);
        return '';
      }),
    words,
  );
}

/** @param {number} sentenceStart 这句话的效果从第几个开始 */
function readClause(clause, side, { effects, strike, unknown }, sentenceStart) {
  const change = (from, patch) => {
    for (const effect of effects.slice(from)) if (effect.type === 'status') Object.assign(effect, patch);
  };
  // 单独一句「5 回合」「可以叠 5 层」，说的是这句话前面的状态。
  const [, turns, stack] = /^(?:(\d+) 回合|可以叠 (\d+) 层)$/.exec(clause) ?? [];
  if (turns || stack) {
    change(sentenceStart, { ...turnsIn(turns), ...(stack && { stack: Number(stack) }) });
    return;
  }

  const [late, percent] = LATE.exec(clause) ?? [''];
  const start = effects.length;
  let left = clause.slice(late.length).replace(COVERED, '');
  left = take(left, TRAITS, ({ trait }) => Object.assign(strike, trait));
  left = take(left, side.isFoe ? FOE_RULES : PARTY_RULES, ({ build }, match) => effects.push(...build(match, side)));
  left = left.replace(CHANGES, (...match) => {
    effects.push(...changesOf(match, side));
    return '';
  });
  if (percent) for (const effect of effects.slice(start)) effect.when = { hpBelow: Number(percent) };
  left = left.replace(FIXED, (words) => {
    change(sentenceStart, words === '（永久）' ? forever : { fixed: true });
    return '';
  });
  if (!FILLER.test(left)) unknown.push(left.replace(/^[、\s]+|[、\s]+$/g, ''));
}
