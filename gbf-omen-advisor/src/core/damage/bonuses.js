/**
 * 伤害计算里的各项加成：叫什么、怎么归类、武器技能最多叠到多少。
 * 「现在的合计是多少」由编队页读到的数值和玩家填的数值决定，这里只管定义和合并。
 */

export const GROUPS = {
  power: '攻击力',
  hp: '浑身与背水',
  multi: '连击与暴击',
  cap: '上限与与伤',
  charge: '奥义',
  skill: '技能',
};

/**
 * @typedef {object} Bonus
 * @property {keyof GROUPS} group
 * @property {string} label
 * @property {string} original 游戏里的叫法，方便玩家对照
 * @property {number} [limit]  武器技能叠加的上限；战斗里的增益不受它限制
 * @property {boolean} [isFlat] 是固定的伤害数值，不是百分比
 * @property {string} [hint]
 */

/** @type {Record<string, Bonus>} */
export const BONUSES = {
  normal: { group: 'power', label: '通常攻刃', original: '攻刃', hint: '战斗里普通的「攻击 UP」也加在这一项' },
  magna: { group: 'power', label: '方阵攻刃', original: '方陣攻刃' },
  odious: { group: 'power', label: '禁祸攻刃', original: '禁禍武器の攻刃', hint: '禁祸武器（Taboo）的攻刃，当作单独的乘区' },
  ex: { group: 'power', label: 'EX 攻刃', original: 'EX攻刃' },
  element: { group: 'power', label: '属性攻击', original: '属性攻撃力', hint: '召唤石的属性攻击加护、进境、属性攻击 UP' },
  others: { group: 'power', label: '其他独立乘区', original: '別枠', hint: '写明「别枠乘算」的攻击加成' },
  ignoreDefense: { group: 'power', label: '无视防御', original: '防御無視', limit: 30, hint: '和敌人身上的防御 DOWN 分开算，不占 50% 的上限' },

  normalStamina: { group: 'hp', label: '通常浑身', original: '渾身' },
  normalEnmity: { group: 'hp', label: '通常背水', original: '背水', limit: 800 },
  magnaStamina: { group: 'hp', label: '方阵浑身', original: '方陣渾身' },
  magnaEnmity: { group: 'hp', label: '方阵背水', original: '方陣背水', limit: 800 },
  odiousStamina: { group: 'hp', label: '禁祸浑身', original: '禁禍武器の渾身' },
  odiousEnmity: { group: 'hp', label: '禁祸背水', original: '禁禍武器の背水', limit: 800 },
  exStamina: { group: 'hp', label: 'EX 浑身', original: 'EX渾身' },
  exEnmity: { group: 'hp', label: 'EX 背水', original: 'EX背水' },

  da: { group: 'multi', label: '二连率', original: 'DA率', limit: 75 },
  ta: { group: 'multi', label: '三连率', original: 'TA率', limit: 75 },
  crit: { group: 'multi', label: '暴击率', original: 'クリティカル率', limit: 100, hint: '每次多打 50%，只对有利属性或无属性的敌人生效' },
  echo: { group: 'multi', label: '追击', original: '追撃', limit: 50, hint: '每个来源的追击各打一下，每一下都另外加上「与伤加算」' },

  cap: { group: 'cap', label: '伤害上限', original: 'ダメージ上限', limit: 20 },
  specialCap: { group: 'cap', label: '特殊伤害上限', original: '特殊ダメージ上限', limit: 20, hint: '和上面的伤害上限分开叠' },
  attackCap: { group: 'cap', label: '普攻上限', original: '通常攻撃ダメージ上限', limit: 20 },
  amplify: { group: 'cap', label: '与伤提升', original: '与ダメージUP', hint: '在上限之后再乘，例如天司武器' },
  attackAmplify: { group: 'cap', label: '普攻与伤提升', original: '通常攻撃与ダメージ上昇', limit: 30 },
  supplement: { group: 'cap', label: '与伤加算', original: '与ダメージ上昇', limit: 100_000, isFlat: true, hint: '每打一下固定增加的伤害' },
  attackSupplement: { group: 'cap', label: '普攻与伤加算', original: '通常攻撃の与ダメージ上昇', isFlat: true },

  caDamage: { group: 'charge', label: '奥义伤害', original: '奥義ダメージ', limit: 120 },
  caCap: { group: 'charge', label: '奥义上限', original: '奥義ダメージ上限', limit: 100 },
  specialCaCap: { group: 'charge', label: '特殊奥义上限', original: '奥義特殊ダメージ上限', limit: 30, hint: '只把单次伤害封顶（660 万、1310 万）往上推，奥义没打到封顶就没有用' },
  caAmplify: { group: 'charge', label: '奥义与伤提升', original: '奥義与ダメージUP' },
  caSupplement: { group: 'charge', label: '奥义与伤加算', original: '奥義与ダメージ上昇', limit: 1_000_000, isFlat: true },
  chainAmplify: { group: 'charge', label: '奥义连锁的与伤', original: '奥義連鎖の与ダメージ' },
  chainDamage: { group: 'charge', label: '连锁伤害', original: 'チェインバーストダメージ', limit: 120 },
  chainCap: { group: 'charge', label: '连锁上限', original: 'チェインバーストダメージ上限', limit: 100 },

  skillDamage: { group: 'skill', label: '技能伤害', original: 'アビリティダメージ' },
  skillCap: { group: 'skill', label: '技能上限', original: 'アビリティダメージ上限', limit: 100 },
  skillAmplify: { group: 'skill', label: '技能与伤提升', original: 'アビリティ与ダメージUP' },
  skillSupplement: { group: 'skill', label: '技能与伤加算', original: 'アビリティ与ダメージ上昇', limit: 200_000, isFlat: true },
};

/** 战斗里常见的增益，面板上单独列出来填。 */
export const BATTLE_BUFFS = ['normal', 'element', 'others', 'da', 'ta', 'crit', 'echo', 'cap', 'attackCap', 'amplify', 'supplement', 'caDamage', 'caCap', 'skillDamage', 'skillCap'];

/** @typedef {Partial<Record<keyof BONUSES, number>>} Totals 各项加成的合计，25 表示 25% */

/** 追击每一下各是百分之几。同一个来源的合成一下，所以武器盘和增益要分开问。 @param {Totals & {echoHits?: number}} totals echoHits 是分成几下 */
export function echoesOf({ echo = 0, echoHits = 1 }) {
  const count = Math.max(1, Math.round(echoHits));
  return echo > 0 ? Array.from({ length: count }, () => echo / count) : [];
}

/** 图标的意思是「和伤害无关」。 */
export const IRRELEVANT = 'none';

const compound = (a, b) => ((1 + a / 100) * (1 + b / 100) - 1) * 100;
/** 同一种来源的两份合成一份：相加，只有独立乘区之间是相乘的。 */
export const join = (key, a, b) => (key === 'others' ? compound(a, b) : a + b);

/** 武器技能的合计加上战斗里的增益。大多相加；奥义伤害是例外，武器盘的和增益的彼此相乘。 */
export function combine(/** @type {Totals} */ weapons, /** @type {Totals} */ buffs) {
  const total = { ...weapons };
  for (const [key, value] of Object.entries(buffs)) {
    const current = total[key] ?? 0;
    total[key] = key === 'caDamage' ? compound(current, value) : join(key, current, value);
  }
  return total;
}

/**
 * 武器盘增加（或减少，数值为负）一些技能之后的合计。
 * 叠到上限就不再增加；现在的数值已经超过上限时保持原样。
 */
export function adjust(/** @type {Totals} */ weapons, /** @type {Totals} */ amounts) {
  const next = { ...weapons };
  for (const [key, amount] of Object.entries(amounts)) {
    const current = weapons[key] ?? 0;
    const limit = BONUSES[key].limit ?? Infinity;
    const changed = amount < 0 ? Math.max(0, current + amount) : Math.max(current, Math.min(current + amount, limit));
    // 舍掉浮点误差，加上一个再去掉一个要正好回到原来的数。
    next[key] = Math.round(changed * 100) / 100;
  }
  return next;
}
