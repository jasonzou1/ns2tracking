/**
 * 增益的种类：从技能说明、状态的名字和详情里认，叫法和练习场的状态表一致。
 * 同一件事，说明里写「トリプルアタック確率UP」，详情里写「3回攻撃の発生確率が上昇した状態」，两种写法都要认得。
 */
import { STATUS_BOOK } from './practice/status-book.js';

const UP = '(?:が|の)?(?:大幅)?(?:に)?(?:UP|上昇|提升|上升)';
const UP_EN = '(?: (?:is |are )?(?:sharply |greatly )?(?:up|boost(?:ed)?)\\b)';
/** 后面跟着「UP」「上昇」才算。 @param {string} words 日文、中文 @param {string} [english] */
const raised = (words, english) => new RegExp(`(?:${words})${UP}${english ? `|\\bboost to (?:${english})\\b|\\b(?:${english})${UP_EN}` : ''}`, 'i');
/** 前面说了是哪一种伤害的，归到那一种去。 */
const ANY_DAMAGE = '(?<!通常攻撃の?|普攻的?|奥義の?|奥义的?|アビリティの?|技能的?|カウンターで|で)';

/** 一句话里可以有好几种，例如「攻防UP」。 @type {[keyof typeof STATUS_BOOK, RegExp][]} */
const ATTACK_WORDS = [
  ['elementAtkUp', raised('[火水土風光闇自风暗]属性(?:攻撃|攻击)力?', '(?:fire|water|earth|wind|light|dark|elemental) atk')],
  ['atkUp', raised('(?<!属性)(?:攻撃|攻击)力?|(?<!属性)攻防', '(?<!(?:fire|water|earth|wind|light|dark|elemental) )atk')],
  ['daUp', raised('ダブルアタック(?:確)?率|2回攻撃の発生確率|連続攻撃(?:確)?率|二连(?:击)?(?:概)?率|(?<![二三])连(?:续攻)?击(?:概)?率', '(?:double|multi) ?attack rate|[dm]a(?: rate)?')],
  ['taUp', raised('トリプルアタック(?:確)?率|3回攻撃の発生確率|連続攻撃(?:確)?率|\\bTA|三连(?:击)?(?:概)?率|(?<![二三])连(?:续攻)?击(?:概)?率', '(?:triple|multi) ?attack rate|[tm]a(?: rate)?')],
  ['sureTa', /必ずトリプルアタック|必定三连|必TA|\bguaranteed (?:triple attack|TA)\b/i],
  ['critUp', /クリティカル(?:確)?率|会心|弱点を突いた際|暴击率?|\bcritical hit/i],
  ['caEcho', /奥義追撃|奥義発動時に[^/]*追加ダメージ|奥义追击|\bc\.?a\.? echo/i],
  ['echo', /(?<!奥義)追撃|通常攻撃時に[^/]*追加ダメージ|(?<!奥义)追击|\bbonus [^/]*?(?:dmg|damage)|(?<!c\.?a\.? )\becho\b/i],
  ['flurry', /乱撃|猛撃|通常攻撃1回毎に|ヒット数が|乱击|\bflurry\b/i],
  ['again', /攻撃行動(?:を\d+回|が増加)|再攻撃|[三3]回攻撃(?!の)|再攻击|(?:攻击行动)(?:\d+次|增加)|\d+次攻击行动|\bstrikes? (?:twice|\d+ times)|\bdouble strike/i],
  ['attackCapUp', raised('(?:通常攻撃|普攻)[の的]?(?:ダメージ|伤害)?上限', 'normal attack (?:dmg|damage) cap')],
  ['caCapUp', raised('(?:奥義|奥义)[の的]?(?:ダメージ|伤害)?上限', 'c\\.?a\\.? (?:dmg|damage) cap')],
  ['skillCapUp', raised('(?:アビリティ|技能)[の的]?(?:ダメージ|伤害)?上限', 'skill (?:dmg|damage) cap')],
  ['capUp', raised(`${ANY_DAMAGE}(?:ダメージ|伤害)上限`, '(?<!attack |skill |c\\.?a\\.? )(?:dmg|damage) cap')],
  ['attackAmplify', raised('通常攻撃(?:、カウンター)?(?:の与|で与える)?ダメージ|普攻(?:的?(?:与伤|伤害))', 'normal attack (?:dmg|damage)')],
  ['skillAmplify', raised('アビリティの?与ダメージ|技能的?与伤')],
  ['caAmplify', raised('奥義の?与ダメージ|奥义的?与伤')],
  ['amplify', new RegExp(`${ANY_DAMAGE}(?:与(?:える)?ダメージ|与伤(?:害)?)${UP}|\\bdmg amplified|\\bsupplement(?:al|ed)? (?:dmg|damage)`, 'i')],
  ['caDamageUp', raised('奥義(?:性能|ダメージ)|奥义(?:性能|伤害)', 'c\\.?a\\.? (?:dmg|damage)|charge attack (?:dmg|damage)')],
  ['skillDamageUp', raised('アビリティ(?:性能|ダメージ)|技能(?:性能|伤害)', 'skill (?:dmg|damage)')],
  ['caAgain', /奥義(?:が|を)?(?:再発動|追加で発動)|奥义(?:再次|再|追加)发动|\bcharge attack (?:activates|triggers) (?:twice|again)|\bc\.?a\.? reactivat/i],
  ['caReady', /即座に奥義|奥義(?:即時)?発動可能|奥義バースト|(?:立即|立刻|即刻)(?:可以)?(?:发动|放)奥义|\bcharge attack (?:is )?ready|\binstant charge/i],
  ['drainUp', /ダメージの一部を[^/]*吸収|HP吸収|吸收HP|\bdrain\b/i],
];
const CUT = '(?:被)?(?:ダメージ|伤害)(?:を)?(?:\\d+%)?(?:カット|軽減|减免|减轻)';
const CUT_EN = '(?:dmg|damage) (?:cut|reduc)';
const OTHER_WORDS = [
  ['defUp', raised('(?<!属性)(?:防御|防禦)力?|(?<!属性)攻防', '(?<!(?:fire|water|earth|wind|light|dark|elemental) )def')],
  ['chargeGainUp', raised('(?:奥義ゲージ|奥义槽|奥义值)(?:上昇|上升)(?:量|率)', 'charge bar (?:gain|speed)')],
  ['chargeRegen', /高揚|高扬|毎ターン奥義ゲージが上昇|每回合奥义[槽值]|\buplift\b|\bcharge bar[^/]*(?:each|every|per) turn/i],
  ['successUp', raised('弱体(?:効果|效果)?(?:成功|命中)(?:確|概)?率', 'debuff success(?: rate)?')],
  ['hostilityUp', /敵対心(?:と|(?:大幅)?UP)|ターゲットになりやすい|敌对心(?:大幅)?(?:UP|提升|上升)|\bhostility (?:up|boosted|(?:is )?(?:greatly )?boosted)|\bmore likely to be attacked/i],
  ['hostilityDown', /敵対心(?:大幅)?DOWN|ターゲットになりにくい|敌对心(?:大幅)?(?:DOWN|下降|降低)|\bhostility (?:down|lowered)|\bless likely to be attacked/i],

  ['dodge', /攻撃を(?:\d+回)?回避|完全回避|被ダメージと弱体効果を無効化|回避(?:敌人|敌方)?(?:的)?所有攻击|完全闪避|\b(?:dodge|evade)s? all/i],
  ['nullify', /無敵|被ダメージ(?:を)?(?:\d+回)?無効|无敌|伤害无效|\bunchallenged\b|\binvincib|\btakes? no (?:dmg|damage)/i],
  ['mirror', /幻影|ミラーイメージ|\bmirror image/i],
  ['dodgeUp', /回避(?:確|概)?率|闪避率|\bdodge rate/i],
  ['elementCut', new RegExp(`(?:[火水土風光闇风暗]|有利)属性(?:の)?${CUT}|\\b(?:fire|water|earth|wind|light|dark) ${CUT_EN}`, 'i')],
  ['cut', new RegExp(`(?<!属性(?:の)?(?:被)?)${CUT}|全属性(?:の)?${CUT}|(?<!(?:fire|water|earth|wind|light|dark) )\\b${CUT_EN}`, 'i')],
  ['mitigation', /被ダメージが一定値減少|ダメージの最大値|\bdmg mitigation|\btakes? (?:at most|up to)/i],
  ['shield', /バリア|一定量無効化|屏障|护盾|\bshield\b/i],
  ['endure', /ガッツ|不死身|HP(?:が)?1(?:で|残)|免死|\bundying\b|\bendure\b/i],
  ['revive', /自動復活|戦闘不能時に復活|自动复活|\bauto-?revive/i],
  ['cover', /かばう|代わりに受ける|援护|守护效果|\bsubstitute\b/i],
  ['counter', /カウンター(?!で)|反撃|反击|\bcounters?\b/i],
  ['immune', /(?<!ダメージと)弱体(?:効果|效果)?(?:を)?(?:\d+回)?(?:無効|无效)|\bveil\b/i],
  ['resistUp', raised('弱体(?:効果|效果)?耐性', 'debuff res(?:istance|\\.)?')],
  ['dispelGuard', /ディスペルガード|強化効果の無効化と短縮|強化効果が無効化されない|驱散(?:无效|免疫)|\bdispel cancel/i],
  ['regen', /再生|毎ターンHPが回復|每回合(?:HP)?(?:恢复|回复)|\bregen|\brefresh\b/i],
  ['revitalize', /活性|\brevitalize\b/i],
  ['healingUp', raised('回復(?:性能|量)|回復アビリティの回復量|回复(?:性能|量)', 'healing')],
  ['healingCapUp', raised('回復(?:の)?上限|回复上限', 'healing cap')],
  ['hpUp', raised('最大HP', 'max hp')],
  ['crest', /刻印|魔力が増幅|\bcrests?\b/i],
];
const WORDS = [...ATTACK_WORDS, ...OTHER_WORDS];

/** 敌人打不进去时，开了白费的。 */
const FOR_ATTACK = new Set(ATTACK_WORDS.map(([kind]) => kind));
/** 用来挡伤害的，没有要挡的时候不用开。 */
const GUARDS = new Set(['dodge', 'nullify', 'mirror', 'elementCut', 'cut', 'mitigation', 'shield', 'endure', 'cover']);
/** 一下都不会受到的。两个同时开，就有一个白开了。 */
const BLOCKS = new Set(['dodge', 'nullify', 'mirror']);
/** 只有奥义、只有普攻用得上的。 */
const FOR_CA = new Set(['caEcho', 'caCapUp', 'caAmplify', 'caDamageUp', 'caAgain']);
const FOR_NORMAL = new Set(['daUp', 'taUp', 'sureTa', 'echo', 'flurry', 'attackCapUp', 'attackAmplify']);

const all = (group) => (kinds) => kinds.length > 0 && kinds.every((kind) => group.has(kind));
export const isForAttack = all(FOR_ATTACK);
export const isGuard = all(GUARDS);
export const isBlock = all(BLOCKS);
export const isForCa = all(FOR_CA);
export const isForNormal = all(FOR_NORMAL);

/** 一段文字里提到的增益，见 STATUS_BOOK。 @returns {string[]} */
export const kindsIn = (text) => WORDS.filter(([, words]) => words.test(text)).map(([kind]) => kind);

export const kindLabel = (kind) => STATUS_BOOK[kind].label;
