/**
 * 从技能（或召唤石）的说明文字推断它对解除预兆有什么贡献。
 *
 * 这只是没有实战数据时的初始估计：说明文字不写伤害数值，弱体也可能 miss。
 * 技能用过之后，learner.js 会改用实际打出来的结果。
 */
import { digitizeKanji, normalizeText } from './text.js';
import { findStatuses } from './statuses.js';

/**
 * @typedef {object} SkillEffect
 * @property {number} hits       对敌伤害次数
 * @property {boolean} plain     造成的是无属性伤害
 * @property {number} debuffs    弱体个数
 * @property {string[]} statuses 能认出名字的弱体
 * @property {number} dispels    驱散强化的个数，全部驱散记为 ALL_BUFFS
 * @property {{self: number, party: number}} charge 奥义槽增加量（百分点）
 * @property {'self'|'party'|null} instantCa   立即可以放奥义
 * @property {'self'|'party'|null} ta          必定三连击
 * @property {'self'|'party'|null} extraAttack 不消耗回合的普通攻击
 * @property {string[]} defenses 见 DEFENSES
 * @property {boolean} heal
 * @property {boolean} cancelsOmen 直接解除预兆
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

const SIDES = [
  { side: 'enemy', words: /[敵敌](?![対对])|ターゲット|目标|目標|\bfoes?\b|\benem(?:y|ies)\b/i },
  { side: 'party', words: /味方(?!単体)|参戦者|我方(?!单体|单人)|队友|参战者|\b(?:all )?allies\b|\bparty\b/i },
  { side: 'self', words: /自分|自身|自己|使用者|味方単体|我方单体|我方单人|\bcaster\b|\bself\b|\ban ally\b/i },
];

/** 出现「伤害」但不是在打敌人的说法：减伤、增伤、受伤、上限等。 */
const NOT_AN_ATTACK =
  /ダメージ(?:を)?(?:\d+%)?(?:カット|軽減|無効|吸収|上限|性能|UP|DOWN|上昇)|[被与]ダメージ|追加ダメージ|ダメージ(?:を受|時)|受けるダメージ|ダメージ\d*回?無効|伤害(?:量)?(?:\d+%)?[^/]{0,2}(?:减|減|上限|性能|免疫|无效|吸收|转|UP|DOWN|提升|上升|降低)|(?:减免|减轻|免疫)[^/]*伤害|受到|追加伤害|追击|反击|越[高大多]|ほど|\b(?:dmg|damage) (?:cap|cut|taken|dealt|boost|up|down|reduc)|\btake|\bsupplemental|\becho|\bcounter/i;
const DAMAGE = /ダメージ|伤害|傷害|\bdamage\b|\bdmg\b/i;
const MULTI_HIT =
  /(\d+)\s*回[^/]{0,12}(?:ダメージ|攻撃)|(?:造成|发动|进行|给予)(\d+)次[^/]{0,10}(?:伤害|攻击(?!行动))|(\d+)次[^/]{0,4}属性伤害|(\d+)ヒット|(\d+)[- ]hits?\b|(?:dmg|damage)[^/]{0,20}\b(\d+) times|hits? (\d+) times/i;
const REPEAT = /(\d)回発動|发动(\d)次(?!单体|攻击)|\bactivates? (?:(twice)|(\d) times)/i;
const DISPEL_JA = /強化効果を?(全て|すべて|\d+)?[^/]{0,3}(?:無効化|消去|解除)/;
const DISPEL_ZH = /(?:驱散|消除|消去)(?!免疫)[^/\d]{0,8}?(全部|所有|\d+)?[^/\d]{0,3}(?:强化|增益|BUFF)/i;
const DISPEL_EN = /\b(?:remov|dispel)\w*[^/]{0,12}?(all|\d+)?\s*buffs?\b/i;
const CHARGE_BAR = /(?:奥義ゲージ|奥义值|奥义槽|\bcharge bar\b)[^/]*(?:UP|%)|%[^/]*\bcharge bar\b/i;
const CHARGE_LOSS_OR_RATE = /上昇量|上升量|最大値|最大值|消費|消耗|DOWN|減少|减少|\bbar gain\b|\bconsum/i;
const INSTANT_CA = /即座に奥義|(?:立即|立刻|即时|即刻)发动奥义|\bcharge attack (?:is )?ready\b|\binstantly (?:ready|use)/i;
const SURE_TA = /必ずトリプルアタック|必定三连|必TA|\bguaranteed (?:triple attack|TA)\b/i;
const EXTRA_ATTACK = /ターン(?:経過|進行)なし[^/]*攻撃|不经过回合[^/]*攻击|\battack[^/]*without using (?:up )?a turn/i;
const HEAL = /HP(?:を)?(?:大幅)?回復|(?:恢复|回复)[^/]{0,6}HP|HP[^/]{0,4}(?:恢复|回复)|\bheal|\brestor\w* [^/]*HP/i;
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
  if (!match) return /ディスペル|\bdispel\b/i.test(clause) ? 1 : 0;
  if (/全て|すべて|全部|所有|all/i.test(match[1] ?? '')) return ALL_BUFFS;
  return Number(match[1]) || 1;
}

/** 叫不出名字的弱体也算一个：指向敌人的「××DOWN」或「××効果」。 */
function countDebuffs(clause, statuses) {
  if (statuses.length > 0) return statuses.length;
  return /DOWN|(?:効果|效果|状態|状态)(?:を付与)?(?:\(.*\))?$|\binflict/i.test(clause) ? 1 : 0;
}

const CLAUSE_SEPARATOR = /[\n/。;]|(?<=\S)、(?=\S)|\.\s/;
const NOTE_SEPARATOR = /[◆●★]/;
/** 「回避时追加……」「HP50%以下时……」这类补充不一定触发，估计时不算进去。 */
const CONDITIONAL = /[時时](?:[、,:に]|追加|额外|$)|たびに|度に|毎に|每次|场合|場合|处于|状[態态][の的]|消[耗费費]|\bwhen(?:ever)?\b|\bif\b/i;

/** 「敵の攻撃/防御DOWN」：斜线两边共用一个 DOWN，拆开之前先补全。 */
const SHARED_CHANGE = /(攻撃|攻击)(力)?[/・](防御)(力)?([^/]{0,4}?)(UP|DOWN)/g;

/** 拆成分句，丢掉有触发条件的补充说明。 */
function splitClauses(rawText) {
  const text = digitizeKanji(normalizeText(rawText)).replace(SHARED_CHANGE, '$1$6/$3$5$6');
  const [main, ...notes] = text.split(NOTE_SEPARATOR);
  return [main, ...notes.filter((note) => !CONDITIONAL.test(note))].flatMap((part) => part.split(CLAUSE_SEPARATOR));
}

/**
 * 每个分句说的是谁：没提到的沿用上一句的，一开始看技能的颜色。
 * @returns {{clause: string, side: 'enemy'|'party'|'self', mentioned: 'enemy'|'party'|'self'|null}[]}
 */
export function clausesOf(rawText, iconType) {
  let side = iconType === 1 || iconType === 4 ? 'enemy' : 'self';
  return splitClauses(rawText).map((clause) => {
    const mentioned = sideOf(clause);
    side = mentioned ?? side;
    return { clause, side, mentioned };
  });
}

/** 分句里提到的奥义槽上升量，没有就是 0。 */
export const chargeIn = (clause) => (CHARGE_BAR.test(clause) && !CHARGE_LOSS_OR_RATE.test(clause) ? Number(/(\d+)\s*%/.exec(clause)?.[1] ?? 10) : 0);

export const mentionsHeal = (clause) => HEAL.test(clause);
export const mentionsSureTa = (clause) => SURE_TA.test(clause);
export const mentionsInstantCa = (clause) => INSTANT_CA.test(clause);
export const mentionsExtraAttack = (clause) => EXTRA_ATTACK.test(clause);
export const mentionsOmenCancel = (clause) => CANCEL_OMEN.test(clause);
export const isPlain = (clause) => /無属性|无属性|\bplain\b/i.test(clause);
/** 「2回発動」：整个技能重复几次，没写是 1。 */
export const repeatIn = (clause) => (/\btwice\b/i.test(clause) ? 2 : (firstNumber(REPEAT.exec(clause)) ?? 1));
/** 提到的防守手段，见 DEFENSES。 */
export const defensesIn = (clause) => Object.keys(DEFENSE_WORDS).filter((defense) => DEFENSE_WORDS[defense].test(clause));

/**
 * @param {string} rawText 技能说明原文
 * @param {number} iconType 技能图标颜色：1 红（伤害）2 绿（回复）3 黄（强化）4 蓝（弱体）
 * @returns {SkillEffect}
 */
export function parseSkill(rawText, iconType) {
  const effect = {
    hits: 0,
    plain: false,
    debuffs: 0,
    statuses: [],
    dispels: 0,
    charge: { self: 0, party: 0 },
    instantCa: null,
    ta: null,
    extraAttack: null,
    defenses: [],
    heal: iconType === 2,
    cancelsOmen: false,
  };

  let repeat = 1;
  for (const { clause, side, mentioned } of clausesOf(rawText, iconType)) {
    const ownSide = side === 'party' ? 'party' : 'self';

    repeat = Math.max(repeat, repeatIn(clause));
    if (mentionsOmenCancel(clause)) effect.cancelsOmen = true;
    if (mentionsExtraAttack(clause)) {
      effect.extraAttack = ownSide;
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
      effect.charge[ownSide] += chargeIn(clause);
      if (mentionsHeal(clause)) effect.heal = true;
      if (mentionsInstantCa(clause)) effect.instantCa = ownSide;
      if (mentionsSureTa(clause)) effect.ta = ownSide;
    }
  }

  // 红技能一定会造成伤害，说明里没写次数时按 1 次算。
  if (iconType === 1 && effect.hits === 0 && !effect.extraAttack) effect.hits = 1;
  effect.hits *= repeat;
  effect.debuffs *= repeat;
  effect.dispels *= repeat;
  return effect;
}
