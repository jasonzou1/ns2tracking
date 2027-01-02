/**
 * 直接从资料库里选的东西怎么编号：「lib:资料库里的编号」，和自己的角色不会混。
 * 有几种样子可以选的，后面再写上选了第几种：「lib:Ultima_Sword_(Fire)#1.0.2」。
 * 知道实际练到什么程度的（从编队页带进来的），最后写上数值：「lib:Ixaba@150.15.3120.280」。
 */
const LISTED = 'lib:';
/** 资料库的编号里没有这两个字。 */
const [OPTIONS, MEASURES] = ['#', '@'];

/** 这一格的技能还没有解锁。 */
export const ABSENT = -1;

/** @param {string} entry 资料库里的编号 @param {number[]} [options] 每一项选了第几种 */
export const listedId = (entry, options = []) => LISTED + entry + (options.some(Boolean) ? `${OPTIONS}${options.join('.')}` : '');

/** 去掉实际的数值。 @param {string} id */
export const plainId = (id) => id.split(MEASURES)[0];

/** 是资料库里的哪一条，不是从资料库里选的就是 null。 @param {string} id */
export const entryIn = (id) => (id.startsWith(LISTED) ? plainId(id).slice(LISTED.length).split(OPTIONS)[0] : null);

/** 每一项选了第几种，没写的都是第一种。 @param {string} id @returns {number[]} */
export const optionsIn = (id) => (plainId(id).split(OPTIONS)[1] ?? '').split('.').map((each) => Number(each) || 0);

/**
 * @typedef {object} Measures 实际练到什么程度，不知道的不写
 * @property {number} [level]
 * @property {number} [skillLevel] 武器技能的等级
 * @property {number} [stage]      召唤石突破到几星，超越 1 段是 6
 * @property {number} [attack]     显示的数值，加蛋、觉醒这些都算在里面
 * @property {number} [hp]
 */
/** 各种东西写哪几项，按这个顺序。 @type {Record<string, (keyof Measures)[]>} */
const MEASURED = { characters: ['level', 'attack', 'hp'], weapons: ['level', 'skillLevel', 'attack', 'hp'], summons: ['stage', 'attack', 'hp'] };

/** 在编号后面写上实际的数值。 @param {keyof typeof MEASURED} kind @param {string} id @param {Measures} measures */
export function measuredId(kind, id, measures) {
  const values = MEASURED[kind].map((key) => measures[key] ?? '');
  return plainId(id) + (values.some((value) => value !== '') ? MEASURES + values.join('.') : '');
}

/** 编号后面写着的数值，没写的不在里面。 @param {keyof typeof MEASURED} kind @param {string} id @returns {Measures} */
export function measuresIn(kind, id) {
  const values = (id.split(MEASURES)[1] ?? '').split('.');
  return Object.fromEntries(MEASURED[kind].flatMap((key, i) => (/^\d+$/.test(values[i] ?? '') ? [[key, Number(values[i])]] : [])));
}

/** 换成另一种样子，实际的数值照旧。 @param {string} id @param {number[]} options */
export function withOptions(id, options) {
  const [, measures] = id.split(MEASURES);
  return listedId(entryIn(id), options) + (measures ? MEASURES + measures : '');
}
