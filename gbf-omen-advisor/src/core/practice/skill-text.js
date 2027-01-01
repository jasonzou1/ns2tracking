/**
 * 从技能说明的文字推测它的效果，日文、中文（汉化插件）、英文都认。
 *
 * 游戏里的说明不写数值，这时用状态表里的常见值；攻略站的说明写了百分比、上限和回合数，就照写的算。
 * 认不出的句子放进「没模拟」，不会悄悄丢掉。
 */
import {
  chainGaugeIn,
  chargeIn,
  clausesOf,
  countDispels,
  countHits,
  defensesIn,
  isPlain,
  mentionsCaRepeat,
  mentionsExtraAttack,
  mentionsHeal,
  mentionsInstantCa,
  mentionsOmenCancel,
  mentionsSureTa,
  multiAttackIn,
  repeatIn,
} from '../skill-parser.js';
import { findStatuses } from '../statuses.js';
import { findNumbers } from '../text.js';
import { ALL } from './effects.js';
import { ELEMENTS } from '../elements.js';
import { STATUS_BOOK } from './status-book.js';

/** 日文、中文里「变多」的说法。 */
const UP = '(?:UP|上昇|上升|提升|提高)';
/** 名词后面跟着 UP，或者直接写着百分比。 */
const ups = (noun) => new RegExp(`${noun}[^/%]{0,8}(?:\\d+%)?[^/]{0,3}${UP}|${noun}[^/]{0,4}\\d+%`, 'i');
/** 英文说明里从这个词到「and」或逗号为止说的是同一件事。 */
const english = (words) => new RegExp(`\\b(?:${words})(?:(?! and )[^/,])*`, 'i');

/**
 * 强化的说法，从具体到笼统；同一句里先认出的词会被去掉，免得「奥義ダメージUP」又被当成别的。
 * @type {[string, ...RegExp[]][]}
 */
const BUFFS = [
  ['caCapUp', /奥[義义](?:ダメージ|伤害)?上限[^/]*?(?:UP|提升|上升)/i, english('(?:C\\.?A\\.?|charge attack) (?:dmg|damage) cap')],
  ['caDamageUp', /奥[義义](?:ダメージ|伤害|性能)[^/]*?(?:UP|提升|上升)/i, english('(?:C\\.?A\\.?|charge attack) (?:dmg|damage)')],
  ['skillCapUp', /(?:アビリティ|技能)(?:ダメージ|伤害)?上限[^/]*?(?:UP|提升|上升)/i, english('skill (?:dmg|damage) cap')],
  ['skillDamageUp', /(?:アビリティ|技能)(?:ダメージ|伤害)[^/]*?(?:UP|提升|上升)/i, english('skill (?:dmg|damage)')],
  ['chainDamageUp', /(?:チェインバースト|奥义连锁|连锁)[^/]*?(?:UP|提升|上升)/i, english('chain burst (?:dmg|damage)')],
  ['attackCapUp', /(?:通常攻撃|普通攻击|普攻)[^/]*?上限[^/]*?(?:UP|提升|上升)/i, english('normal attack (?:dmg|damage) cap')],
  ['capUp', /(?:ダメージ|伤害)上限[^/]*?(?:UP|提升|上升)/i, english('(?:dmg|damage) cap (?:up|boost)')],
  ['supplement', /与ダメージ上昇|追加ダメージ|(?:追加|固定)伤害/i, english('supplemental')],
  ['amplify', /与ダメージ[^/]*?UP|与(?:伤|伤害)[^/]*?(?:UP|提升)/i, english('(?:dmg|damage) amplif')],
  ['elementCut', /[火水土風风光闇暗]属性(?:ダメージ|伤害)[^/]*?(?:カット|軽減|减免|减轻|減)/i, english('(?:fire|water|earth|wind|light|dark) (?:dmg|damage) (?:cut|reduc)')],
  ['cut', /(?:ダメージ|伤害)(?:を)?(?:\d+%)?(?:カット|軽減|减免|减轻|減免|減輕|减半)|(?:减免|减轻)[^/]*伤害/i, english('(?:dmg|damage) (?:cut|reduc)')],
  ['nullify', /ダメージ(?:を)?(?:\d+回)?無効|無敵|无敌|伤害无效/i, english('invincib|takes? no (?:dmg|damage)|unchallenged')],
  ['mirror', /ミラーイメージ|幻影/i, english('mirror image')],
  ['dodge', /攻撃を(?:\d+回)?回避|完全回避|回避(?:敌人|敌方)?(?:的)?所有攻击|闪避[^/]*攻击/i, english('(?:dodge|evade)s? all')],
  ['shield', /バリア|屏障|护盾/i, english('shield')],
  ['revive', /(?:自動|自动)(?:復活|复活)/i, english('auto-?revive')],
  ['endure', /ガッツ|不死身|HP(?:が)?1(?:で|残)|HP最多减至1/i, english('undying|endure')],
  ['coverAll', /全体(?:攻撃)?[^/]{0,6}かばう|かばう(?:効果)?[(（]全体|全体援护/i],
  ['cover', /かばう|守护效果|援护/i, english('cover')],
  ['immune', /弱体(?:効果)?(?:を)?(?:\d+回)?無効|弱体无效|弱化无效|マウント/i, english('veil|debuff immun')],
  ['dispelGuard', /ディスペル(?:を)?(?:\d+回)?(?:ガード|無効)|驱散(?:免疫|无效)/i, english('dispel cancel')],
  ['regen', /再生/i, english('refresh')],
  ['chargeRegen', /高揚|高扬/i, english('uplift')],
  ['chargeGainUp', /奥[義义](?:ゲージ|槽|值)上[昇升]量(?:[^/]*?(?:UP|提升|上升))?/i, english('charge bar gain')],
  ['multiUp', /連続攻撃(?:確率|率)(?:[^/]*?UP)?|连[续續]?攻?击(?:概)?率(?:[^/]*?(?:UP|提升|上升))?/i, english('multiattack')],
  ['taUp', /トリプルアタック(?:確率|率)|三连(?:击)?(?:概)?率/i, english('TA (?:rate|up)')],
  ['daUp', /ダブルアタック(?:確率|率)|二连(?:击)?(?:概)?率/i, english('DA (?:rate|up)')],
  ['critUp', /クリティカル|暴击|技巧/i, english('critical')],
  ['echo', /追撃|追击/i, english('bonus (?:\\w+ )?(?:dmg|damage)|echo')],
  ['flurry', /(?<!猛)乱撃|乱击/i, english('flurry')],
  ['resistUp', /弱体耐性[^/]*?(?:UP|提升|上升)/i, english('debuff res')],
  ['successUp', /弱体(?:成功|命中)率?[^/]*?(?:UP|提升|上升)/i, english('debuff success')],
  ['healingUp', /回[復复](?:性能|量)[^/]*?(?:UP|提升|上升)/i, english('healing (?:up|boost)')],
  ['hostilityUp', /敵対心[^/]*?(?:UP|上昇)|敌对心[^/]*?(?:UP|提升|上升)/i, english('hostility up')],
  ['hostilityDown', /敵対心[^/]*?DOWN|敌对心[^/]*?(?:DOWN|下降|降低)/i, english('hostility down')],
  ['hpUp', /最大HP[^/]*?(?:UP|上昇|提升|上升)/i, english('max HP')],
  ['elementAtkUp', ups('[火水土風风光闇暗自]属性(?:の)?(?:攻撃|攻击)(?:力)?'), english('(?:fire|water|earth|wind|light|dark|element(?:al)?) atk')],
  ['othersUp', /(?:攻撃|攻击)(?:力)?[^/]*?(?:別枠|别枠|独立)/i, english('strength|jammed')],
  ['atkUp', ups('(?<!追)(?:攻撃|攻击)(?:力)?'), /攻防[^/]*?(?:UP|提升|上升)/i, english('atk (?:up|boost)|boost(?:s|ed)? atk')],
  ['defUp', ups('防御(?:力)?'), english('def (?:up|boost)')],
];
/** 「攻防UP」一个词里有两种。 */
const BOTH_UP = /攻防[^/]*?(?:UP|提升|上升)/i;

const DEBUFFS = [
  ['multiDown', /連続攻撃(?:確率|率)[^/]*?DOWN|连[续續]?攻?击(?:概)?率[^/]*?(?:DOWN|下降|降低)|\bmultiattack down/i],
  ['resistDown', /弱体耐性[^/]*?(?:DOWN|下降|降低)|\bdebuff res[^/,]*(?:down|lowered)/i],
  ['takenUp', /被ダメージ[^/]*?(?:UP|上昇)|受到的?伤害[^/]*?(?:UP|提升|上升|增加)|\b(?:dmg|damage) taken (?:up|amplif)[^/,]*/i],
  ['decay', /腐敗|腐败|\bputrif/i],
  ['laceration', /裂傷|裂伤/i],
  ['shadow', /シャドウ|影缚/i],
];

/** 「氷結Lvが1上昇(最大10)」：一级一级叠上去的，和同名的普通弱体不是一回事。 */
const LEVELLED = [
  ['thunderstruck', /感電Lv|感电(?:Lv|等级)/i],
  ['glaciate', /氷結Lv|冰结(?:Lv|等级)/i],
  ['toxicosis', /劇毒Lv|剧毒(?:Lv|等级)/i],
];
const LEVELS_UP = /(\d+)\s*(?:つ)?(?:上昇|上升|UP)/i;
const MOST_LEVELS = /(?:最大|最多)\s*(\d+)/;
const TYPICAL_LEVELS = 10;

const CLEANSE = /弱体(?:効果|效果)?(?:を)?(全て|すべて|全部|所有|全|\d+)?[^/]{0,3}(?:回復|解除|消去)|(?:清除|消除|解除|治[疗愈])[^/\d]{0,8}?(全部|所有|\d+)[^/\d]{0,4}(?:弱体|弱化|减益|DEBUFF)|(?:清除|消除|解除|治[疗愈])[^/]{0,8}(?:弱体|弱化|减益|DEBUFF)|\b(?:remov|clear|cleans)\w*[^/]{0,12}?(all|\d+)?\s*debuffs?\b/i;
const RECAST_NOW = /(?:アビリティ|技能)[^/]*(?:即時使用可能|即使用可|立[即刻]可(?:以)?使用|冷却[^/]*(?:重置|清零))|\bskill(?:s)? (?:cooldown )?(?:reset|ready)/i;
const RECAST_CUT = /(?:再使用間隔|使用間隔|冷却|CD)[^/]{0,6}?(\d+)\s*(?:ターン|回合|T)[^/]{0,4}(?:短縮|缩短|減|减)|(?:短縮|缩短|减少)[^/]{0,6}(?:冷却|CD|间隔)[^/\d]{0,4}(\d+)|\bcooldowns? (?:cut|reduced?)(?: by)? (\d+)/i;
const CT_DOWN = /チャージターン(?:を)?(\d)?[^/]{0,4}(?:減|消)|(?:減少|减少)[^/]{0,4}(?:充能|CT)(\d)?/i;
const TURNS = /(\d+)(?:\.\d+)?\s*(?:ターン|回合|T(?![A-Za-z])|turns?\b)/i;
const SECONDS = /(\d+)\s*(?:秒|s\b|sec)/i;
/** 弱体按时间计算，没写多久的，大多是 180 秒。一回合当作几秒是练习场的设定。 */
const TYPICAL_SECONDS = 180;
const USES = /(\d+)\s*(?:回|次)(?!合)/;
const CAP = /(?:cap|上限|最大|最多)[^\d/]{0,8}([\d,]+(?:\.\d+)?\s*(?:万|k|m)?)/i;
const MULTIPLIER = /(\d+(?:\.\d+)?)\s*倍|(\d+(?:\.\d+)?)%(?=[^/]{0,24}(?:ダメージ|伤害|\bdmg\b|\bdamage\b))/i;
const ELEMENT_WORDS = { fire: /火|\bfire\b/i, water: /水|\bwater\b/i, earth: /土|\bearth\b/i, wind: /[風风]|\bwind\b/i, light: /光|\blight\b/i, dark: /[闇暗](?!闇)|\bdark\b/i };
/** 「すべての敵」「敵全体」：打全部敌人。 */
const ALL_FOES = /全体|全て|すべて|所有|全部|\ball (?:foes|enemies)\b/i;
const ONE_ALLY = /味方単体|我方单体|我方单人|\ban ally\b/i;
/** 「水属性キャラに」：只对这种属性的队员有效。 */
const ONLY_ELEMENT = /([火水土風风光闇暗])属性(?:キャラ|角色)/;
const FULL_HP = /HP(?:が|を)?最大値|HP(?:恢复|回复)?(?:到|至)(?:最大|全满)/i;
/** 括号里写的伤害上限，不是在说「上限提升」。 */
const CAP_NOTE = /[(（][^)）]*(?:cap|上限|最大)[^)）]*[)）]/gi;
/** 光是说明、没有实际内容的句子。 */
const EMPTY = /^[\s\p{P}\p{S}]*$/u;
/** 召唤石说明里讲怎么召唤的句子，不是效果。 */
const ABOUT_CALLING = /合体召喚不可|再召喚不可/;

const firstOf = (match) => match?.slice(1).find((group) => group !== undefined);
const countOf = (match) => (/全|すべて|所有|all/i.test(firstOf(match) ?? '') ? ALL : Number(firstOf(match)) || 1);

/** 不按百分比写的：「与ダメージ上昇(最大100000)」「乱撃(2ヒット)」。 */
const VALUES = {
  supplement: (clause) => findNumbers(CAP.exec(clause)?.[1] ?? '')[0]?.value,
  flurry: (clause) => /(\d+)\s*(?:ヒット|段|[- ]?hit)/i.exec(clause)?.[1],
};

/** 句子里写着的百分比、回合数、次数。只在说得通的时候才用。 */
function numbersIn(clause, id) {
  const { unit, uses } = STATUS_BOOK[id];
  const percent = unit === '%' ? /(\d+(?:\.\d+)?)%/.exec(clause)?.[1] : VALUES[id]?.(clause);
  const turns = TURNS.exec(clause)?.[1];
  const seconds = turns ? undefined : SECONDS.exec(clause)?.[1];
  const times = uses ? USES.exec(clause)?.[1] : undefined;
  // 「1 回合无敌」：这一回合里不管挨几下都有效。
  const lastsTurn = turns && !times && STATUS_BOOK[id].flags?.includes('nullify');
  return {
    ...(percent && { value: Number(percent) }),
    ...(turns && { turns: Number(turns) }),
    ...(seconds && { seconds: Number(seconds) }),
    ...(times && { uses: Number(times) }),
    ...(lastsTurn && { uses: ALL }),
  };
}

const elementIn = (clause) => Object.keys(ELEMENTS).find((element) => ELEMENT_WORDS[element]?.test(clause));

function toStatus(id, target, clause) {
  const isElemental = /^element/.test(id);
  const element = isElemental ? elementIn(clause) : undefined;
  return { type: 'status', status: id, target, ...numbersIn(clause, id), ...(element && { element }) };
}

function damageIn(clause, hits) {
  const multiplier = MULTIPLIER.exec(clause);
  const cap = findNumbers(CAP.exec(clause)?.[1] ?? '')[0]?.value;
  const element = elementIn(clause);
  // 「11回合計26倍」说的是全部加起来。
  const share = /合計|合计|总计|\bin total\b/i.test(clause) ? hits : 1;
  return {
    type: 'damage',
    target: ALL_FOES.test(clause) ? 'foes' : 'foe',
    hits,
    ...(multiplier && { multiplier: Math.round((multiplier[1] ? Number(multiplier[1]) * 100 : Number(multiplier[2])) / share) }),
    ...(cap >= 1000 && { cap }),
    ...(element && { element }),
    plain: isPlain(clause),
  };
}

/** 没写持续多久的弱体。不让敌人行动的那些，本来就只有一两回合。 */
function toDebuff(id, target, clause) {
  const effect = toStatus(id, target, clause);
  const isBrief = STATUS_BOOK[id].turns !== 3;
  return isBrief || effect.turns || effect.seconds ? effect : { ...effect, seconds: TYPICAL_SECONDS };
}

/** 打敌人的那一侧。 */
function onFoe(clause) {
  const effects = [];
  const hits = countHits(clause.replace(CAP_NOTE, ''));
  if (hits > 0) effects.push(damageIn(clause, hits));
  const dispels = countDispels(clause);
  if (dispels > 0) effects.push({ type: 'dispel', target: 'foe', count: Math.min(dispels, ALL) });
  if (hits > 0 || dispels > 0) return effects;
  const target = ALL_FOES.test(clause) ? 'foes' : 'foe';
  const levelled = LEVELLED.find(([, words]) => words.test(clause));
  if (levelled) {
    const levels = Number(LEVELS_UP.exec(clause)?.[1] ?? 1);
    return [{ ...toDebuff(levelled[0], target, ''), ...(levels > 1 && { levels }), stack: Number(MOST_LEVELS.exec(clause)?.[1] ?? TYPICAL_LEVELS) }];
  }
  const named = DEBUFFS.filter(([, words]) => words.test(clause)).map(([id]) => id);
  const found = [...new Set([...findStatuses(clause), ...named])];
  const slowed = CT_DOWN.exec(clause);
  if (slowed) effects.push({ type: 'ct', target: 'foe', amount: -Number(firstOf(slowed) ?? 1) });
  return [...effects, ...found.map((id) => toDebuff(id, target, clause))];
}

function buffsIn(clause, target) {
  const effects = [];
  let left = clause;
  for (const [id, ...patterns] of BUFFS) {
    const words = patterns.find((pattern) => pattern.test(left));
    if (!words) continue;
    effects.push(toStatus(id, target, clause));
    if (id === 'atkUp' && BOTH_UP.test(left)) effects.push(toStatus('defUp', target, clause));
    left = left.replace(words, '');
  }
  return effects;
}

/** 给我方的那一侧。 */
function onAllies(clause, target) {
  const effects = [];
  const amount = chargeIn(clause);
  if (amount > 0) effects.push({ type: 'charge', target, amount });
  const cleanse = CLEANSE.exec(clause);
  if (FULL_HP.test(clause)) effects.push({ type: 'heal', target, percent: 100 });
  else if (mentionsHeal(clause) && !cleanse) {
    const percent = /(\d+(?:\.\d+)?)%/.exec(clause)?.[1];
    const cap = findNumbers(CAP.exec(clause)?.[1] ?? '')[0]?.value;
    effects.push({ type: 'heal', target, percent: Number(percent ?? 20), ...(cap && { cap }) });
  }
  if (cleanse) effects.push({ type: 'cleanse', target, count: countOf(cleanse) });
  if (mentionsInstantCa(clause)) effects.push({ type: 'status', status: 'caReady', target });
  if (mentionsCaRepeat(clause)) effects.push({ type: 'status', status: 'caAgain', target });
  if (mentionsSureTa(clause)) effects.push({ type: 'status', status: 'sureTa', target, ...numbersIn(clause, 'sureTa') });
  if (RECAST_NOW.test(clause)) effects.push({ type: 'recast', target, amount: -ALL });
  const cut = RECAST_CUT.exec(clause);
  if (cut) effects.push({ type: 'recast', target, amount: -Number(firstOf(cut)) });
  const gauge = chainGaugeIn(clause);
  if (gauge > 0) effects.push({ type: 'gauge', amount: gauge });
  // 「必ずトリプルアタック」已经认出来了，不要再当成三连率。
  return effects.length > 0 ? effects : buffsIn(clause, target);
}

/** 这一句是给谁的。@returns {{target: string, among?: string}} */
function aimOf(clause, side) {
  const only = ONLY_ELEMENT.exec(clause)?.[1];
  const target = ONE_ALLY.test(clause) ? 'ally' : ['party', 'others', 'leader'].includes(side) ? side : 'self';
  return { target, ...(only && { among: elementIn(only) }) };
}

/** 一句话里的效果。@param {{target: string, among?: string}} aim */
function effectsIn(clause, side, { target, among }) {
  if (mentionsOmenCancel(clause)) return [{ type: 'cancelOmen' }];
  const limited = (effects) => (among ? effects.map((effect) => (effect.target === target ? { ...effect, among } : effect)) : effects);
  if (mentionsExtraAttack(clause)) return limited([{ type: 'attack', target }]);
  const strikes = multiAttackIn(clause);
  if (strikes > 0) return limited([{ type: 'status', status: strikes > 2 ? 'thrice' : 'again', target }]);
  const onEnemy = side === 'enemy' ? onFoe(clause) : [];
  if (onEnemy.length > 0) return onEnemy;
  // 「敵の全ての攻撃を回避」说到了敌人，其实是自己的强化。
  return side !== 'enemy' || defensesIn(clause).length > 0 ? limited(onAllies(clause, target)) : [];
}

/** 逐句读，认不出的和条件说不准的写成「没模拟」。 */
function readClauses(rawText, iconType) {
  const effects = [];
  const skipped = new Set();
  let repeat = 1;
  let aim = { target: 'self' };
  for (const { clause, side, mentioned, holds, note } of clausesOf(rawText, iconType)) {
    if (EMPTY.test(clause)) continue;
    if (!holds) {
      skipped.add(note);
      continue;
    }
    if (mentioned && mentioned !== 'enemy') aim = aimOf(clause, side);
    repeat = Math.max(repeat, repeatIn(clause));
    const found = effectsIn(clause, side, aim);
    effects.push(...(found.length > 0 || repeatIn(clause) > 1 ? found : [{ type: 'note', text: clause.trim() }]));
  }
  const played = effects.map((effect) => (effect.type === 'damage' ? { ...effect, hits: effect.hits * repeat } : effect));
  return [...played, ...[...skipped].map((text) => ({ type: 'note', text }))];
}

/**
 * @param {string} rawText
 * @param {number} iconType 技能图标颜色：1 红（伤害）2 绿（回复）3 黄（强化）4 蓝（弱体）
 * @returns {object[]} 见 effects.js
 */
export function readSkillText(rawText, iconType) {
  const effects = readClauses(rawText, iconType);
  const attacks = effects.some(({ type }) => type === 'damage' || type === 'attack');
  // 红技能一定会造成伤害；绿技能一定会回复。说明里没写清楚时补上。
  if (iconType === 1 && !attacks) return [{ type: 'damage', target: 'foe', hits: 1, plain: false }, ...effects];
  if (iconType === 2 && !effects.some(({ type }) => type === 'heal' || type === 'cleanse' || type === 'revive')) return [{ type: 'heal', target: 'party', percent: 20 }, ...effects];
  return effects;
}

/** 召唤的说明：大多先写打多少伤害，没提到伤害的就是不打伤害。 */
export const readCallText = (rawText) => readClauses(rawText, 1).filter(({ type, text }) => type !== 'note' || !ABOUT_CALLING.test(text));
