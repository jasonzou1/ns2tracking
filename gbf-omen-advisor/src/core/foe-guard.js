/**
 * 敌人现在打不打得进去：身上有没有无敌、回避之类的状态，打过去中了没有。
 *
 * 只看图标会误报，有的敌人一直带着「無敵」，照样每一下都打满。所以带着它的时候打过就以结果为准，没打过才按字面意思提醒。
 */
import { testKey } from './battle-state.js';
import { kindLabel, kindsIn } from './buff-kinds.js';
import { statusesOf } from './status-names.js';
import { digitizeKanji } from './text.js';

/**
 * @typedef {object} FoeGuard 敌人身上挡我方的一个状态
 * @property {string} name
 * @property {'block'|'chance'|'weaken'|'hurt'|'debuff'|'dispel'} type
 *   打不中 / 有时打不中 / 伤害变少 / 打了会挨反击 / 弱体上不去 / 驱散不掉
 * @property {string[]} kinds    见 buff-kinds.js
 * @property {string} scope      只对什么有效，例如「奥义」「火属性」，都有效时是空的
 * @property {number} uses       挡这么多次就没了，按回合算的是 0
 * @property {number|null} turns 还剩几回合，这回合也算；不知道、一直都在的是 null
 * @property {boolean} isLasting 一直都在
 * @property {boolean|null} isRemovable 能不能驱散，不知道是 null
 * @property {[number, number]} tested 带着它的时候打中几下、落空几下
 * @property {string[]} missed   打了几次一下都没中的是哪几种：普攻、奥义、技能
 */

const TYPES = {
  nullify: 'block',
  dodge: 'block',
  mirror: 'block',
  dodgeUp: 'chance',
  elementCut: 'weaken',
  cut: 'weaken',
  mitigation: 'weaken',
  shield: 'weaken',
  counter: 'hurt',
  immune: 'debuff',
  resistUp: 'debuff',
  dispelGuard: 'dispel',
};
/** 一个状态有好几种作用时，按最要紧的算。 */
const ORDER = ['block', 'chance', 'hurt', 'weaken', 'debuff', 'dispel'];
const REFLECTS = /反射|\breflect/i;
const ABSORBS = /(?:ダメージ|伤害)(?:を)?(?:吸収|吸收)|吸收(?:受到的)?[^/]{0,6}伤害|\babsorbs? (?:dmg|damage)/i;

const SCOPES = [
  ['普攻', /通常攻撃|普攻|普通攻击|\bnormal attack/i],
  ['技能', /アビリティ|技能|\bskill/i],
  ['奥义', /奥義|奥义|\bcharge attack|\bc\.?a\.?\b/i],
];
const ELEMENT = /([火水土風风光闇暗])属性/;
const USES = /(\d+)\s*(?:回|次)(?!合)/;

/** 名字里写得清楚就看名字，不然看说明。 */
function typeOf(text) {
  const types = new Set(kindsIn(text).map((kind) => TYPES[kind]).filter(Boolean));
  if (REFLECTS.test(text)) types.add('hurt');
  if (ABSORBS.test(text)) types.add('weaken');
  return ORDER.find((type) => types.has(type)) ?? null;
}

function scopeOf(text) {
  const element = ELEMENT.exec(text)?.[1];
  if (element) return `${{ 風: '风', 闇: '暗' }[element] ?? element}属性`;
  return SCOPES.filter(([, words]) => words.test(text)).map(([label]) => label).join('、');
}

const SOURCE_LABELS = { attack: '普攻', ca: '奥义', other: '技能' };
/** 空了这么多下才说打不中，一两下可能是碰巧。奥义一次只有一下，也要看两次。 */
const ENOUGH = { attack: 3, ca: 2, other: 3 };

const totalOf = (hits) => Object.values(hits ?? {}).reduce(([landed, missed], [hit, miss]) => [landed + hit, missed + miss], [0, 0]);
const missedIn = (hits) => Object.keys(SOURCE_LABELS).filter((source) => hits?.[source][0] === 0 && hits[source][1] >= ENOUGH[source]).map((source) => SOURCE_LABELS[source]);

/** 敌人身上挡我方的状态，最要紧的在前面。认不出来的状态不在里面。 @param {object} boss 战斗状态里的一个敌人 @param {number} turn @returns {FoeGuard[]} */
export function foeGuardsOf(boss, statusNames, turn) {
  const debuffs = new Set(boss.debuffs);
  const guards = statusesOf(boss, statusNames).flatMap(({ id, name, detail }) => {
    if (debuffs.has(id)) return [];
    const text = digitizeKanji([name, detail].find((words) => words && typeOf(words)) ?? '');
    const type = typeOf(text);
    if (!type) return [];
    const mark = boss.marks?.[id] ?? {};
    const hits = boss.tests?.[testKey(boss.marks ?? {}, id)];
    const left = mark.endsAt === undefined ? null : mark.endsAt - turn;
    return {
      name: name || kindLabel(kindsIn(text)[0]),
      type,
      kinds: kindsIn(text),
      scope: scopeOf(text),
      uses: Number(USES.exec(text)?.[1] ?? 0),
      turns: left > 0 ? left : null,
      isLasting: Boolean(mark.isLasting),
      isRemovable: mark.isFixed === undefined ? null : !mark.isFixed,
      tested: totalOf(hits),
      missed: missedIn(hits),
    };
  });
  return guards.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}

/** 最近一次行动一下都没打中，打了几下；打中过是 0。 */
export function missedLately({ latest }) {
  const [landed, missed] = totalOf(latest);
  return landed === 0 && missed >= ENOUGH.attack ? missed : 0;
}

/**
 * @typedef {object} CoverSkill 会让敌人打不进去的技能，攻略里或者游戏的说明里写着
 * @property {string} name
 * @property {{from: 'now'|'fired', name: string, turns: number|null}} cover 见 notation.js
 * @property {boolean} isFired       已经发动了；没有的话预兆还显示着
 * @property {boolean} isCancellable
 */

/** 现在正不掉血的。发动之后得到的状态，身上看得到，不用再猜。 @param {CoverSkill} skill */
const isSealed = ({ cover: { from, turns }, isFired }) => from === 'now' && (!isFired || turns > 1);

/**
 * 攻击打不打得进去：
 * - open 打得进去；
 * - shut 试过了，打不进去；或者攻略说这回合不掉血；
 * - doubtful 带着这类状态，还没试过。一直都在的不算，真打不进去的话就没法打了，多半另有意思。
 * @param {FoeGuard[]} guards
 * @param {CoverSkill[]} [covers]
 * @returns {'open'|'shut'|'doubtful'}
 */
export function accessTo(boss, guards, covers = []) {
  if (missedLately(boss) > 0 || covers.some(isSealed)) return 'shut';
  const blocks = guards.filter(({ type, scope }) => type === 'block' && !scope);
  if (blocks.some(({ tested: [landed, missed] }) => landed === 0 && missed >= ENOUGH.attack)) return 'shut';
  return blocks.some(({ tested: [landed], isLasting }) => landed === 0 && !isLasting) ? 'doubtful' : 'open';
}

/* ---------- 文字 ---------- */

const timeOf = ({ turns, isLasting, uses }) => (uses > 0 ? `挡 ${uses} 次` : isLasting ? '一直都在' : turns ? `还剩 ${turns} 回合` : '');
const removalOf = ({ isRemovable }, dispellers) => (isRemovable === false ? '驱散不掉' : isRemovable && dispellers.length > 0 ? `可以用${dispellers.join('、')}驱散` : isRemovable ? '能驱散' : '');

const WHAT = { chance: '有几率躲掉', hurt: '打它会挨反击', weaken: '伤害会变少', debuff: '弱体可能上不去', dispel: '强化驱散不掉' };

/** 打了很多下时写百分比，更好读。 */
const rateOf = (landed, blank) => (landed + blank < 20 ? `${landed + blank} 下中了 ${landed} 下` : `中了 ${Math.round((landed / (landed + blank)) * 100)}%`);

/** @returns {{tone: 'bad'|'warn'|'muted', text: string}} */
function describeBlock({ uses, scope, tested: [landed, blank], missed, isLasting }) {
  if (landed > 0 && missed.length > 0) return { tone: 'bad', text: `实测${missed.join('、')}打不中，别的打得进去` };
  if (landed > 0) return { tone: 'muted', text: `实测打得进去，${rateOf(landed, blank)}` };
  if (blank >= ENOUGH.attack) return { tone: 'bad', text: `实测打不进去，${blank} 下全部落空，奥义和攻击增益先留着` };
  if (isLasting) return { tone: 'muted', text: '还没打过。开场就有、一直都在的多半另有意思，先照常打' };
  if (uses > 0) return { tone: 'warn', text: '先用便宜的技能消掉，再放奥义' };
  return { tone: 'warn', text: `${scope}打过去多半落空，先用便宜的技能试一下` };
}

function describeGuard(guard, dispellers) {
  const { name, type, tested: [landed, blank] } = guard;
  const { tone, text } =
    type === 'block'
      ? describeBlock(guard)
      : type === 'chance' && landed + blank > 0
        ? { tone: blank > 0 ? 'warn' : 'muted', text: `实测${rateOf(landed, blank)}` }
        : { tone: 'muted', text: [guard.scope, WHAT[type]].filter(Boolean).join('') };
  return { type, name, tone, text, time: timeOf(guard), removal: type === 'dispel' || tone === 'muted' ? '' : removalOf(guard, dispellers) };
}

/** 预兆里的技能会让敌人打不进去时，提前说一声。 @param {CoverSkill} skill */
function describeCover({ name, cover, isFired, isCancellable }) {
  const line = { type: 'cover', name, time: '', removal: '' };
  if (isSealed({ cover, isFired })) return [{ ...line, tone: 'bad', text: '这回合敌人不掉血，奥义和攻击增益先留着' }];
  if (isFired || cover.from === 'now') return [];
  const gained = `发动后敌人得到${cover.name}${cover.turns ? ` ${cover.turns} 回合` : ''}`;
  return [{ ...line, tone: 'warn', text: `${gained}，${isCancellable ? '没把握解掉的话，' : ''}奥义和攻击增益赶在这回合用` }];
}

/**
 * 面板上敌人名字下面的几行。
 * @param {object} boss
 * @param {FoeGuard[]} guards
 * @param {string[]} dispellers 现在能用的、会驱散的技能
 * @param {CoverSkill[]} [covers]
 */
export function viewFoeGuards(boss, guards, dispellers, covers = []) {
  const lines = [...covers.flatMap(describeCover), ...guards.map((guard) => describeGuard(guard, dispellers))];
  const missed = missedLately(boss);
  const isExplained = lines.some(({ type, tone }) => (type === 'block' || type === 'cover') && tone === 'bad');
  return missed > 0 && !isExplained ? [{ type: 'block', name: '', tone: 'bad', text: `刚才 ${missed} 下全部落空，敌人身上多半有无敌或回避，奥义和攻击增益先留着`, time: '', removal: '' }, ...lines] : lines;
}
