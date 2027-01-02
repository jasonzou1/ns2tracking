/**
 * 状态表：每种强化和弱体叫什么、有什么作用。
 *
 * 作用和叠加的规则照 gbf.wiki 的状态说明。攻略和技能说明大多只写「攻击下降」，不写降多少、持续多久；
 * 没写的时候按这里的数值算，是资料库里最常见的幅度（标着 known 的是定好的）。资料里写了就以资料为准。
 */

/** 特殊的作用，引擎在对应的时刻检查。 */
export const FLAGS = {
  stunned: '不能行动',
  noAttack: '不能攻击',
  noNormal: '不能普攻，奥义槽满了还能放奥义',
  noSkill: '不能用技能',
  recasts: '每个技能这回合能多用一次',
  noCa: '不能放奥义',
  noSummon: '不能召唤',
  noGuard: '不能防御',
  noHeal: '不能回复 HP',
  noCharge: '奥义槽不再上升',
  undead: '回复变成伤害',
  hesitates: '有几率不行动',
  asleep: '受到伤害就醒',
  drowsy: '受到伤害时有几率醒',
  doomed: '回合用完就倒下',
  sureDa: '必定二连击',
  sureTa: '必定三连击',
  caReady: '奥义槽没满也能放奥义',
  again: '攻击两轮',
  thrice: '攻击三轮',
  fourfold: '攻击四轮',
  moreRounds: '每回合多攻击一轮',
  flurry: '普攻每一下拆成几段',
  attackAll: '普攻打全体',
  caAgain: '奥义连放两次',
  noAttackCharge: '普攻不涨奥义槽',
  drains: '攻击时吸收 HP',
  assassin: '普攻的上限大幅提高',
  harmless: '打出的属性伤害变成 0',
  nullify: '伤害无效',
  dodge: '回避全部攻击',
  mirror: '回避单体攻击',
  shield: '护盾，挡掉一定的伤害',
  withShield: '护盾破了就结束',
  endure: '受到致命伤害时剩 1 HP',
  lingers: '触发之后持续到回合结束',
  paysLevel: '每触发一次少一级',
  revive: '倒下后自动复活',
  armored: '有几率少受伤害',
  mitigates: '每下伤害固定减少',
  absorbs: '受到的伤害回复一部分',
  repels: '减轻伤害并反射，挨打时用掉',
  counters: '挨打或回避时反击',
  taunts: '单体攻击一定打自己',
  cover: '替队友挡单体攻击',
  coverAll: '替全队挡全体攻击',
  immune: '挡掉弱体',
  purges: '回合结束时清除全部弱体',
  graced: '每回合掉的血变成回复',
  buffBlock: '挡掉强化',
  dispelGuard: '挡掉驱散',
  noCt: 'CT 不再上升',
  noOmen: '不会出现新的预兆',
  haste: 'CT 每回合多涨 1 格',
  longCt: '最大 CT 增加',
  slows: '附加时 CT -1，不会一直留着',
  reflect: '每次被打中都反射伤害',
  takenCap: '单次受到的伤害有上限',
  takenFixed: '受到的伤害是固定值',
  maxHpFixed: '最大 HP 是固定值',
  overdrive: '处于 OD',
  broken: '视为 BREAK',
  sureHit: '攻击不能回避',
  piercing: '无视全属性减伤',
  exploits: '总是打有利属性',
  converts: '受到的伤害变成指定的属性',
  strips: '普攻会消除强化',
  noSpecial: '不能放特殊技',
  fatalEndless: 'FC 让敌人多受伤害，不限次数',
};

/**
 * @typedef {object} StatusKind
 * @property {string} label
 * @property {'good'|'bad'} side
 * @property {Record<string, number>} [mods] 影响哪些数值，实际变化 = 这里的系数 × 状态的数值
 * @property {Record<string, number>} [flat] 每一级固定的变化，和状态的数值无关，例如狐火有 30% 的机会打空
 * @property {string[]} [flags]              见 FLAGS
 * @property {string[]} [foeFlags]           附加在敌人身上时，作用换成这些
 * @property {'kind'|'self'|'side'|'reach'|'source'|'single'} [lanes] 同名的分成哪几边，不同边的加在一起，见 battle/statuses.js 的 LANES
 * @property {'damage'|'loss'|'heal'|'charge'|'fill'|'vigor'} [perTurn] 每回合结束时：
 *   按最大 HP 的百分比掉血、掉固定的 HP、回复固定的 HP、增减奥义槽、奥义槽直接涨到这么多、回复 HP（已经满了就涨奥义槽）
 * @property {number} [max]    会累加的计数：每次附加都加级，最多这么多级
 * @property {number[]} [steps] 每一级的数值不成比例时，依次写出来
 * @property {number[]} [odds]  没写加几级时，各级的机会（%）
 * @property {number} [value]  没写数值时用这个
 * @property {boolean} [known] 没写数值时用的数是定好的，不是猜的
 * @property {number} [foeValue] 每回合掉血的，没写数值时敌人掉这么多
 * @property {number} [amount] 第二个数值：value 是几率时，这里是幅度
 * @property {'high'|'low'} [byHp] 数值随 HP 变化：HP 越高（低）越接近 value，另一头是 least
 * @property {number} [least]
 * @property {number} [byDebuffs] 数值是每个弱体多少，按身上弱体的个数算，最多到这么多
 * @property {string} [text]  补充说明
 * @property {string} [unknown] 说明里有、但没有模拟的作用
 * @property {number|null} [turns] 没写回合数时用这个，null 是一直持续
 * @property {number} [uses]   触发这么多次就消失
 * @property {string} [unit]   显示数值时的单位，省略表示数值不用显示
 */

const good = (label, rest) => ({ label, side: 'good', turns: 3, ...rest });
const bad = (label, rest) => ({ label, side: 'bad', turns: 3, ...rest });
/** 只影响数值的状态。同名的分成哪几边，见 battle/statuses.js 的 LANES；null 是不分，只留强的。 */
const points = (value, mods, lanes = 'kind', unit = '') => ({ value, mods, unit, ...(lanes && { lanes }) });
const percent = (value, mods, lanes) => points(value, mods, lanes, '%');
/** 按最大 HP 的百分比掉血；敌人掉的是固定数值。 */
const draining = (value, foeValue) => ({ value, perTurn: 'damage', unit: '%', ...(foeValue && { foeValue }) });
/** 有等级的掉血弱体，全服的人一起加级。 */
const leveled = { value: 10_000, perTurn: 'damage', unit: '', max: 10, text: '每回合掉 1 万 HP × 等级' };

/** 弱体的编号和 statuses.js 一致，预兆要求「附加灼热」时才对得上。 @type {Record<string, StatusKind>} */
export const STATUS_BOOK = {
  /* ---------- 攻击 ---------- */
  atkUp: good('攻击 UP', percent(20, { attack: 1 })),
  othersUp: good('攻击 UP（独立乘区）', percent(20, { others: 1 })),
  perpetuity: good('攻击 UP（Perpetuity 乘区）', percent(20, { others: 1 })),
  exAtkUp: good('攻击 UP（EX 乘区）', percent(10, { ex: 1 })),
  sharp: good('攻击大幅 UP', { ...percent(50, { others: 1 }, null), flags: ['assassin'], uses: 1 }),
  stamina: good('浑身', { ...percent(20, { others: 1 }, 'reach'), least: 10, byHp: 'high' }),
  enmity: good('背水', { ...percent(80, { others: 1 }, 'reach'), least: 27, byHp: 'low' }),
  hype: good('亢奋', { value: 10, mods: { others: 1 }, unit: '%', max: 4, steps: [10, 30, 60, 100], odds: [50, 30, 15, 5], text: '1～4 级分别是攻击 +10%、30%、60%、100%' }),
  elementAtkUp: good('属性攻击 UP', percent(30, { element: 1 })),
  daUp: good('二连率 UP', percent(30, { da: 1 }, 'self')),
  taUp: good('三连率 UP', percent(30, { ta: 1 }, 'self')),
  multiUp: good('连击率 UP', percent(30, { da: 1, ta: 0.5 }, 'self')),
  critUp: good('暴击率 UP', { ...percent(70, { crit: 1 }), amount: 30 }),
  echo: good('追击', percent(30, { echo: 1 })),
  caEcho: good('奥义追击', percent(20, { caEcho: 1 })),
  capUp: good('伤害上限 UP', percent(15, { cap: 1 })),
  attackCapUp: good('普攻上限 UP', percent(10, { attackCap: 1 })),
  amplify: good('与伤提升', percent(10, { amplify: 1 })),
  attackAmplify: good('普攻与伤提升', percent(10, { attackAmplify: 1 })),
  skillAmplify: good('技能与伤提升', percent(10, { skillAmplify: 1 })),
  caAmplify: good('奥义与伤提升', percent(10, { caAmplify: 1 })),
  supplement: good('与伤加算', points(30_000, { supplement: 1 }, 'single')),
  attackSupplement: good('普攻与伤加算', points(50_000, { attackSupplement: 1 }, 'single')),
  skillSupplement: good('技能与伤加算', points(10_000, { skillSupplement: 1 }, 'single')),
  caSupplement: good('奥义与伤加算', points(60_000, { caSupplement: 1 }, 'single')),
  keen: good('暴击附带与伤加算', { ...points(50_000, { critSupplement: 1 }, null), known: true }),
  caDamageUp: good('奥义伤害 UP', percent(50, { caDamage: 1 })),
  caCapUp: good('奥义上限 UP', percent(20, { caCap: 1 })),
  specialCaCapUp: good('奥义特殊上限 UP', { ...percent(30, { specialCaCap: 1 }), text: '只提高一次奥义最多打多少' }),
  chainDamageUp: good('连锁伤害 UP', percent(30, { chainDamage: 1 })),
  chainCapUp: good('连锁上限 UP', percent(20, { chainCap: 1 })),
  skillDamageUp: good('技能伤害 UP', percent(30, { skillDamage: 1 })),
  skillCapUp: good('技能上限 UP', percent(10, { skillCap: 1 })),
  successUp: good('弱体成功率 UP', percent(20, { success: 1 })),
  sureDa: good('必定二连击', { flags: ['sureDa'], turns: 1 }),
  sureTa: good('必定三连击', { flags: ['sureTa'], turns: 1 }),
  again: good('再行动', { flags: ['again'], turns: 1 }),
  thrice: good('攻击三轮', { flags: ['thrice'], turns: 1 }),
  fourfold: good('攻击四轮', { flags: ['fourfold'], turns: 1 }),
  moreRounds: good('多攻击一轮', { flags: ['moreRounds'], turns: 1 }),
  flurry: good('乱击', { value: 3, flags: ['flurry'], turns: 1, unit: ' 段' }),
  attackAll: good('普攻打全体', { flags: ['attackAll'] }),
  caAgain: good('奥义再发动', { flags: ['caAgain'], uses: 1, turns: null }),
  drainUp: good('攻击吸收 HP', { value: 1000, flags: ['drains'], unit: '' }),
  caReady: good('立即奥义', { flags: ['caReady'], turns: 1, uses: 1, text: '不消耗奥义槽' }),
  chargeGainUp: good('奥义槽上升量 UP', percent(20, { chargeGain: 1 }, 'source')),
  chargeRegen: good('每回合奥义槽上升', { value: 10, perTurn: 'charge', unit: '%' }),
  recasts: good('技能再使用', { flags: ['recasts'], turns: 1, text: '每个技能这回合能多用一次' }),
  crest: good('属性刻印', { turns: null }),

  /* ---------- 防守 ---------- */
  defUp: good('防御 UP', percent(50, { defense: 1 })),
  cut: good('全属性减伤', { ...percent(50, { cut: 1 }, 'source'), turns: 1 }),
  elementCut: good('属性减伤', { ...percent(50, { cut: 1 }, 'source'), turns: 1 }),
  elementResist: good('属性伤害减轻', percent(30, { elementTaken: -1 })),
  armored: good('有几率减伤', { value: 100, amount: 30, flags: ['armored'], unit: '%' }),
  mitigation: good('每下伤害减少', { value: 3000, flags: ['mitigates'], unit: '' }),
  absorb: good('吸收伤害', { value: 30, flags: ['absorbs'], turns: 1, unit: '%' }),
  repel: good('减伤并反射', { value: 30, flags: ['repels'], uses: 3, unit: '%' }),
  dodgeUp: good('回避率 UP', percent(30, { evade: 1 })),
  counter: good('反击', { value: 200, flags: ['counters'], uses: 3, unit: '%' }),
  resistUp: good('弱体耐性 UP', percent(50, { resist: 1 })),
  hpUp: good('最大 HP UP', percent(20, { hp: 1 })),
  healingUp: good('回复量 UP', percent(20, { healing: 1 })),
  healingCapUp: good('回复上限 UP', percent(20, { healingCap: 1 })),
  hostilityUp: good('敌对心 UP', { ...points(50, { hostility: 1 }), text: '平常是 10，越高越容易被打' }),
  hostilityDown: good('敌对心 DOWN', { ...points(5, { hostility: -1 }), text: '平常是 10，越高越容易被打' }),
  fullHostility: good('单体攻击集中', { flags: ['taunts'], turns: 1 }),
  regen: good('再生', { value: 800, perTurn: 'heal', unit: '', lanes: 'side' }),
  revitalize: good('活性', { value: 500, perTurn: 'vigor', unit: '', lanes: 'side', text: 'HP 已满或不能回复时，改成奥义槽 +10%' }),
  nullify: good('伤害无效', { flags: ['nullify'], turns: 1 }),
  dodge: good('完全回避', { flags: ['dodge'], turns: 1 }),
  mirror: good('幻影', { flags: ['mirror'], uses: 1, turns: null }),
  shield: good('护盾', { value: 3000, flags: ['shield'], turns: null, unit: '' }),
  endure: good('免死', { flags: ['endure'], uses: 1 }),
  undying: good('不死', { flags: ['endure', 'lingers'], uses: 1, turns: null, text: '触发之后到回合结束都不会倒下' }),
  revive: good('自动复活', { value: 50, flags: ['revive'], uses: 1, turns: null, unit: '%' }),
  cover: good('援护', { flags: ['cover'], turns: 1 }),
  coverAll: good('全体援护', { flags: ['cover', 'coverAll'], turns: 1 }),
  immune: good('弱体无效', { flags: ['immune'], uses: 1, turns: null }),
  immuneAll: good('弱体完全无效', { flags: ['immune'], turns: 1 }),
  vaccine: good('弱体净化', { flags: ['purges'], turns: 1, text: '回合结束时清除全部弱体' }),
  deathGrace: good('死之恩惠', { flags: ['graced'], text: '每回合掉的血变成回复' }),
  dispelGuard: good('驱散无效', { flags: ['dispelGuard'], uses: 1, turns: null }),

  /* ---------- 削弱 ---------- */
  atkDown: bad('攻击下降', percent(25, { attack: -1 })),
  defDown: bad('防御下降', percent(25, { defense: -1 })),
  elementAtkDown: bad('属性攻击下降', percent(15, { element: -1 }, 'single')),
  elementDefDown: bad('属性防御下降', percent(20, { elementTaken: 1 }, 'single')),
  /** 攻击、防御下降最多 50%，这一种不受限制。 */
  forfeit: bad('与伤下降、被伤上升', percent(10, { amplify: -1, taken: 1 }, null)),
  multiDown: bad('连击率下降', percent(50, { da: -1, ta: -0.5 })),
  daDown: bad('二连率下降', percent(50, { da: -1 })),
  taDown: bad('三连率下降', percent(50, { ta: -1 })),
  specialDown: bad('特殊技伤害下降', percent(20, { special: -1 })),
  resistDown: bad('弱体耐性下降', percent(10, { resist: -1 })),
  healingDown: bad('回复量下降', percent(50, { healing: -1 })),
  chargeGainDown: bad('奥义槽上升量下降', percent(50, { chargeGain: -1 })),
  takenUp: bad('受到的伤害增加', percent(30, { taken: 1 })),
  takenSupplement: bad('受到的伤害附加固定值', points(30_000, { takenSupplement: 1 }, 'side')),
  skillTakenSupplement: bad('受到的技能伤害附加固定值', points(30_000, { skillTakenSupplement: 1 }, 'side')),
  fatal: bad('FC：受到的伤害增加', { ...percent(20, { taken: 1 }, null), turns: 1, known: true }),
  hpDown: bad('最大 HP 下降', percent(30, { hp: -1 })),
  maxHpFixed: bad('最大 HP 固定', { value: 20_000, flags: ['maxHpFixed'], turns: null, unit: '' }),

  /* ---------- 每回合掉血 ---------- */
  burn: bad('灼热', draining(5, 5_000)),
  drain: bad('每回合掉 HP', { value: 2000, perTurn: 'loss', unit: '' }),
  poison: bad('毒', draining(5, 20_000)),
  venom: bad('猛毒', draining(30)),
  decay: bad('腐败', draining(5)),
  laceration: bad('裂伤', draining(10)),
  suffocation: bad('窒息', draining(10)),
  waterPrison: bad('水牢', { ...draining(10), flags: ['noHeal'] }),
  doom: bad('绝命', { flags: ['doomed'], turns: 2 }),
  corrosion: bad('侵蚀', { ...draining(5, 20_000), flat: { resist: -10 }, known: true }),
  singed: bad('灼伤等级', leveled),
  toxicosis: bad('中毒等级', leveled),
  tune: bad('调律等级', leveled),
  glaciate: bad('冰冻等级', { value: 2, mods: { da: -1, ta: -1 }, unit: '%', max: 10, text: '每级二连率、三连率 -2%' }),
  thunderstruck: bad('感电等级', { value: 2, mods: { da: -1, ta: -1 }, unit: '%', max: 10, text: '每级二连率、三连率 -2%' }),
  foxflame: bad('狐火', { ...draining(1, 50_000), flat: { miss: 30 }, known: true }),

  /* ---------- 限制行动 ---------- */
  blind: bad('暗闇', { ...percent(50, { miss: 1 }, null), text: '普攻有几率打空' }),
  accuracyDown: bad('命中下降', { ...percent(50, { miss: 1, specialMiss: 1 }, null), text: '普攻、特殊技有几率打空' }),
  charm: bad('魅了', { value: 30, flags: ['hesitates'], unit: '%' }),
  confusion: bad('错乱', { value: 30, flags: ['hesitates'], unit: '%' }),
  sleep: bad('睡眠', { flat: { taken: 25 }, flags: ['stunned', 'asleep'] }),
  comatose: bad('昏睡', { flat: { taken: 50 }, flags: ['stunned', 'drowsy'] }),
  paralyze: bad('麻痹', { flags: ['stunned'], turns: 2 }),
  petrify: bad('石化', { flags: ['stunned'], foeFlags: ['noCt'], turns: 2 }),
  stone: bad('石像化', { flat: { taken: 120 }, flags: ['stunned'], turns: 2 }),
  icePrison: bad('冰牢', { flags: ['stunned'], turns: 2 }),
  stun: bad('气绝', { flags: ['stunned'], turns: 1 }),
  weaken: bad('衰弱', { flags: ['stunned'], turns: 2 }),
  shadow: bad('影缚', { flags: ['noAttack'], turns: 2 }),
  terror: bad('恐惧', { flags: ['noCharge'], turns: 2 }),
  freeze: bad('冰结', percent(20, { da: -1, ta: -1 }, null)),
  noSkill: bad('技能封印', { flags: ['noSkill'], turns: 2 }),
  noCa: bad('奥义封印', { flags: ['noCa'], turns: 2 }),
  noSummon: bad('不能召唤', { flags: ['noSummon'], turns: 2 }),
  noGuard: bad('不能防御', { flags: ['noGuard'], turns: 2 }),
  noCharge: bad('奥义槽不再上升', { flags: ['noCharge'], turns: 2 }),
  exhaustion: bad('虚脱', { value: -20, perTurn: 'charge', unit: '%' }),
  noHeal: bad('强压', { flags: ['noHeal'] }),
  curse: bad('诅咒', { flags: ['noHeal'] }),
  undead: bad('不死族', { flags: ['undead'] }),
  buffBlock: bad('强化无效', { flags: ['buffBlock'], uses: 5, turns: null }),

  /* ---------- 敌人专用 ---------- */
  fear: bad('恐惧', { flags: ['noCt', 'noOmen'], turns: 2 }),
  staredStiff: bad('蛇瞪', { value: 30, flat: { taken: 10 }, flags: ['noSpecial', 'hesitates'], turns: 2, text: '有几率不行动（没写多大，按 30% 算）' }),
  onslaught: bad('视为 BREAK', { flags: ['broken'], turns: 3 }),
  confrontation: bad('视为 OD', { flags: ['overdrive'], turns: 3 }),
  bounty: bad('掉落率 UP', { turns: null, max: 10, text: '和战斗无关' }),
  slow: bad('减速', { value: 1, flags: ['slows'], turns: 1, unit: ' 格 CT', known: true }),
  gravity: bad('最大 CT 增加', { value: 1, flags: ['longCt'], unit: '', known: true }),
  haste: good('高扬', { flags: ['haste'] }),
  reflect: good('反射伤害', { value: 1000, flags: ['reflect'], unit: '' }),
  takenCap: good('限制受到的伤害', { value: 100_000, flags: ['takenCap'], unit: '' }),
  takenFixed: good('受到的伤害固定', { value: 10_000, flags: ['takenFixed'], unit: '' }),
  overdrive: good('OD', { flags: ['overdrive'] }),
  attackCut: good('普攻减伤', percent(30, { attackCut: 1 })),
  skillCut: good('技能减伤', percent(30, { skillCut: 1 })),
  caCut: good('奥义减伤', percent(30, { caCut: 1 })),
  converts: good('属性变转', { flags: ['converts'] }),
  sureHit: good('必中', { flags: ['sureHit'], turns: null }),
  piercing: good('无视减伤', { flags: ['piercing'], turns: null }),
  exploits: good('弱点攻击', { flags: ['exploits'], turns: null, text: '总是打有利属性' }),
  strips: good('普攻附带驱散', { flags: ['strips'], turns: null }),

  /** 常驻被动的作用，不会真的附加在谁身上，见 battle/values.js。 */
  innate: good('被动', { turns: null }),
};

/** 「随机弱体」从这些里面挑。 */
export const RANDOM_BAD = ['burn', 'poison', 'blind', 'atkDown', 'defDown', 'multiDown', 'noSkill', 'noCa', 'healingDown'];
/** 「随机强化」从这些里面挑。 */
export const RANDOM_GOOD = ['atkUp', 'defUp', 'multiUp', 'regen', 'echo'];
