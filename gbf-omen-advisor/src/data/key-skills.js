/**
 * 装了钥匙的武器技能（终末、究极、天星、破坏这些武器上自己选的那几格），写成看一眼就懂的几个字。
 */

/** 只有装了钥匙才会有的名字，在哪把武器上都算。 */
const CHOSEN = [
  [/^アルファ・|^α |アッグレシオ|Aggressio/, '普攻上限'],
  [/^ベータ・|^β |ファクルタス|Facultas/, '技能上限'],
  [/^ガンマ・|^γ |アルカヌム|Arcanum/, '奥义上限'],
  [/^デルタ・|^[Δδ] |カテーナ|Catena/, '连锁上限'],
  [/狡知の誘惑|Cunning Temptation/, '开战强化'],
  [/禁忌の果実|Forbidden Fruit/, '奥义（扣血）'],
  [/邪悪と罪|Wicked Conduct/, '低血量伤害'],
  [/虚偽と詐術|Deceitful Fallacy/, '追击'],
  [/闘争の神撃|Godstrike/, '普攻伤害'],
  [/闘争の神技|Godflair/, '技能伤害'],
  [/闘争の神奥|Godheart/, '奥义伤害'],
  [/フォルティス|スカンデレ・エナ|Fulgor Fortis/, '伤害上限'],
  [/サナーティオ|スカンデレ・ディオ|Fulgor Sanatio/, '回复上限'],
  [/インペトゥス|スカンデレ・トリア|Fulgor Impetus/, '有利属性伤害'],
  [/エーラーティオ|スカンデレ・テーセラ|Fulgor Elatio/, '奥义槽'],
];

/** 和普通武器的技能同名的，只有在终末武器的第三格才是自己选的。没有名字的几种看说明。 */
const PENDULUMS = [
  [/渾身|Stamina/, '浑身'],
  [/背水|Enmity/, '背水'],
  [/三手|Trium/, '连击'],
  [/進境|Progression|属性攻撃力が上昇/, '进境'],
  [/極破|Ruination/, '普攻伤害'],
  [/極技|Honing/, '技能伤害'],
  [/極奥|Fathoms/, '奥义伤害'],
  [/刹那|Celere|クリティカル/, '暴击'],
  [/Glory|チェインバースト性能/, '奥义和连锁'],
  [/神威|Majesty|最大HP/, '攻击和 HP'],
];
/** 天星武器的第二格，名字看不出来，看说明。 */
const TELUMAS = [
  [/([火水土風光闇])属性(?:の)?(?:被)?ダメージ(?:を)?(?:軽減|カット)|(Fire|Water|Earth|Wind|Light|Dark) DMG reduction/i, (element) => `减${ELEMENTS[element.toLowerCase()]}伤`],
  [/無属性の敵|non-elemental/i, '打无属性'],
  [/HP[をが]?10000|\b10,?000\b/, 'HP'],
  [/防御|\bDEF\b/, '防御'],
];
const ELEMENTS = { 火: '火', 水: '水', 土: '土', 風: '风', 光: '光', 闇: '暗', fire: '火', water: '水', earth: '土', wind: '风', light: '光', dark: '暗' };

/** 终末武器：镰刀、剑、枪、杖、琴、刀，神石和方阵两套。 */
const OPUS = new Set(['1040310600', '1040310700', '1040415000', '1040415100', '1040809400', '1040809500', '1040212500', '1040212600', '1040017000', '1040017100', '1040911000', '1040911100']);
const DRACONIC = new Set(['1040811900', '1040311900', '1040709600', '1040416700', '1040912100', '1040512300']);

/** 第三格、第二格各有哪些可能，要看是哪种武器。 */
const SLOT_RULES = [
  { ids: OPUS, slot: 3, rules: PENDULUMS },
  { ids: DRACONIC, slot: 2, rules: TELUMAS },
];

function labelIn(rules, text) {
  for (const [pattern, label] of rules) {
    const found = pattern.exec(text);
    if (found) return typeof label === 'function' ? label(found.slice(1).find(Boolean)) : label;
  }
  return '';
}

/**
 * 自己选的是哪几种，没有的话是空的。
 * @param {string} id 武器的编号
 * @param {{slot: number, name: string, text: string}[]} skills
 */
export function keyOf(id, skills) {
  const labels = skills.map(({ slot, name, text }) => labelIn(CHOSEN, name) || labelIn(SLOT_RULES.filter((rule) => rule.slot === slot && rule.ids.has(id)).flatMap(({ rules }) => rules), `${name} ${text}`));
  return labels.filter(Boolean).join('、');
}
