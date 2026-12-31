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
  ex: { group: 'power', label: 'EX 攻刃', original: 'EX攻刃' },
  element: { group: 'power', label: '属性攻击', original: '属性攻撃力', hint: '召唤石的属性攻击加护、进境、属性攻击 UP' },
  others: { group: 'power', label: '其他独立乘区', original: '別枠', hint: '写明「别枠乘算」的攻击加成' },

  normalStamina: { group: 'hp', label: '通常浑身', original: '渾身' },
  normalEnmity: { group: 'hp', label: '通常背水', original: '背水', limit: 800 },
  magnaStamina: { group: 'hp', label: '方阵浑身', original: '方陣渾身' },
  magnaEnmity: { group: 'hp', label: '方阵背水', original: '方陣背水', limit: 800 },
  exStamina: { group: 'hp', label: 'EX 浑身', original: 'EX渾身' },
  exEnmity: { group: 'hp', label: 'EX 背水', original: 'EX背水' },

  da: { group: 'multi', label: '二连率', original: 'DA率', limit: 75 },
  ta: { group: 'multi', label: '三连率', original: 'TA率', limit: 75 },
  crit: { group: 'multi', label: '暴击率', original: 'クリティカル率', limit: 100, hint: '每次多打 50%，只对有利属性或无属性的敌人生效' },
  echo: { group: 'multi', label: '追击', original: '追撃', limit: 50 },

  cap: { group: 'cap', label: '伤害上限', original: 'ダメージ上限', limit: 20 },
  attackCap: { group: 'cap', label: '普攻上限', original: '通常攻撃ダメージ上限', limit: 20 },
  amplify: { group: 'cap', label: '与伤提升', original: '与ダメージUP', hint: '在上限之后再乘，例如天司武器' },
  attackAmplify: { group: 'cap', label: '普攻与伤提升', original: '通常攻撃与ダメージ上昇', limit: 30 },
  supplement: { group: 'cap', label: '与伤加算', original: '与ダメージ上昇', limit: 100_000, isFlat: true, hint: '每打一下固定增加的伤害' },

  caDamage: { group: 'charge', label: '奥义伤害', original: '奥義ダメージ', limit: 120 },
  caCap: { group: 'charge', label: '奥义上限', original: '奥義ダメージ上限', limit: 100 },
  caSupplement: { group: 'charge', label: '奥义与伤加算', original: '奥義与ダメージ上昇', limit: 1_000_000, isFlat: true },
  chainDamage: { group: 'charge', label: '连锁伤害', original: 'チェインバーストダメージ', limit: 120 },
  chainCap: { group: 'charge', label: '连锁上限', original: 'チェインバーストダメージ上限', limit: 100 },

  skillDamage: { group: 'skill', label: '技能伤害', original: 'アビリティダメージ' },
  skillCap: { group: 'skill', label: '技能上限', original: 'アビリティダメージ上限', limit: 100 },
  skillSupplement: { group: 'skill', label: '技能与伤加算', original: 'アビリティ与ダメージ上昇', limit: 200_000, isFlat: true },
};

/** 战斗里常见的增益，面板上单独列出来填。 */
export const BATTLE_BUFFS = ['normal', 'element', 'others', 'da', 'ta', 'crit', 'echo', 'cap', 'attackCap', 'amplify', 'supplement', 'caDamage', 'caCap', 'skillDamage', 'skillCap'];

/** @typedef {Partial<Record<keyof BONUSES, number>>} Totals 各项加成的合计，25 表示 25% */

/** 图标被指定为「和伤害无关」。 */
export const IRRELEVANT = 'none';

/**
 * 游戏只给了图标和数值：认得的归到对应的加成，没指定过含义的列出来。
 * @param {{icon: string, value: number}[]} effects
 * @param {Record<string, string>} icons 图标 → 它是哪一项加成
 */
export function readEffects(effects, icons) {
  /** @type {Totals} */
  const weapons = {};
  const unknown = [];
  for (const { icon, value } of effects) {
    const key = icons[icon];
    if (!key) unknown.push({ icon, value });
    else if (key !== IRRELEVANT) weapons[key] = (weapons[key] ?? 0) + value;
  }
  return { weapons, unknown };
}

/** 武器技能的合计加上战斗里的增益。同一项相加，只有独立乘区之间是相乘的。 */
export function combine(/** @type {Totals} */ weapons, /** @type {Totals} */ buffs) {
  const total = { ...weapons };
  for (const [key, value] of Object.entries(buffs)) {
    const current = total[key] ?? 0;
    total[key] = key === 'others' ? ((1 + current / 100) * (1 + value / 100) - 1) * 100 : current + value;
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
