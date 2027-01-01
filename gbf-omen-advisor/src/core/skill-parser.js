/**
 * 从技能（或召唤石）的说明文字推断它对解除预兆有什么贡献。
 *
 * 这只是没有实战数据时的初始估计：说明文字不写伤害数值，弱体也可能 miss。
 * 技能用过之后，learner.js 会改用实际打出来的结果。
 */
import { ANYONE, readNote } from './skill-notes.js';
import { findStatuses } from './statuses.js';
import { digitizeKanji, normalizeText } from './text.js';

/**
 * @typedef {object} SkillEffect
 * @property {number} hits       对敌伤害次数
 * @property {boolean} plain     造成的是无属性伤害
 * @property {number} debuffs    弱体个数
 * @property {string[]} statuses 能认出名字的弱体
 * @property {number} dispels    驱散强化的个数，全部驱散记为 ALL_BUFFS
 * @property {{self: number, party: number}} charge 奥义槽增加量（百分点）
 * @property {Reach|null} instantCa   立即可以放奥义
 * @property {Reach|null} caRepeat    下一次奥义会再发动一次
 * @property {Reach|null} ta          必定三连击
 * @property {Reach|null} extraAttack 不消耗回合的普通攻击
 * @property {boolean} lacksAttack    满足条件时会追加普攻，但现在不满足
 * @property {{reach: Reach, count: number}|null} multiAttack 「再攻击」：一回合出手几次
 * @property {number} chainGauge      FC 槽增加量（百分点）
 * @property {boolean} readiesSkills  其他技能立即可以再用
 * @property {number} perTurn         一回合最多用几次
 * @property {number} again           攒着的层数还够再用几次
 * @property {string[]} defenses 见 DEFENSES
 * @property {boolean} heal
 * @property {boolean} cancelsOmen 直接解除预兆
 *
 * @typedef {'self'|'party'|'others'|'leader'} Reach 对谁有效：自己 / 全队 / 除自己以外 / 主角
 */

export const ALL_BUFFS = 99;

export const DEFENSES = {
  nullify: '伤害无效',
  dodge: '回避',
  cut: '减伤',
  shield: '护盾',
  endure: '免死',
  cover: '援护',
};

/** 位置一样时排在前面的优先，所以「自分以外」要写在「自分」前面。「自分の有利属性」说的是属性，不是对象。 */
const SIDES = [
  { side: 'enemy', words: /[敵敌](?![対对])|ターゲット|目标|目標|\bfoes?\b|\benem(?:y|ies)\b/i },
  { side: 'others', words: /(?:自分|自身)以外|除(?:自己|自身)(?:以)?外|\bother (?:allies|party members)\b/i },
  { side: 'party', words: /味方(?!単体)|参戦者|[火水土風光闇]属性キャラ|我方(?!单体|单人)|队友|参战者|\b(?:all )?allies\b|\bparty\b/i },
  { side: 'leader', words: /主人公|主角|\bMC\b|\bmain character\b/i },
  { side: 'self', words: /(?:自分|自身|自己)(?!の(?:有利|弱点)属性)|使用者|味方単体|我方单体|我方单人|\bcaster\b|\bself\b|\ban ally\b/i },
];

/** 出现「伤害」「几 hit」但不是在打敌人的说法：减伤、增伤、受伤、上限、乱击等。 */
const NOT_AN_ATTACK =
  /乱[撃击]|\bflurry|ヒット(?:数|増加)|ダメージ(?:を)?(?:\d+%)?(?:カット|軽減|無効|吸収|上限|性能|UP|DOWN|上昇)|[被与]ダメージ|追加ダメージ|ダメージ(?:を受|時)|受けるダメージ|ダメージ\d*回?無効|伤害(?:量)?(?:\d+%)?[^/]{0,2}(?:减|減|上限|性能|免疫|无效|吸收|转|UP|DOWN|提升|上升|降低)|(?:减免|减轻|免疫)[^/]*伤害|受到|追加伤害|追击|反击|越[高大多]|ほど|\b(?:dmg|damage) (?:cap|cut|taken|dealt|boost|up|down|reduc)|\btake|\bsupplemental|\becho|\bcounter/i;
const DAMAGE = /ダメージ|伤害|傷害|\bdamage\b|\bdmg\b/i;
const MULTI_HIT =
  /(\d+)\s*回[^/]{0,12}(?:ダメージ|攻撃)|(?:造成|发动|进行|给予)(\d+)次[^/]{0,10}(?:伤害|攻击(?!行动))|(\d+)次[^/]{0,4}属性伤害|(\d+)ヒット|(\d+)[- ]hits?\b|(?:dmg|damage)[^/]{0,20}\b(\d+) times|hits? (\d+) times/i;
const REPEAT = /(\d)回発動(?!で)|发动(\d)次(?!单体|攻击)|\bactivates? (?:(twice)|(\d) times)/i;
const DISPEL_JA = /強化効果を?(全て|すべて|\d+)?[^/]{0,3}(?:無効化|消去|解除)/;
const DISPEL_ZH = /(?:驱散|消除|消去)(?!免疫)[^/\d]{0,8}?(全部|所有|\d+)?[^/\d]{0,3}(?:强化|增益|BUFF)/i;
const DISPEL_EN = /\b(?:remov|dispel)\w*[^/]{0,12}?(all|\d+)?\s*buffs?\b/i;
const CHARGE_BAR = /(?:奥義ゲージ|奥义值|奥义槽|\bcharge bar\b)[^/]*(?:UP|%)|%[^/]*\bcharge bar\b/i;
const CHARGE_LOSS_OR_RATE = /上昇量|上升量|最大値|最大值|消費|消耗|DOWN|減少|减少|\bbar gain\b|\bconsum/i;
const INSTANT_CA = /即座に奥義|(?:立即|立刻|即时|即刻)发动奥义|\bcharge attack (?:is )?ready\b|\binstantly (?:ready|use)/i;
const CA_REPEAT = /奥義(?:が|を)?(?:再発動|追加で発動)|奥义(?:再次|再|追加)发动|\bcharge attack (?:activates|triggers) (?:twice|again)|\bC\.?A\.? reactivat/i;
const CHAIN_GAUGE = /(?:チェイン|FC|合体技|\b(?:fatal|fated) chain)\s*(?:ゲージ|槽|gauge)(?:[^/]*?(\d+)\s*%)?/i;
const READIES_SKILLS = /(?:アビリティ|技能)[^/]{0,4}(?:即時使用可能|立即可用|即时可用)/;
const PER_TURN = /1ターンに(?:連続)?(\d+)回まで|(?:1|一|每)回合[^/]{0,8}?(\d+)次|\b(?:(twice)|(\d+) times) (?:per|in a|each) turn/i;
const USABLE_AGAIN = /再度使用(?:可能|できる)|可(?:以)?(?:再次|再度)使用/;
const SURE_TA = /必ずトリプルアタック|必定三连|必TA|\bguaranteed (?:triple attack|TA)\b/i;
const EXTRA_ATTACK = /ターン(?:経過|進行)(?:なし|無し|せず)[^/]*攻撃|不经过回合[^/]*攻击|\battack[^/]*without using (?:up )?a turn/i;
/** 「再攻击」。写了次数的取次数，没写的（「攻撃行動が増加」）按 2 次。 */
const MULTI_ATTACK =
  /(?:攻撃行動|攻击行动)(?:を|进行)?(\d)[回次]|(\d)[回次](?:的)?(?:攻撃行動|攻击行动)|(?:攻撃行動|攻击行动)(?:が|的?次数)?(?:増加|增加)|再(?:次)?(?:攻撃|攻击)|(\d)[回次](?:攻撃|攻击)(?:効果|效果|状態|状态)|\bstrikes? (?:twice|(\d) times)|\bdouble strike\b/i;
const HEAL = /HP(?:を)?(?:大幅)?回復|HPが最大値|(?:恢复|回复)[^/]{0,6}HP|HP[^/]{0,4}(?:恢复|回复)|\bheal|\brestor\w* [^/]*HP/i;
const CANCEL_OMEN = /予兆[^/]{0,4}(?:解除|無効)|预兆解除|解除预兆|\bcancel\w* [^/]*omen/i;

const DEFENSE_WORDS = {
  nullify: /ダメージ(?:を)?(?:\d+回)?無効|無敵|无敌|伤害无效|\binvincib|\btakes? no (?:dmg|damage)|\bunchallenged\b/i,
  dodge: /攻撃を(?:\d+回)?回避|回避(?:敌人|敌方)?(?:的)?所有攻击|闪避敌方所有攻击|ミラーイメージ|幻影|完全回避|\bmirror image|\b(?:dodge|evade)s? all/i,
  cut: /ダメージ(?:を)?(?:\d+%)?(?:カット|軽減)|伤害(?:\d+%)?(?:减免|减轻|減免|減輕|减半)|减免[^/]*伤害|\b(?:dmg|damage) (?:cut|reduc)/i,
  shield: /バリア|屏障|护盾|\bshield\b/i,
  endure: /ガッツ|HP(?:が)?1(?:で|残)|HP最多减至1|(?:自动|自動)复活|\bauto-?revive|\bundying\b|\bendure\b/i,
  cover: /かばう|守护效果|援护|\bcover\b/i,
};

function firstNumber(match) {
  return match ? Number(match.slice(1).find((group) => /^\d+$/.test(group ?? ''))) || null : null;
}

/** 分句的作用对象：看最先提到谁，没提到则返回 null。 */
function sideOf(clause) {
  let best = { side: null, index: Infinity };
  for (const { side, words } of SIDES) {
    const index = clause.search(words);
    if (index >= 0 && index < best.index) best = { side, index };
  }
  return best.side;
}

export function countHits(clause) {
  if (!DAMAGE.test(clause) && !MULTI_HIT.test(clause)) return 0;
  if (NOT_AN_ATTACK.test(clause)) return 0;
  return firstNumber(MULTI_HIT.exec(clause)) ?? 1;
}

export function countDispels(clause) {
  const match = DISPEL_JA.exec(clause) ?? DISPEL_ZH.exec(clause) ?? DISPEL_EN.exec(clause);
  // 「ディスペルガード」是防驱散，不是驱散。
  if (!match) return /ディスペル(?!ガード)|\bdispel\b/i.test(clause) ? 1 : 0;
  if (/全て|すべて|全部|所有|all/i.test(match[1] ?? '')) return ALL_BUFFS;
  return Number(match[1]) || 1;
}

/** 叫不出名字的弱体也算一个：指向敌人的「××DOWN」「××効果」「××を付与」「××Lv 上昇」。连击率下降是二连、三连各一个。 */
function countDebuffs(clause, statuses) {
  if (statuses.length > 0) return statuses.length;
  if (/連続攻撃確率[^/]*DOWN|连(?:续攻)?击(?:概)?率[^/]*(?:DOWN|下降|降低)|\bmultiattack (?:rate )?down/i.test(clause)) return 2;
  return /DOWN|(?:効果|效果|状態|状态|付与|赋予)(?:\(.*\))?$|Lv[^/]*上[昇升]|\binflict/i.test(clause) ? 1 : 0;
}

const CLAUSE_SEPARATOR = /[\n/。;]|(?<=\S)、(?=\S)|\.\s/;
const NOTE_SEPARATOR = /[◆●★]/;

/** 「敵の攻撃/防御DOWN」：斜线两边共用一个 DOWN，拆开之前先补全。 */
const SHARED_CHANGE = /(攻撃|攻击)(力)?[/・](防御)(力)?([^/]{0,4}?)(UP|DOWN)/g;

/**
 * @typedef {object} Clause 说明里的一个分句
 * @property {string} clause
 * @property {'enemy'|Reach} side            说的是谁：没提到的沿用上一句的，一开始看技能的颜色
 * @property {'enemy'|Reach|null} mentioned  这一句自己提到的是谁
 * @property {boolean|null} holds            现在算不算数：正文总是算；带条件的补充看条件满不满足，说不准是 null
 * @property {number} times                  攒着的层数够满足几次
 * @property {string} note                   出自哪一段补充，正文是空的
 */

/** @param {import('./skill-notes.js').SkillUser} [user] 使用者现在的样子 @returns {Clause[]} */
export function clausesOf(rawText, iconType, user = ANYONE) {
  const text = digitizeKanji(normalizeText(rawText)).replace(SHARED_CHANGE, '$1$6/$3$5$6');
  const split = (part) => part.split(CLAUSE_SEPARATOR).map((clause) => clause.trim());
  const [main, ...notes] = text.split(NOTE_SEPARATOR).map((part) => part.trim());
  const clauses = [
    ...split(main).map((clause) => ({ clause, holds: true, times: 1, note: '' })),
    ...notes.flatMap((note) => readNote(split(note), main, user).map((read) => ({ ...read, note }))),
  ];

  let side = iconType === 1 || iconType === 4 ? 'enemy' : 'self';
  return clauses.map((read) => {
    const mentioned = sideOf(read.clause);
    side = mentioned ?? side;
    return { ...read, side, mentioned };
  });
}

/** 分句里提到的奥义槽上升量，没有就是 0。 */
export const chargeIn = (clause) => (CHARGE_BAR.test(clause) && !CHARGE_LOSS_OR_RATE.test(clause) ? Number(/(\d+)\s*%/.exec(clause)?.[1] ?? 10) : 0);

/** 分句里提到的 FC 槽上升量，没提到是 0，没写多少按 10。 */
export function chainGaugeIn(clause) {
  const match = CHAIN_GAUGE.exec(clause);
  return match && !CHARGE_LOSS_OR_RATE.test(clause) ? (firstNumber(match) ?? 10) : 0;
}

export const mentionsHeal = (clause) => HEAL.test(clause);
export const mentionsSureTa = (clause) => SURE_TA.test(clause);
export const mentionsInstantCa = (clause) => INSTANT_CA.test(clause);
export const mentionsCaRepeat = (clause) => CA_REPEAT.test(clause);
export const mentionsExtraAttack = (clause) => EXTRA_ATTACK.test(clause);
/** 「再攻击」一共出手几次，没提到是 0。 */
export function multiAttackIn(clause) {
  const match = MULTI_ATTACK.exec(clause);
  return match ? Math.max(2, firstNumber(match) ?? 2) : 0;
}
export const mentionsOmenCancel = (clause) => CANCEL_OMEN.test(clause);
export const isPlain = (clause) => /無属性|无属性|\bplain\b/i.test(clause);
/** 「2回発動」：整个技能重复几次，没写是 1。 */
export const repeatIn = (clause) => (/\btwice\b/i.test(clause) ? 2 : (firstNumber(REPEAT.exec(clause)) ?? 1));
/** 提到的防守手段，见 DEFENSES。 */
export const defensesIn = (clause) => Object.keys(DEFENSE_WORDS).filter((defense) => DEFENSE_WORDS[defense].test(clause));

/** 「除自己以外」当作全队都加、自己再扣掉。只给主角的当作给自己，技能多半就是主角的。 */
function addCharge(charge, reach, amount) {
  if (reach === 'party' || reach === 'others') charge.party += amount;
  if (reach === 'others') charge.self -= amount;
  if (reach === 'self' || reach === 'leader') charge.self += amount;
}

/** 某个效果管不管得到这个人。 @param {Reach|null} reach @param {{isUser: boolean, isLeader: boolean}} who */
export function reaches(reach, { isUser, isLeader }) {
  return reach === 'party' || (reach === 'self' && isUser) || (reach === 'others' && !isUser) || (reach === 'leader' && isLeader);
}

/**
 * @param {string} rawText 技能说明原文
 * @param {number} iconType 技能图标颜色：1 红（伤害）2 绿（回复）3 黄（强化）4 蓝（弱体）
 * @param {import('./skill-notes.js').SkillUser} [user] 使用者现在的样子，带条件的补充要看它；不给就不算那些补充
 * @returns {SkillEffect}
 */
export function parseSkill(rawText, iconType, user) {
  const effect = {
    hits: 0,
    plain: false,
    debuffs: 0,
    statuses: [],
    dispels: 0,
    charge: { self: 0, party: 0 },
    instantCa: null,
    caRepeat: null,
    ta: null,
    extraAttack: null,
    lacksAttack: false,
    multiAttack: null,
    chainGauge: 0,
    readiesSkills: false,
    perTurn: 1,
    again: 0,
    defenses: [],
    heal: iconType === 2,
    cancelsOmen: false,
  };

  let repeat = 1;
  for (const { clause, side, mentioned, holds, times } of clausesOf(rawText, iconType, user)) {
    if (!holds) {
      if (holds === false && mentionsExtraAttack(clause)) effect.lacksAttack = true;
      continue;
    }
    const reach = side === 'enemy' ? 'self' : side;

    repeat = Math.max(repeat, repeatIn(clause));
    effect.perTurn = Math.max(effect.perTurn, PER_TURN.test(clause) ? (firstNumber(PER_TURN.exec(clause)) ?? 2) : 1);
    if (USABLE_AGAIN.test(clause)) effect.again = Math.max(effect.again, times);
    if (READIES_SKILLS.test(clause)) effect.readiesSkills = true;
    effect.chainGauge += chainGaugeIn(clause);
    if (mentionsOmenCancel(clause)) effect.cancelsOmen = true;
    if (mentionsExtraAttack(clause)) {
      effect.extraAttack = reach;
      continue;
    }
    if (mentionsCaRepeat(clause)) {
      effect.caRepeat = reach;
      continue;
    }
    const strikes = multiAttackIn(clause);
    if (strikes > 0) {
      effect.multiAttack = { reach, count: strikes };
      continue;
    }

    const hits = countHits(clause);
    const dispels = mentioned === null || mentioned === 'enemy' ? countDispels(clause) : 0;
    effect.hits += hits;
    effect.dispels += dispels;
    if (hits > 0 && isPlain(clause)) effect.plain = true;

    const defenses = defensesIn(clause);
    effect.defenses.push(...defenses.filter((defense) => !effect.defenses.includes(defense)));

    if (side === 'enemy') {
      if (hits > 0 || dispels > 0 || defenses.length > 0) continue;
      const statuses = findStatuses(clause);
      effect.statuses.push(...statuses);
      effect.debuffs += countDebuffs(clause, statuses);
    } else {
      addCharge(effect.charge, reach, chargeIn(clause));
      if (mentionsHeal(clause)) effect.heal = true;
      if (mentionsInstantCa(clause)) effect.instantCa = reach;
      if (mentionsSureTa(clause)) effect.ta = reach;
    }
  }

  // 红技能一定会造成伤害，说明里没写次数时按 1 次算。
  if (iconType === 1 && effect.hits === 0 && !effect.extraAttack) effect.hits = 1;
  effect.hits *= repeat;
  effect.debuffs *= repeat;
  effect.dispels *= repeat;
  return effect;
}
