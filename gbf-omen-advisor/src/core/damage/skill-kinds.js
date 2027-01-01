/**
 * 武器技能有哪几种、各给什么加成。名字用 gbf.wiki 上的英文名。
 *
 * 随技能等级变的数值来自 wiki 的效果量表（../../data/wiki/skills.js），这里写表里每一列给的是哪一项；
 * 表里只有文字说明的（与伤加算、按把数叠加的……），数值直接写在这里。
 */
import { SKILLS } from '../../data/wiki/skills.js';

/** @typedef {import('./weapon-skills.js').Gain} Gain @typedef {import('./weapon-skills.js').WeaponSkill} WeaponSkill */

/** 乘区：normal 神石，magna 方阵，odious 禁祸，这三种受加护增强；ex 不受。 @typedef {'normal'|'magna'|'odious'|'ex'} Frame */

/** 攻刃、浑身、背水在各个乘区里是哪一项。 */
const ATTACK = {
  normal: { plain: 'normal', stamina: 'normalStamina', enmity: 'normalEnmity' },
  magna: { plain: 'magna', stamina: 'magnaStamina', enmity: 'magnaEnmity' },
  odious: { plain: 'odious', stamina: 'odiousStamina', enmity: 'odiousEnmity' },
  ex: { plain: 'ex', stamina: 'exStamina', enmity: 'exEnmity' },
};
/** 写着 atk 的换成这个乘区的那一项。 @returns {Gain} */
const placed = ({ key, ...gain }, frame) => ({ key: key === 'atk' ? ATTACK[frame][gain.curve ?? 'plain'] : key, ...gain });

/* ---------- 表里有数值的 ---------- */

/** 附带的坏处：不随技能等级变，也不受加护增强。 */
const cost = (key, value, pool) => ({ key, value, isFixed: true, ...(pool && { pool }) });

/** 效果量表里每一列给的是哪一项：几项一样的写在一起，写明了数值的不看表，null 是不用的。 */
const COLUMNS = {
  Might: ['atk'],
  Essence: ['atk'],
  Sweep: ['atk'],
  Betrayal: [{ key: 'atk', until: 8, single: 'Betrayal' }],
  'Preemptive Blade': [{ key: 'normal', until: 8, single: 'Preemptive Blade' }],
  Progression: [{ key: 'element', perTurn: Infinity, most: 15 }],
  Stamina: [{ key: 'atk', curve: 'stamina' }],
  Enmity: [{ key: 'atk', curve: 'enmity' }],
  Majesty: [['atk', 'hp']],
  Apotheosis: ['atk', 'hp', 'amplify'],
  Celere: ['atk', 'crit'],
  Fandango: ['atk', 'ta'],
  Primacy: ['atk', 'da'],
  'True Supremacy': ['atk', 'hp'],
  'Supremacy: Decimation': ['atk', { key: 'cap', value: 5 }],
  Impalement: ['ignoreDefense', 'atk'],
  Puncturing: ['ignoreDefense'],
  Tyranny: ['atk', cost('hp', -10, 'tyranny')],
  Haunt: ['atk', cost('da', -10)],
  Bloodrage: ['atk', 'crit', cost('defense', -10)],
  Bloodshed: ['atk', cost('startLoss', 20, 'bloodshed')],
  Insignia: ['atk', cost('turnLoss', 5)],
  Verve: ['hp', { key: 'atk', curve: 'stamina', value: 65 }],

  Aegis: ['hp'],
  Auspice: ['hp', 'healingCap'],
  Grace: ['hp', 'resist'],
  Heroism: ['hp', 'da'],
  Encouragement: ['hp', 'ta'],
  Bladeshield: ['hp', 'crit'],
  Garrison: [{ key: 'defense', curve: 'garrison' }],
  'Preemptive Wall': [{ key: 'defense', until: 8, single: 'Preemptive Wall' }],
  'Preemptive Barrier': [{ key: 'startShield', single: 'Preemptive Barrier' }],
  Healing: ['healingCap'],
  Refuge: ['resist'],

  Verity: ['crit'],
  Trium: [['da', 'ta']],
  'Dual-Edge': ['da'],
  Devastation: ['ta'],
  Restraint: ['da', 'crit'],
  Spearhead: ['ta', 'crit'],
  Precocity: ['crit', 'healingCap'],
  Sapience: ['ta', 'healingCap'],
  // 第二列是 10 回合后的数值，就是第一列的 10 倍。
  Abandon: [['da', 'ta'].map((key) => ({ key, perTurn: 10 })), null],
  // 同一种的加在一起，和别的种类只算高的那个。
  Deathstrike: [{ key: 'echo', pool: 'deathstrike', single: 'echo' }],

  Mystery: ['caDamage'],
  Sentence: ['caDamage', 'caCap'],
  Glory: ['caDamage', 'caCap', 'chainDamage', 'chainCap'],
  'Chain Force': ['chainDamage', 'chainCap'],
  Crux: ['caSupplement'],
  Excelsior: ['caCap'],
  Onslaught: ['caEcho'],

  Arts: ['skillCap'],
  Tempering: ['skillCap', 'skillSupplement'],

  Pact: ['supplement'],
  Quintessence: ['cap'],
  'Beast Essence': ['cap'],
  Strike: ['attackCap'],
  Demolishment: ['attackAmplify'],
  Empowerment: ['amplify'],
  Stratagem: ['critAmplify'],
};
/** 两种曲线用同一个系数的。 */
const TWINS = { Bastion: ['Enmity', 'Garrison'] };
/** 进境里小一些的，上限也低一些。 */
const MOST_BY_SIZE = { Progression: { small: 10, medium: 10 } };
/** 表里没有写乘区，其实受加护增强的。 */
const IS_BOOSTED = new Set(['Abandon']);

/** 一列数值给的各项加成。 @returns {Gain[]} */
function gainsOf(column, kind, { size, values = [], coefficient }, index) {
  if (!column) return [];
  const numbers = coefficient === undefined ? { values: values[index] } : { value: coefficient, ...(size === 'small' && { isSteep: true }) };
  const most = MOST_BY_SIZE[kind]?.[size];
  return [column].flat().map((each) => {
    const gain = typeof each === 'string' ? { key: each } : each;
    return gain.value === undefined ? { ...gain, ...numbers, ...(most && { most }) } : gain;
  });
}

/** 禁祸系的数值都是神石系的 1.2 倍，表里没有的照这个算。 */
const ODIOUS_RATE = 1.2;
const toOdious = (row) => ({ ...row, values: row.values?.map((line) => line.map((value) => value && Math.round(value * ODIOUS_RATE * 100) / 100)) });

/** 从小到大。 */
const SIZES = ['small', 'medium', 'big', 'big II', 'massive', 'unworldly', 'ancestral'];
const rankOf = ({ size }) => SIZES.indexOf(size);

/** 表里的一行；没有完全对得上的用最接近的，标上 isGuess。 @returns {{row: object, isGuess: boolean}|null} */
function rowFor(kind, size, frame) {
  const rows = SKILLS.filter((row) => row.kind === kind);
  const isPlaced = ({ frames }) => frames.length === 0 || frames.includes(frame);
  // 六龙的武器，没有单独数据的就是「特大」。
  const own = size === 'ancestral' && !rows.some((row) => row.size === size) ? 'massive' : size;
  const isSized = (row) => !row.size || row.size === own;
  const exact = rows.find((row) => isPlaced(row) && isSized(row));
  if (exact) return { row: exact, isGuess: false };
  const twin = rows.find((row) => row.frames.includes('normal') && isSized(row)) ?? rows.find(isSized);
  if (twin) return frame === 'odious' ? { row: toOdious(twin), isGuess: false } : { row: twin, isGuess: true };
  // 没有这种大小的数据：用小一档的，再没有就用最小的。
  const sorted = (rows.some(isPlaced) ? rows.filter(isPlaced) : rows).sort((a, b) => rankOf(a) - rankOf(b));
  const nearest = sorted.findLast((row) => rankOf(row) < rankOf({ size: own })) ?? sorted[0];
  return nearest ? { row: nearest, isGuess: true } : null;
}

/* ---------- 只有文字说明的 ---------- */

/** 满血和没血时各多少，中间按比例。写法是 [HP 0%, HP 100%]。 */
const byHp = (key, atZero, atFull) => ({ key, byHp: [atZero, atFull] });
/** 一定条件下的「攻击、防御、特殊上限」，几种技能都一样。 */
const GREAT = [
  { key: 'ex', value: 40 },
  { key: 'defense', value: 25 },
  { key: 'specialCap', value: 7 },
];
const LESS_TAKEN = '被它克制的属性打来的伤害减少 30%';
const perWeapon = (key, value, per, rest) => ({ key, value, per, ...rest });

/**
 * @typedef {object} Words 说明里写明的
 * @property {number[]} numbers   依次写着的百分比
 * @property {string} [weapon]    「每有一把某种武器」的那一种
 * @property {Frame} [series]     提到的是哪一系的武器技能
 * @property {boolean} [isSecond] 名字后面带「II」
 *
 * @type {Record<string, (words: Words) => Partial<WeaponSkill> & {misses?: string}>} misses 是没有模拟的部分
 */
const WORDED = {
  // 与伤加算：按敌人最大 HP 的 1%（奥义是 5%），高难的敌人都会到上限，就按上限算。
  'Fixed Pact': () => ({ gains: [{ key: 'supplement', value: 50_000 }] }),
  Fortitude: () => ({ gains: [byHp('supplement', 60_000, 10_000)] }),
  Persistence: () => ({ gains: [byHp('supplement', 10_000, 30_000)] }),
  Craft: () => ({ gains: [{ key: 'critSupplement', value: 20_000 }] }),
  Impulse: () => ({ gains: [{ key: 'critSupplement', value: 50_000 }], misses: '暴击时特殊上限 +10%' }),
  Maneuver: () => ({ gains: [{ key: 'attackSupplement', value: 50_000 }] }),
  Spectacle: () => ({ gains: [{ key: 'skillSupplement', value: 100_000 }] }),
  Marvel: () => ({ gains: [byHp('skillSupplement', 150_000, 50_000)] }),
  'Fixed Crux': () => ({ gains: [{ key: 'caSupplement', value: 400_000 }] }),
  Initiation: () => ({ gains: [byHp('caSupplement', 600_000, 100_000)] }),
  Quenching: () => ({ gains: [byHp('caSupplement', 100_000, 600_000)] }),

  Exertion: () => ({ gains: [byHp('da', 5, 20), byHp('ta', 5, 20)] }),
  Surge: () => ({ gains: [byHp('da', 35, 5), byHp('ta', 35, 5)] }),
  Blow: ({ numbers: [value = 20] }) => ({ gains: [{ key: 'thirdEcho', value, single: 'echo' }] }),
  /** 天司武器这一类，只算最高的一个。 */
  Blessing: ({ numbers: [value = 20] }) => ({ gains: [{ key: 'strongAmplify', value, single: 'seraphic' }] }),
  Ascendancy: ({ numbers: [value = 10] }) => ({ gains: [{ key: 'specialCaCap', value }] }),
  /** 「Ironflame 系的武器技能 +20%」，和召唤石的加护加在一起。 */
  Exalto: ({ numbers: [value], series = 'normal' }) => ({ gains: [{ key: `${series}Aura`, value }] }),
  Dodge: () => ({ gains: [{ key: 'evade', value: 3, isFixed: true }], misses: '躲开之后的反击' }),
  /** 每回合加技能等级 × 0.1%，威尔纳斯等六龙的武器。 */
  Calamity: () => ({ gains: [{ key: 'ex', values: [0.1, 1, 1.5, 2, 2.5], perTurn: Infinity, most: 25 }] }),

  // 看盘里有几把什么武器。前四种数的是写明的那一种，见 BY_WEAPON。
  Voltage: ({ weapon, isSecond }) => ({ gains: [perWeapon('ex', isSecond ? 8 : 4, weapon, { pool: 'voltage' })] }),
  Wrath: ({ weapon }) => ({ gains: [perWeapon('ex', 2, weapon, { count: 10, pool: 'voltage' }), ...['hp', 'da', 'ta'].map((key) => perWeapon(key, 1, weapon, { count: 10 }))] }),
  'Grand Epic': () => ({ gains: [perWeapon('ex', 4, 'epic', { pool: 'voltage' })] }),
  Charge: ({ weapon }) => ({ gains: [perWeapon('caDamage', 5, weapon, { count: 5 }), perWeapon('caCap', 3, weapon, { count: 5 }), perWeapon('specialCaCap', 1, weapon, { count: 5 })] }),
  Fortified: ({ weapon }) => ({ gains: [perWeapon('defense', 4, weapon, { most: 20 })] }),
  Vitiation: () => ({ gains: [perWeapon('ex', 4, 'odious'), perWeapon('specialCap', 2, 'odious', { most: 20 })] }),
  Vivification: () => ({ gains: [perWeapon('ex', 2, 'magna'), perWeapon('cap', 1, 'magna', { most: 20 })] }),
  Execration: () => ({ gains: [perWeapon('caAmplify', 3, 'odious', { most: 30 }), perWeapon('specialCaCap', 1.5, 'odious')] }),
  Guile: () => ({ gains: [perWeapon('skillAmplify', 3, 'odious', { most: 30 })] }),
  Trituration: () => ({ aura: 'magna', gains: [perWeapon('magna', 23, 'militis', { most: 46 })] }),
  Convergence: () => ({ gains: GREAT, needs: { same: 4 } }),
  Resonator: () => ({ gains: GREAT, needs: { copies: 3 } }),
  Valuables: () => ({ gains: GREAT, needs: { types: 15 } }),
  Vitality: () => ({
    gains: [
      { key: 'ex', perHp: 0.045, most: 40 },
      { key: 'defense', perHp: 0.025, most: 25 },
      { key: 'specialCap', perHp: 0.01, most: 7 },
    ],
  }),

  // 加护达到 280% 以上才有，或者变强。
  Enforcement: ({ numbers }) => ({ gains: [{ key: 'ex', value: numbers.at(-2) ?? 20 }, { key: 'defense', value: numbers.at(-1) ?? 15 }], needs: { boost: 280 } }),
  Aramis: () => ({ gains: [{ key: 'skillCap', value: 15, boosted: 30 }, { key: 'skillAmplify', value: 5, boosted: 10 }] }),
  Athos: () => ({ gains: [{ key: 'da', value: 6.25, boosted: 12.5 }, { key: 'ta', value: 6.25, boosted: 12.5 }, { key: 'attackAmplify', value: 5, boosted: 10 }] }),
  Godstrike: ({ numbers: [value = 10, strong = 30] }) => ({ gains: [{ key: 'attackCap', value }, { key: 'attackSupplement', value: 20_000 }, { key: 'strongAmplify', value: strong, single: 'seraphic' }], needs: { boost: 280 }, misses: LESS_TAKEN }),
  Godflair: ({ numbers: [value = 50, strong = 30] }) => ({ gains: [{ key: 'skillCap', value }, { key: 'skillSupplement', value: 30_000 }, { key: 'strongAmplify', value: strong, single: 'seraphic' }], needs: { boost: 280 }, misses: LESS_TAKEN }),
  Godheart: ({ numbers: [value = 50, strong = 30] }) => ({ gains: [{ key: 'caCap', value }, { key: 'caSupplement', value: 300_000 }, { key: 'strongAmplify', value: strong, single: 'seraphic' }], needs: { boost: 280 }, misses: LESS_TAKEN }),
  Porthos: () => ({ gains: [{ key: 'chainDamage', value: 25, boosted: 50 }, { key: 'chainCap', value: 25, boosted: 50 }, { key: 'caAmplify', value: 5, boosted: 10 }] }),
};

/** 说明里要写明数哪种武器的，不能只凭名字用。 */
const BY_WEAPON = new Set(['Voltage', 'Wrath', 'Charge', 'Fortified', 'Exalto']);

/* ---------- 究极武器 ---------- */

/** 究极武器给擅长那种武器的队员，六种属性都有用，数值和别的武器不一样。技能等级 10、15、20 时的数值。 */
const ULTIMA = {
  atk: { big: [null, 15, 20, 25], massive: [null, 25, 30, 35] },
  hp: { big: [null, 10, 15, 20], massive: [null, 20, 25, 30] },
  multi: [null, 20, 22.5, 25],
  crit: [null, 15, 17.5, 20],
  stamina: 53.7,
  enmity: [null, 10, 12.5, 13.5],
};
const ULTIMA_STATS = {
  atk: (size) => [{ key: 'ex', values: ULTIMA.atk[size] }],
  'max hp': (size) => [{ key: 'hp', values: ULTIMA.hp[size] }],
  'multiattack rate': () => ['da', 'ta'].map((key) => ({ key, values: ULTIMA.multi })),
  'critical hit rate': () => [{ key: 'crit', values: ULTIMA.crit }],
  'atk based on how high hp is': () => [{ key: 'exStamina', curve: 'stamina', value: ULTIMA.stamina }],
  'atk based on how low hp is': () => [{ key: 'exEnmity', curve: 'enmity', values: ULTIMA.enmity }],
};
/** 究极武器的一项。 @returns {Gain[]|null} */
export const ultimaGains = (stat, size) => ULTIMA_STATS[stat]?.(size === 'massive' ? 'massive' : 'big') ?? null;

/* ---------- 查一种技能 ---------- */

/**
 * @param {string} kind
 * @param {{size?: string, frame?: Frame, words?: object}} options
 * @returns {(WeaponSkill & {isGuess: boolean, misses?: string})|null} 不认识的是 null
 */
export function skillOf(kind, { size, frame = 'ex', words } = {}) {
  if (WORDED[kind]) return { type: kind, aura: null, isGuess: false, ...WORDED[kind]({ numbers: [], ...words }) };
  const found = COLUMNS[kind] || TWINS[kind] ? rowFor(kind, size, frame) : null;
  if (!found) return null;
  const { row, isGuess } = found;
  const aura = frame !== 'ex' && (row.frames.length > 0 || IS_BOOSTED.has(kind)) ? frame : null;
  const columns = TWINS[kind]?.map((twin) => COLUMNS[twin]) ?? [COLUMNS[kind]];
  const gains = columns.flatMap((list) => list.flatMap((column, index) => gainsOf(column, kind, row, index)));
  return { type: size ? `${kind} ${size}` : kind, aura, gains: gains.map((gain) => placed(gain, frame)), isGuess };
}

/** 表里某种技能的某一列，单独拿出来用。 @returns {{gains: Gain[], isGuess: boolean}|null} */
export function columnOf(kind, index, { size, frame = 'ex' }) {
  const found = rowFor(kind, size, frame);
  return found && { gains: gainsOf(COLUMNS[kind][index], kind, found.row, index).map((gain) => placed(gain, frame)), isGuess: found.isGuess };
}

/* ---------- 叫什么 ---------- */

/** 玩家常说的名字；没有把握的用英文名。 */
const NAMES = {
  Might: '攻刃',
  Majesty: '神威',
  Celere: '刹那',
  Tyranny: '暴君',
  Progression: '进境',
  Stamina: '浑身',
  Enmity: '背水',
  Aegis: '守护',
  Garrison: '坚守',
  Verity: '技巧',
  Trium: '三手',
  'Dual-Edge': '二手',
  Sentence: '必杀',
  Deathstrike: '袭刃',
  Quintessence: '伤害上限',
  Strike: '普攻上限',
  Arts: '技能上限',
  Excelsior: '奥义上限',
  'Fixed Pact': '与伤加算',
  'Fixed Crux': '奥义与伤加算',
};
const SIZE_NAMES = { small: '小', medium: '中', big: '大', 'big II': '大 II', massive: '特大', unworldly: '极大', ancestral: '六龙特大' };
const FRAME_NAMES = { normal: '通常', magna: '方阵', odious: '禁祸' };

/** 一种技能的中文名，例如「方阵浑身（大）」「EX 攻刃（极大）」。 @param {WeaponSkill} skill */
export function labelOf({ type, aura, gains }) {
  const size = SIZES.findLast((each) => type.endsWith(` ${each}`));
  const kind = size ? type.slice(0, -size.length - 1) : type;
  const frame = aura ? FRAME_NAMES[aura] : gains.some(({ key }) => Object.values(ATTACK.ex).includes(key)) ? 'EX ' : '';
  return `${frame}${NAMES[kind] ?? `${aura ? ' ' : ''}${kind}`}${size ? `（${SIZE_NAMES[size]}）` : ''}`;
}

/* ---------- 用编号查，资料包和计算器用 ---------- */

const slug = (text) => text.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

function listAll() {
  const list = new Map();
  const put = (id, skill) => skill && list.set(id, { id, ...skill });
  for (const { kind, frames, size } of SKILLS) {
    // 大小写着「(Sephira)」的只在转世里有用。
    if ((!COLUMNS[kind] && !TWINS[kind]) || (size && !SIZES.includes(size))) continue;
    const name = [slug(kind), size && slug(size)].filter(Boolean).join('-');
    for (const frame of IS_BOOSTED.has(kind) ? ['normal', 'magna'] : frames) put(`${frame}-${name}`, skillOf(kind, { size, frame }));
    if (frames.length === 0 && !IS_BOOSTED.has(kind)) put(name, skillOf(kind));
  }
  for (const kind of Object.keys(WORDED)) if (!BY_WEAPON.has(kind)) put(slug(kind), skillOf(kind));
  return list;
}

let all = null;
/** 每种技能的编号，例如 normal-might-big、magna-stamina-medium、fortitude。 @returns {Map<string, WeaponSkill & {id: string}>} */
export const skillList = () => (all ??= listAll());
