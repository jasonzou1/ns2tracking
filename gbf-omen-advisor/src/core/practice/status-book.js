/**
 * 状态表：每种强化和弱体叫什么、有什么作用。
 *
 * 攻略和技能说明大多只写「攻击下降」，不写降多少、持续多久。没写的时候按这里的数值算，
 * 都是常见的幅度，不是实测。资料里写了就以资料为准。
 */

/** 会改变数值的项目。除了这些，还可以用 bonuses.js 里的各项加成。 */
export const EXTRA_MODS = {
  attack: '攻击',
  defense: '防御',
  taken: '受到的伤害',
  cut: '减伤',
  elementTaken: '受到的属性伤害',
  hp: '最大 HP',
  healing: '回复量',
  chargeGain: '奥义槽上升量',
  resist: '弱体耐性',
  success: '弱体成功率',
  hostility: '敌对心',
  miss: '打空的机会',
  attackCut: '普攻减伤',
  skillCut: '技能减伤',
  caCut: '奥义减伤',
};

/** 特殊的作用，引擎在对应的时刻检查。 */
export const FLAGS = {
  stunned: '不能行动',
  noAttack: '不能攻击',
  noSkill: '不能用技能',
  noCa: '不能放奥义',
  noSummon: '不能召唤',
  noGuard: '不能防御',
  noHeal: '不能回复 HP',
  noCharge: '奥义槽不再上升',
  undead: '回复变成伤害',
  hesitates: '有几率不行动',
  asleep: '受到伤害就醒',
  doomed: '回合用完就倒下',
  sureDa: '必定二连击',
  sureTa: '必定三连击',
  caReady: '奥义槽没满也能放奥义',
  again: '攻击两轮',
  nullify: '伤害无效',
  dodge: '回避全部攻击',
  mirror: '回避单体攻击',
  shield: '护盾，挡掉一定的伤害',
  endure: '受到致命伤害时剩 1 HP',
  revive: '倒下后自动复活',
  cover: '替队友挡单体攻击',
  coverAll: '替全队挡全体攻击',
  immune: '挡掉弱体',
  buffBlock: '挡掉强化',
  dispelGuard: '挡掉驱散',
  noCt: 'CT 不再上升',
  haste: 'CT 每回合多涨 1 格',
  longCt: '最大 CT 增加',
  slows: '附加时 CT -1，不会一直留着',
  reflect: '每次被打中都反射伤害',
  takenCap: '单次受到的伤害有上限',
  takenFixed: '受到的伤害是固定值',
  maxHpFixed: '最大 HP 是固定值',
  overdrive: '处于 OD',
  sureHit: '攻击不能回避',
  piercing: '无视全属性减伤',
  exploits: '总是打弱点属性',
  converts: '受到的伤害变成指定的属性',
  strips: '普攻会消除强化',
};

/**
 * @typedef {object} StatusKind
 * @property {string} label
 * @property {'good'|'bad'} side
 * @property {Record<string, number>} [mods] 影响哪些数值，实际变化 = 这里的系数 × 状态的数值
 * @property {string[]} [flags]              见 FLAGS
 * @property {'damage'|'loss'|'heal'|'charge'} [perTurn] 每回合结束时：
 *   按最大 HP 的百分比掉血、掉固定的 HP、回复固定的 HP、增减奥义槽
 * @property {number} [value]  没写数值时用这个
 * @property {number|null} [turns] 没写回合数时用这个，null 是一直持续
 * @property {number} [uses]   触发这么多次就消失
 * @property {string} [unit]   显示数值时的单位，省略表示数值不用显示
 */

const good = (label, rest) => ({ label, side: 'good', turns: 3, ...rest });
const bad = (label, rest) => ({ label, side: 'bad', turns: 3, ...rest });
const percent = (value, mods) => ({ value, mods, unit: '%' });

/** 弱体的编号和 statuses.js 一致，预兆要求「附加灼热」时才对得上。 @type {Record<string, StatusKind>} */
export const STATUS_BOOK = {
  /* ---------- 攻击 ---------- */
  atkUp: good('攻击 UP', percent(20, { attack: 1 })),
  othersUp: good('攻击 UP（独立乘区）', percent(20, { others: 1 })),
  elementAtkUp: good('属性攻击 UP', percent(20, { element: 1 })),
  daUp: good('二连率 UP', percent(30, { da: 1 })),
  taUp: good('三连率 UP', percent(20, { ta: 1 })),
  multiUp: good('连击率 UP', percent(30, { da: 1, ta: 0.5 })),
  critUp: good('暴击率 UP', percent(30, { crit: 1 })),
  echo: good('追击', percent(30, { echo: 1 })),
  capUp: good('伤害上限 UP', percent(10, { cap: 1 })),
  attackCapUp: good('普攻上限 UP', percent(10, { attackCap: 1 })),
  amplify: good('与伤提升', percent(10, { amplify: 1 })),
  supplement: good('与伤加算', { value: 30_000, mods: { supplement: 1 }, unit: '' }),
  caDamageUp: good('奥义伤害 UP', percent(50, { caDamage: 1 })),
  caCapUp: good('奥义上限 UP', percent(15, { caCap: 1 })),
  chainDamageUp: good('连锁伤害 UP', percent(50, { chainDamage: 1 })),
  skillDamageUp: good('技能伤害 UP', percent(50, { skillDamage: 1 })),
  skillCapUp: good('技能上限 UP', percent(30, { skillCap: 1 })),
  successUp: good('弱体成功率 UP', percent(20, { success: 1 })),
  sureDa: good('必定二连击', { flags: ['sureDa'], turns: 1 }),
  sureTa: good('必定三连击', { flags: ['sureTa'], turns: 1 }),
  again: good('再行动', { flags: ['again'], turns: 1 }),
  caReady: good('立即奥义', { flags: ['caReady'], turns: 1, uses: 1 }),
  chargeGainUp: good('奥义槽上升量 UP', percent(20, { chargeGain: 1 })),
  chargeRegen: good('每回合奥义槽上升', { value: 10, perTurn: 'charge', unit: '%' }),

  /* ---------- 防守 ---------- */
  defUp: good('防御 UP', percent(30, { defense: 1 })),
  cut: good('全属性减伤', { ...percent(50, { cut: 1 }), turns: 1 }),
  elementCut: good('属性减伤', { ...percent(50, { cut: 1 }), turns: 1 }),
  resistUp: good('弱体耐性 UP', percent(50, { resist: 1 })),
  hpUp: good('最大 HP UP', percent(20, { hp: 1 })),
  healingUp: good('回复量 UP', percent(20, { healing: 1 })),
  hostilityUp: good('敌对心 UP', percent(100, { hostility: 1 })),
  hostilityDown: good('敌对心 DOWN', percent(100, { hostility: -1 })),
  regen: good('再生', { value: 1000, perTurn: 'heal', unit: '' }),
  nullify: good('伤害无效', { flags: ['nullify'], uses: 1 }),
  dodge: good('完全回避', { flags: ['dodge'], turns: 1 }),
  mirror: good('幻影', { flags: ['mirror'], uses: 1, turns: null }),
  shield: good('护盾', { value: 5000, flags: ['shield'], turns: null, unit: '' }),
  endure: good('免死', { flags: ['endure'], uses: 1 }),
  revive: good('自动复活', { value: 50, flags: ['revive'], uses: 1, turns: null, unit: '%' }),
  cover: good('援护', { flags: ['cover'], turns: 1 }),
  coverAll: good('全体援护', { flags: ['cover', 'coverAll'], turns: 1 }),
  immune: good('弱体无效', { flags: ['immune'], uses: 1, turns: null }),
  dispelGuard: good('驱散无效', { flags: ['dispelGuard'], uses: 1, turns: null }),

  /* ---------- 削弱 ---------- */
  atkDown: bad('攻击下降', percent(25, { attack: -1 })),
  defDown: bad('防御下降', percent(25, { defense: -1 })),
  elementAtkDown: bad('属性攻击下降', percent(20, { element: -1 })),
  elementDefDown: bad('属性防御下降', percent(20, { elementTaken: 1 })),
  multiDown: bad('连击率下降', percent(50, { da: -1, ta: -0.5 })),
  resistDown: bad('弱体耐性下降', percent(20, { resist: -1 })),
  healingDown: bad('回复量下降', percent(50, { healing: -1 })),
  chargeGainDown: bad('奥义槽上升量下降', percent(50, { chargeGain: -1 })),
  takenUp: bad('受到的伤害增加', percent(20, { taken: 1 })),
  fatal: bad('FC：受到的伤害增加', { ...percent(20, { taken: 1 }), turns: 1 }),
  hpDown: bad('最大 HP 下降', percent(30, { hp: -1 })),
  maxHpFixed: bad('最大 HP 固定', { value: 20_000, flags: ['maxHpFixed'], turns: null, unit: '' }),

  /* ---------- 每回合掉血 ---------- */
  burn: bad('灼热', { value: 5, perTurn: 'damage', unit: '%' }),
  drain: bad('每回合掉 HP', { value: 2000, perTurn: 'loss', unit: '' }),
  poison: bad('毒', { value: 5, perTurn: 'damage', unit: '%' }),
  venom: bad('猛毒', { value: 30, perTurn: 'damage', unit: '%' }),
  decay: bad('腐败', { value: 5, perTurn: 'damage', unit: '%' }),
  laceration: bad('裂伤', { value: 10, perTurn: 'damage', unit: '%' }),
  suffocation: bad('窒息', { value: 10, perTurn: 'damage', unit: '%' }),
  waterPrison: bad('水牢', { value: 10, perTurn: 'damage', flags: ['noHeal'], mods: {}, unit: '%' }),
  doom: bad('绝命', { flags: ['doomed'], turns: 2 }),

  /* ---------- 限制行动 ---------- */
  blind: bad('暗闇', percent(30, { miss: 1 })),
  charm: bad('魅了', { value: 30, flags: ['hesitates'], unit: '%' }),
  confusion: bad('错乱', { value: 30, flags: ['hesitates'], unit: '%' }),
  sleep: bad('睡眠', { value: 25, mods: { taken: 1 }, flags: ['stunned', 'asleep'] }),
  paralyze: bad('麻痹', { flags: ['stunned'], turns: 2 }),
  petrify: bad('石化', { flags: ['stunned'], turns: 2 }),
  icePrison: bad('冰牢', { flags: ['stunned'], turns: 2 }),
  stun: bad('气绝', { flags: ['stunned'], turns: 1 }),
  weaken: bad('衰弱', { flags: ['stunned'], turns: 2 }),
  shadow: bad('影缚', { flags: ['noAttack'], turns: 2 }),
  terror: bad('恐惧', { flags: ['noCharge'], turns: 2 }),
  freeze: bad('冰结', percent(20, { da: -1, ta: -1 })),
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
  fear: bad('恐惧', { flags: ['noCt'] }),
  slow: bad('减速', { value: 1, flags: ['slows'], turns: 1, unit: ' 格 CT' }),
  gravity: bad('最大 CT 增加', { value: 1, flags: ['longCt'], unit: '' }),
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
  exploits: good('弱点攻击', { flags: ['exploits'], turns: null }),
  strips: good('普攻附带驱散', { flags: ['strips'], turns: null }),
};

/** 「随机弱体」从这些里面挑。 */
export const RANDOM_BAD = ['burn', 'poison', 'blind', 'atkDown', 'defDown', 'multiDown', 'noSkill', 'noCa', 'healingDown'];
/** 「随机强化」从这些里面挑。 */
export const RANDOM_GOOD = ['atkUp', 'defUp', 'multiUp', 'regen', 'echo'];
