/**
 * wiki 上的状态名对应练习场状态表里的哪一种，见 ../practice/status-book.js。
 * 这里只收游戏里通用的状态；角色自己的状态（例如「Endflare」）另外按名字记。
 */

/** 名字统一成小写，去掉数值和属性之后再查。 @type {Record<string, string>} */
export const STATUS_WORDS = {
  /* 攻击 */
  'atk up': 'atkUp',
  'da up': 'daUp',
  'ta up': 'taUp',
  'multiattack up': 'multiUp',
  'multiattack rate up': 'multiUp',
  'da/ta up': 'multiUp',
  'da & ta up': 'multiUp',
  'critical hit rate up': 'critUp',
  'crit rate up': 'critUp',
  'critical up': 'critUp',
  'dmg cap up': 'capUp',
  'na dmg cap up': 'attackCapUp',
  'ca dmg up': 'caDamageUp',
  'ca dmg cap up': 'caCapUp',
  'ca cap up': 'caCapUp',
  'special ca dmg cap up': 'specialCaCapUp',
  'cb dmg up': 'chainDamageUp',
  'cb dmg cap up': 'chainCapUp',
  'skill dmg up': 'skillDamageUp',
  'skill dmg cap up': 'skillCapUp',
  'dmg amplified': 'amplify',
  'dmg up': 'amplify',
  'na dmg amplified': 'attackAmplify',
  'na dmg up': 'attackAmplify',
  'skill dmg amplified': 'skillAmplify',
  'amplify skill dmg': 'skillAmplify',
  'ca dmg amplified': 'caAmplify',
  'supplemental dmg': 'supplement',
  'supplemental na dmg': 'attackSupplement',
  'supplemental skill dmg': 'skillSupplement',
  'skill supplemental dmg': 'skillSupplement',
  'supplemental ca dmg': 'caSupplement',
  strength: 'stamina',
  jammed: 'enmity',
  hype: 'hype',
  'sharp atk up': 'sharp',
  "assassin's aim": 'sharp',
  keen: 'keen',
  'double strike': 'again',
  'triple strike': 'thrice',
  'quadruple strike': 'fourfold',
  'attack count': 'moreRounds',
  flurry: 'flurry',
  'attack all': 'attackAll',
  'guaranteed da': 'sureDa',
  'guaranteed ta': 'sureTa',
  'ca reactivation': 'caAgain',
  'ca flash': 'caReady',
  'instant recast': 'recasts',
  'piercing sight': 'exploits',
  drain: 'drainUp',
  'debuff success boosted': 'successUp',
  'debuff success up': 'successUp',
  'debuff success rate up': 'successUp',
  'charge bar gain up': 'chargeGainUp',
  uplifted: 'chargeRegen',

  /* 防守 */
  'def up': 'defUp',
  'dmg cut': 'cut',
  armored: 'armored',
  'dmg mitigation': 'mitigation',
  'dmg absorption': 'absorb',
  repel: 'repel',
  shield: 'shield',
  unchallenged: 'nullify',
  'dodge all': 'dodge',
  'mirror image': 'mirror',
  'dodge rate up': 'dodgeUp',
  'dodge/tank-and-counter': 'counter',
  'tank-and-counter': 'counter',
  'dodge-and-counter': 'counter',
  'full-force counter': 'counter',
  substitute: 'cover',
  'full hostility': 'fullHostility',
  'hostility up': 'hostilityUp',
  'hostility down': 'hostilityDown',
  veil: 'immune',
  immune: 'immuneAll',
  vaccine: 'vaccine',
  "death's grace": 'deathGrace',
  'dispel cancel': 'dispelGuard',
  refresh: 'regen',
  revitalize: 'revitalize',
  'debuff res up': 'resistUp',
  'debuff resistance up': 'resistUp',
  'healing up': 'healingUp',
  'healing cap up': 'healingCapUp',
  'max hp up': 'hpUp',
  'hp up': 'hpUp',
  undying: 'undying',
  guts: 'endure',
  autorevive: 'revive',
  autorevived: 'revive',

  /* 弱体 */
  'atk down': 'atkDown',
  'def down': 'defDown',
  'da down': 'daDown',
  'ta down': 'taDown',
  'multiattack down': 'multiDown',
  'debuff res down': 'resistDown',
  'debuff resistance down': 'resistDown',
  'sa dmg lowered': 'specialDown',
  'sa dmg down': 'specialDown',
  'special attack dmg lowered': 'specialDown',
  'dmg taken amplified': 'takenUp',
  'dmg taken boosted': 'takenUp',
  'dmg taken up': 'takenUp',
  'charge bar gain down': 'chargeGainDown',
  'max hp lowered': 'hpDown',
  'healing down': 'healingDown',
  'healing specs down': 'healingDown',
  'accuracy lowered': 'accuracyDown',
  blinded: 'blind',
  delay: 'slow',
  gravity: 'gravity',
  burned: 'burn',
  poisoned: 'poison',
  putrefied: 'decay',
  'badly poisoned': 'venom',
  corrosion: 'corrosion',
  charmed: 'charm',
  enticed: 'charm',
  sleep: 'sleep',
  comatose: 'comatose',
  paralyzed: 'paralyze',
  petrified: 'petrify',
  stone: 'stone',
  stunned: 'stun',
  "can't act": 'stun',
  coldcage: 'icePrison',
  'stared stiff': 'staredStiff',
  terrorized: 'fear',
  'ca sealed': 'noCa',
  'skill sealed': 'noSkill',
  shorted: 'noCharge',
  zombified: 'undead',
  singed: 'singed',
  toxicosis: 'toxicosis',
  tune: 'tune',
  glaciate: 'glaciate',
  thunderstruck: 'thunderstruck',
  foxflame: 'foxflame',
  onslaught: 'onslaught',
  confrontation: 'confrontation',
  forfeit: 'forfeit',
  bounty: 'bounty',
};

/** 「Fire ATK Up」这种名字里带属性的。 @type {Record<string, string>} */
export const ELEMENT_WORDS = {
  'atk up': 'elementAtkUp',
  'atk down': 'elementAtkDown',
  'def up': 'elementResist',
  'def down': 'elementDefDown',
  cut: 'elementCut',
  'dmg cut': 'elementCut',
  'dmg lowered': 'elementResist',
  switch: 'converts',
};

/** 各属性的刻印，效果都是「这种属性的魔力提升」，拿来做条件。 */
export const CRESTS = { hellfire: 'fire', deluge: 'water', wasteland: 'earth', typhoon: 'wind', aurora: 'light', oblivion: 'dark' };

/**
 * 英文的项目 → 改变哪些数值，键见 ../practice/mods.js 的 EXTRA_MODS 和 ../damage/bonuses.js。
 * 被动里的「50% boost to ATK」和状态里的「ATK is boosted」都用这个。
 */
export const STATS = {
  atk: ['attack'],
  def: ['defense'],
  'atk and def': ['attack', 'defense'],
  hp: ['hp'],
  'max hp': ['hp'],
  'dmg cap': ['cap'],
  'maximum amount of dmg that can be dealt per hit': ['cap'],
  'na dmg cap': ['attackCap'],
  'normal attack dmg cap': ['attackCap'],
  'ca dmg': ['caDamage'],
  'ca dmg cap': ['caCap'],
  'maximum amount of ca dmg that can be dealt': ['caCap'],
  'special ca dmg cap': ['specialCaCap'],
  'skill dmg': ['skillDamage'],
  'skill dmg cap': ['skillCap'],
  'maximum amount of skill dmg that can be dealt per hit': ['skillCap'],
  'chain burst dmg': ['chainDamage'],
  'chain burst dmg cap': ['chainCap'],
  'da rate': ['da'],
  'double attack rate': ['da'],
  'ta rate': ['ta'],
  'triple attack rate': ['ta'],
  'multiattack rate': ['da', 'ta'],
  'multiattack rates': ['da', 'ta'],
  'critical hit rate': ['crit'],
  'dodge rate': ['evade'],
  'charge bar gain': ['chargeGain'],
  'debuff resistance': ['resist'],
  'debuff success rate': ['success'],
  'debuff effect success rate': ['success'],
  'healing cap': ['healingCap'],
  'recovery cap': ['healingCap'],
  hostility: ['hostility'],
  'dmg taken': ['taken'],
};

/** 写在强度里、但不是状态名的：「20% DMG Lowered」。 @type {Record<string, Record<string, number>>} */
export const NAMED_MODS = {
  'dmg lowered': { taken: -1 },
  'dmg taken boosted': { taken: 1 },
  'dmg taken': { takenSupplement: 1 },
  'skill dmg taken': { skillTakenSupplement: 1 },
};

const ELEMENT_ZH = { fire: '火', water: '水', earth: '土', wind: '风', light: '光', dark: '暗' };
/** 中文说明里的 {1} 换成匹配到的内容，属性换成中文。 */
const filled = (zh, match) => zh.replace(/\{(\d)\}/g, (_, index) => ELEMENT_ZH[match[index]?.toLowerCase()] ?? match[index] ?? '');
/**
 * 在下面的表里找一句话：中文怎么说，起什么作用。中文按匹配到的内容拼，拼不出来的当作没找到。
 * @param {[RegExp, string | ((match: string[]) => string|null), (object | ((match: string[]) => object))?][]} table
 * @returns {{zh?: string}|null} 只是解释、不用显示的没有 zh
 */
export function lookUp(table, words) {
  for (const [pattern, says, meaning] of table) {
    const match = pattern.exec(words);
    const zh = match && (typeof says === 'function' ? says(match) : filled(says, match));
    if (!match || zh === null) continue;
    const about = typeof meaning === 'function' ? meaning(match) : meaning;
    return { zh: zh || (about?.isIdle ? undefined : words), ...about };
  }
  return null;
}

/** 句子后面的时机，放到前面去说；看不懂时整句都不翻译，不能漏掉前提。 */
const timed = (moment, zh) => {
  const when = moment ? lookUp(OCCASIONS, moment.trim())?.zh : '';
  return when === undefined ? null : `${when}${zh}`;
};
const FOES = { 'all foes': '敌方全体', 'random foes': '随机敌人', 'a random target': '随机敌人' };

/**
 * 说明状态作用的短句：中文怎么说，起什么作用，见 own-status.js 的 Phrase。写在前面的优先。
 * 「ATK is boosted」这种只说数值变多变少的，用上面的 STATS。作用里的数值写在句子里的，按匹配到的内容算。
 * @type {Parameters<typeof lookUp>[0]}
 */
export const PHRASES = [
  /* 数值 */
  [/^ATK is (?:greatly |sharply )?boosted based on how low (?:\w+ )?HP is/i, 'HP 越低攻击越高'],
  [/^ATK is (?:greatly |sharply )?boosted based on how high (?:\w+ )?HP is/i, 'HP 越高攻击越高'],
  [/^(fire|water|earth|wind|light|dark) ATK is (?:greatly |sharply )?boosted$/i, '{1}属性攻击提升', { mods: ['element'] }],
  [/^Attacks made with elemental superiority have a chance/i, '有几率暴击', { mods: ['crit'] }],
  [/^Attacks made with elemental superiority deal boosted DMG$/i, '打有利属性必定暴击'],
  [/^(?:NA DMG (?:dealt )?is (?:greatly |sharply )?amplified|Amplify NA DMG)$/i, '普攻伤害增幅', { mods: ['attackAmplify'] }],
  [/^(?:Skill DMG (?:dealt )?is (?:greatly |sharply )?amplified|Amplify skill DMG)$/i, '技能伤害增幅', { mods: ['skillAmplify'] }],
  [/^(?:CA DMG (?:dealt )?is (?:greatly |sharply )?amplified|Amplify CA DMG)$/i, '奥义伤害增幅', { mods: ['caAmplify'] }],
  [/^(?:DMG (?:dealt )?is (?:greatly |sharply )?amplified|Amplify DMG)$/i, '造成的伤害增幅', { mods: ['amplify'] }],
  [/^DMG dealt is (?:greatly |sharply )?lowered$/i, '造成的伤害减少', { mods: ['amplify'], sign: -1 }],
  [/^Skill DMG taken is supplemented$/i, '受到的技能伤害固定追加', { mods: ['skillTakenSupplement'] }],
  [/^DMG taken is supplemented(?: based on (?:the )?(?:number of |foe's )?debuffs)?$/i, '受到的伤害固定追加', { mods: ['takenSupplement'] }],
  [/^(?:NA DMG (?:dealt )?is supplemented|Supplement NA DMG)$/i, '普攻伤害固定追加', { mods: ['attackSupplement'] }],
  [/^(?:Skill DMG (?:dealt )?is supplemented|Supplement skill DMG)$/i, '技能伤害固定追加', { mods: ['skillSupplement'] }],
  [/^(?:CA DMG (?:dealt )?is supplemented|Supplement CA DMG)$/i, '奥义伤害固定追加', { mods: ['caSupplement'] }],
  [/^(?:DMG (?:dealt )?is supplemented|Supplemental DMG|Supplement DMG(?: dealt)?)$/i, '伤害固定追加', { mods: ['supplement'] }],
  [/^(?:Supplemental DMG to critical hits|Supplement critical hit DMG)$/i, '暴击时伤害固定追加', { mods: ['critSupplement'] }],
  [/^Deals bonus (fire|water|earth|wind|light|dark) DMG(?: (?:for|upon|on) (?:one-foe )?(?:one-ally )?(?:normal )?attacks)?$|^Bonus (fire|water|earth|wind|light|dark) DMG effect(?: while in effect)?$/i, '{1}{2}属性追击', { mods: ['echo'] }],
  [/^Deals bonus superior element DMG for (?:one-foe )?(?:one-ally )?(?:normal )?attacks$/i, '有利属性追击', { mods: ['echo'] }],
  [/^Maximum amount of DMG that can be dealt per CA to foes who cap CA DMG is boosted$/i, '奥义特殊上限提升', { mods: ['specialCaCap'] }],
  [/^(?:(\d+)% DMG reduction|Taking (\d+)% less DMG)$/i, '减伤 {1}{2}%', ([, a, b]) => ({ given: { flat: { cut: Number(a ?? b) } } })],
  [/^(?:(\d+)% reduced DMG taken|DMG taken is lowered by (\d+)%|100% chance of taking (\d+)% less DMG(?: effect)?)$/i, '受到的伤害 -{1}{2}{3}%', ([, a, b, c]) => ({ given: { flat: { taken: -Number(a ?? b ?? c) } } })],
  [/^(?:Takes?|Receives?) (\d+)% more DMG$/i, '受到的伤害 +{1}%', ([, percent]) => ({ given: { flat: { taken: Number(percent) } } })],
  [/^(?:DMG (?:taken|received) is|Taking DMG is) (?:greatly |sharply )?(?:lowered|reduced)$/i, '受到的伤害减少', { mods: ['taken'], sign: -1 }],
  [/^(?:DMG taken is (?:greatly |sharply )?amplified|Amplify DMG taken|Boost to DMG taken)$/i, '受到的伤害增加', { mods: ['taken'] }],
  [/^(?:Attacks|Normal attacks) have a (?:slight )?chance to miss$/i, '普攻有几率打空', { mods: ['miss'] }],
  [/^Attacks and special attacks have a chance to miss$/i, '普攻、特殊技有几率打空', { mods: ['miss', 'specialMiss'] }],

  /* 每回合 */
  [/^Charge bar will be boosted to (\d+)% at (?:the )?end of (?:the )?turn$|^(100)% boost to charge bar at end of turn$/i, '回合结束时奥义槽涨到 {1}{2}%', ([, a, b]) => ({ given: { perTurn: 'fill', value: Number(a ?? b), unit: '%' } })],
  [/^Consumes (\d+)% (?:of )?(?:caster's )?charge bar (?:every|each|at end of) turn$/i, '每回合奥义槽 -{1}%', ([, percent]) => ({ given: { perTurn: 'charge', value: -Number(percent), unit: '%' } })],
  [/^(?:Consumes (\d+)% of max HP|(\d+)% hit to max HP) (?:every|each|at end of) turn$/i, '每回合消耗最大 HP 的 {1}{2}%', ([, a, b]) => ({ given: { perTurn: 'damage', value: Number(a ?? b), unit: '%' } })],
  [/^Charge bar is boosted (?:(?:on )?(?:every|each) turn|at end of turn)$/i, '奥义槽每回合上升', { perTurn: 'charge' }],
  [/^(?:HP is (?:restored|recovered)|(?:Recovers?|Restores?) (?:caster's )?HP) (?:(?:on )?(?:every|each) turn|at end of turn)$/i, 'HP 每回合回复', { perTurn: 'heal' }],
  [/^(?:HP is lowered|HP is consumed|Takes? DMG) (?:(?:on )?(?:every|each) turn|at end of turn)$/i, 'HP 每回合减少', { perTurn: 'damage' }],

  /* 普攻、奥义、技能 */
  [/^(?:Always )?deals? (?:guaranteed )?triple attacks$|^Guaranteed (?:TA(?: Up)?|triple attacks?)$/i, '必定三连击', { flags: ['sureTa'] }],
  [/^(?:Always )?deals? (?:guaranteed )?(?:double attacks|multiattacks)$|^Guaranteed (?:DA(?: Up)?|double attacks?)$/i, '必定二连击', { flags: ['sureDa'] }],
  [/^(?:Attacks (?:twice|2 times) each turn|Double Strike(?: effect)?)$/i, '攻击两轮', { flags: ['again'] }],
  [/^Attacks (?:3|three) times each turn$/i, '攻击三轮', { flags: ['thrice'] }],
  [/^(?:Attacks 1 additional time each turn|Number of attacks is increased by 1)$/i, '每回合多攻击一轮', { flags: ['moreRounds'] }],
  [/^Normal attacks deal (\d)-hit DMG to random foes$/i, '普攻每一下拆成 {1} 段', ([, hits]) => ({ given: { flags: ['flurry'], value: Number(hits), unit: ' 段' } })],
  [/^One-foe attacks become all-foe attacks$/i, '普攻打全体', { flags: ['attackAll'] }],
  [/^(?:CA reactivates|CA activates twice|CA Reactivation effect)$/i, '奥义连放两次', { flags: ['caAgain'] }],
  [/^Instant CA standby$/i, '奥义槽没满也能放奥义', { flags: ['caReady'] }],
  [/^Elemental DMG dealt will be treated as superior to the target's element$/i, '总是打有利属性', { flags: ['exploits'] }],
  [/^No charge bar gain(?:ed)? upon normal attacks(?: (?:and|or) (?:counters|counterattacks))?$/i, '普攻不涨奥义槽', { flags: ['noAttackCharge'] }],
  [/^Charge bar doesn't rise$/i, '奥义槽不再上升', { flags: ['noCharge'] }],

  /* 防守 */
  [/^Dodges? all(?! effect)/i, '回避所有攻击', { flags: ['dodge'] }],
  [/^(?:Receives all attacks in place of (?:an ally|allies)|Receives foe attacks? in place of allies)$/i, '替队友挡攻击', { flags: ['cover'] }],
  [/^(?:Receives (?:all|foe) attacks? in place of an ally|Substitute effect|Substitutes? )/i, '替队友挡单体攻击', { flags: ['cover'] }],
  [/^Includes (?:all-foe )?all-ally attacks$/i, '连全体攻击也挡', { flags: ['coverAll'] }],
  [/^Buffs can't be removed/i, '强化不会被驱散', { flags: ['dispelGuard'] }],
  [/^Dispel Cancel effect$/i, '挡掉驱散', { flags: ['dispelGuard'] }],
  [/^Takes no DMG or debuffs(?: while in effect)?$/i, '伤害、弱体都无效', { flags: ['nullify', 'immune'] }],
  [/^(?:Immune to debuffs|Debuff immunity|Debuffs will be nullified|Takes no debuffs(?: while in effect)?)$/i, '弱体无效', { flags: ['immune'] }],
  [/^(?:Can withstand lethal DMG|Take a lethal hit without being knocked out)/i, '受到致命伤害时剩 1 HP', { flags: ['endure'] }],
  [/^Consumes 1 (?:[A-Z][\w' ]+ )to withstand lethal DMG$/i, '用掉 1 个，受到致命伤害时剩 1 HP', { flags: ['endure', 'paysLevel'] }],
  [/^Consumes 1 Tie$/i, '每次用掉 1 个', { flags: ['paysLevel'] }],
  [/^Caps? DMG taken at (\d+) per hit$/i, '每下最多受到 {1} 伤害', ([, most]) => ({ given: { flags: ['takenCap'], value: Number(most), unit: '' } })],
  [/^(?:Ends when endurance hits 0|Cancels upon exceeding DMG stack)$/i, '护盾破了就结束', { flags: ['withShield'] }],

  /* 限制 */
  [/^(?:Can't attack|Can't deal attacks|Focusing on .+ and can't attack)$/i, '不能攻击', { flags: ['noAttack'] }],
  [/^Can't attack or use CAs?$/i, '不能攻击、不能放奥义', { flags: ['noAttack'] }],
  [/^Can't attack or use skills$/i, '不能攻击、不能用技能', { flags: ['noAttack', 'noSkill'] }],
  [/^Can't normal attack$/i, '不能普攻，奥义槽满了还能放奥义', { flags: ['noNormal'] }],
  [/^Can't normal attack or use special attacks?$/i, '不能普攻、不能放特殊技', { flags: ['noNormal', 'noSpecial'] }],
  [/^Can't normal attack or use CAs?$/i, '不能普攻、不能放奥义', { flags: ['noNormal', 'noCa'] }],
  [/^Can't use special attacks?$/i, '不能放特殊技', { flags: ['noSpecial'] }],
  [/^Charge diamonds don't fill up$/i, 'CT 不再上升', { flags: ['noCt'] }],
  [/^Can't (?:act|take any action)$/i, '不能行动', { flags: ['stunned'] }],
  [/^Can't use CAs?$/i, '不能放奥义', { flags: ['noCa'] }],
  [/^Can't use skills$/i, '不能用技能', { flags: ['noSkill'] }],
  [/^Can't (?:restore HP|be healed|recover HP)$/i, '不能回复 HP', { flags: ['noHeal'] }],
  [/^Will be knocked out when effect ends/i, '效果结束时倒下', { flags: ['doomed'] }],
  [/^Elemental DMG dealt by foes is reduced to 0$/i, '打出的属性伤害变成 0', { flags: ['harmless'] }],

  /* 和战斗无关、只是解释，或者在别的地方已经算上 */
  [/^Item drop rate is boosted/i, '掉落率提升', { isIdle: true }],
  [/^(?:CAs? )?(?:is|are) activated even when set to Hold$|^CA can be used$/i, '可以放奥义', { isIdle: true }],
  [/^Uses CA when charge bar is full even if set to Hold$/i, '设成不放奥义时也会放', { isIdle: true }],
  [/^Ends upon taking DMG(?: \d+ times)?$|^Ends upon dodging$|^Leaves 1 HP$|^Excludes |^Also called|^(?:DMG )?Skill cooldowns? can't be lower than 1 turn$|^Targeted by |^does not work for Plain DMG$|^Consumed upon (?:using |CA$|linked )|^Consumed by |^Stats change for |^Can't recast$|^Anticipating each other's moves$|^Can't grant |^Unofficial status name$| is focusing on |^Focused on |^[\w ]+ is (?:granted|casted)$/i, '', { isIdle: true }],

  /* 只翻译 */
  [/^(?:Normal attack|NA)(?: and CA)? DMG dealt is partially absorbed to HP|^Partially absorbs DMG to recover HP$/i, '攻击时吸收 HP'],
  [/^(?:More likely to be attacked|Hostility is (?:sharply )?boosted|(?:Sharp boost|Boost) to hostility)$/i, '更容易被打'],
  [/^(?:Less likely to be attacked|Hostility is lowered)$/i, '不容易被打'],
  [/^(?:Full-Force )?Counters? (?:with the max number of hits )?(?:per counter )?(?:upon|when|while) /i, '挨打时反击'],
  [/^Counters with (?:the max number of hits|a skill)/i, '挨打时反击'],
  [/^Dodges and counters one-ally attacks$/i, '回避单体攻击并反击'],
  [/^CA(?:'s)? specs (?:are|is) (?:greatly |sharply )?boosted$|^Boost to CA specs$/i, '奥义性能提升'],
  [/^(?:Skill specs|Specs of \w+ skills) are boosted$/i, '技能性能提升'],
  [/^Healing specs are boosted$/i, '回复性能提升'],
  [/^Hype lvl increases each turn$/i, '亢奋每回合 +1 级'],
  [/^Recovers once from a knockout while in effect$/i, '倒下后复活一次'],
  [/^Turn-based DMG taken is lowered$/i, '每回合掉的血减少'],
  [/^Chance of lowering DMG taken$/i, '有几率减伤', { mods: ['taken'], sign: -1 }],
  [/^Armor effect$/i, '有几率减伤'],
  [/^ATK,?( DEF,)?( debuff resistance,)? and accuracy are lowered$/i, ([, defense, resist]) => `攻击${defense ? '、防御' : ''}${resist ? '、弱体耐性' : ''}、命中率下降`],
  [/^changes CA modifier to (\d+)%$/i, '奥义倍率变成 {1}%'],
  [/^(?:Chance to dodge|Chance to nullify|Chance to take no) DMG (?:and|or) debuffs$/i, '有几率躲开伤害和弱体'],
  [/^Immune to DMG and debuffs for a fixed amount while in effect$/i, '挡掉一定量的伤害，期间弱体无效'],
  [/^(?:DMG taken is (?:lowered|reduced) by a fixed amount)$/i, '每下伤害固定减少'],
  [/^Takes big DMG$/i, '受到的伤害大幅增加', { mods: ['taken'] }],
  [/^(?:Attacks are slightly limited|Attack is restricted by chance|Chance that attacks are inhibited)$/i, '有几率不行动'],
  [/^Charge bar will be boosted( .+)$/i, ([, moment]) => timed(moment, '奥义槽上升')],
  [/^Charge bar gained upon taking DMG is boosted$/i, '挨打时奥义槽涨得更多'],
  [/^Removes? all debuffs$/i, '清除全部弱体'],
  [/^(DMG |Debuff |Buff )?Skill cooldowns are reduced by (\d+) turns?$/i, '技能间隔 -{2} 回合'],
  [/^Elemental DMG (?:from foes turns into|taken is converted to) (\w+) DMG$/i, '敌人的属性伤害变成{1}属性'],
  [/^(fire|water|earth|wind|light|dark) DMG (?:taken )?is (?:lowered|reduced)$/i, '受到的{1}属性伤害减少'],
  [/^Cap (fire|water|earth|wind|light|dark) DMG taken at (\d+) per hit$/i, '{1}属性伤害每下最多 {2}'],
  [/^Cut to overdrive gauge is boosted$/i, '更容易打空 OD 槽'],
  [/^Instant death for the victim$/i, '倒下时直接消失'],
  [/^DMG skills activate twice$/i, '伤害技能连放两次'],
  [/^Next ([A-Z][\w' ]*?) activates twice$/i, '下一次「{1}」连放两次'],
  [/^Both linked skills activate upon using one of them$/i, '共用间隔的两个技能一起发动'],
  [/^(?:Stats|ATK, DEF, multiattack rate, and other stats) are (?:sharply )?(boosted|lowered)$/i, ([, change]) => `各项数值${change === 'boosted' ? '提升' : '下降'}`],
  [/^Reflects DMG$|^DMG is partially reflected$/i, '反射受到的伤害'],
  [/^Reflects (\d+)% of DMG taken$/i, '反射受到伤害的 {1}%'],
  [/^Nullify foe normal attacks$/i, '敌人的普攻无效'],
  [/^Can't use (.+) while in effect$|^(.+) can't be used while in effect$/i, '期间不能用「{1}{2}」'],
  [/^Consumes? (?:this )?effect$/i, '用掉这个状态'],

  /* 另外做的事，时机写在后面 */
  [
    /^(?:Deals? )?(?:(\d+)-hit )?(?:(\d+)% )?(?:bonus |additional )?(plain )?(?:(fire|water|earth|wind|light|dark) |elemental |superior elemental )?DMG to (a foe|the foe|this foe|foe|all foes|random foes|a random target)( .+)?$/i,
    ([, hits, percent, plain, element, target, moment]) =>
      timed(moment, `对${FOES[target.toLowerCase()] ?? '敌人'}造成${percent ? ` ${percent}%` : ''}${hits ? ` ${hits} 段` : ''}${element ? `${ELEMENT_ZH[element.toLowerCase()]}属性` : ''}${plain ? '无视防御的' : ''}伤害`),
  ],
  [/^[Aa]ctivates? ([A-Z].+?)( (?:at|upon|after|when|every) .+)?$/, ([, name, moment]) => timed(moment, `发动「${name}」`)],
  [/^([A-Z].+?)(?<! no longer) activates(?: ((?:at|upon|after|when|every) .+))$/, ([, name, moment]) => timed(moment, `发动「${name}」`)],
  [/^Removes? (\d+) (de)?buffs?(?: from (?:a |the |this )?foe)?( .+)?$/i, ([, count, bad, moment]) => timed(moment, `消除 ${count} 个${bad ? '弱体' : '强化'}`)],
  [/^(\d+) (de)?buff is removed (at end of turn|on every turn)$/i, ([, count, bad]) => `每回合消除 ${count} 个${bad ? '弱体' : '强化'}`],
  [/^(\d+)-turn (?:cut to|reduction to|cut) (skill cooldowns|debuff durations)( .+)?$/i, ([, turns, what, moment]) => timed(moment, `${what === 'debuff durations' ? '弱体' : '技能间隔'}缩短 ${turns} 回合`)],
  [/^(Fully )?restores? (caster's |all allies' )?HP( .+)?$/i, ([, full, whose = '', moment]) => timed(moment, `${/all/i.test(whose) ? '全队' : ''}HP ${full ? '全满' : '回复'}`)],
  [/^HP is restored$/i, 'HP 回复'],
  [/^Ends? cooldowns? for all skills( .+)?$/i, ([, moment]) => timed(moment, '全部技能立刻可用')],
  [/^Ends? cooldowns? for (?:the )?((?:DMG|debuff|buff|healing) skills|[A-Z].+?)( (?:at|upon) .+)?$/i, ([, name, moment]) => timed(moment, `「${name}」立刻可用`)],
  [/^(?:Gains?|Restores?) (\d+) ([A-Z][\w' ]+?)( (?:at|upon|when|every) .+)?$/, ([, count, name, moment]) => timed(moment, `「${name}」+${count}`)],
  [/^Instant CA standby( .+)$/i, ([, moment]) => timed(moment, '奥义槽没满也能放奥义')],
  [/^Lvl rises(?: by 1)?( .+)?$/i, ([, moment]) => timed(moment, '等级 +1')],
  [/^(\d+)% boost to (?:caster's )?charge bars?( .+)?$/i, ([, amount, moment]) => timed(moment, `奥义槽 +${amount}%`)],
];

/** 写在冒号前面的前提，中文怎么说。都没有模拟，只是显示。 @type {[RegExp, string][]} */
export const OCCASIONS = [
  [/^at (?:the )?end of (?:the |each )?turn$/i, '回合结束时'],
  [/^(?:gains? effects in (?:the following )?order )?based on (?:\w+ )?lvl$|^gains? (?:the following )?effects in (?:the following )?order based on lvl$/i, '按等级'],
  [/^when (?:a|any|the)? ?foe uses a special attack$/i, '敌人放特殊技时'],
  [/^(?:upon|on) (?:using )?(?:CA|charge attacks)$/i, '放奥义时'],
  [/^(?:upon|after|on) (?:each )?(?:normal )?attack(?:s|ing)?$/i, '攻击后'],
  [/^upon (?:using )?(?:a )?skills?$/i, '用技能时'],
  [/^(?:on )?(?:each|every) turn$/i, '每回合'],
  [/^every (\d+) turns$/i, '每 {1} 回合'],
  [/^upon dodging$/i, '回避时'],
  [/^(?:when attacked by a foe|(?:when|upon being) targeted(?: by a foe)?|upon taking DMG)$/i, '被攻击时'],
  [/^upon countering$/i, '反击时'],
  [/^upon chain burst(?: activation)?$/i, '奥义连锁时'],
  [/^upon activating a Fated Chain$/i, '放 FC 时'],
  [/^on next turn$/i, '下回合'],
  [/^(?:upon ending|when effect ends)$/i, '效果结束时'],
  [/^(?:at end of (?:a )?turn (?:in which|when) )?(?:[\w& ]+ is |an ally is |if )?almost knocked out(?: at end of turn)?$|^when an ally is almost knocked out at end of turn$/i, '快倒下的那回合结束时'],
  [/^at end of turn in which HP hits (\d+)% or below$/i, 'HP 降到 {1}% 以下的回合结束时'],
  [/^(?:when )?(?:at )?(?:used at )?(?:lvl|level) (\d+)$/i, '到 {1} 级时'],
  [/^when revived$/i, '复活时'],
  [/^when knocked out$/i, '倒下时'],
  [/^(?:from|after) (\d+)(?:st|nd|rd|th) cast(?: onwards?)?$/i, '第 {1} 次使用之后'],
  [/^based on (?:the )?(?:number of )?(\w[\w' ]*?)(?: lvl)?$/i, '按「{1}」的多少'],
  [/^while in break$/i, '敌人 BREAK 时'],
  [/^if HP can't be recovered$/i, '不能回复 HP 时'],
];
