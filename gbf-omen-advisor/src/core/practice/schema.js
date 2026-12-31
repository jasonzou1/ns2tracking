/**
 * 检查外来的资料。一次把所有问题都找出来，每个问题都写明在哪、怎么改；
 * 没写的项目补上默认值，这样后面的代码不用再判断。
 *
 * 每种规则是一个函数 (值, 位置, 报告) => 整理过的值。
 */

/** @typedef {(value: unknown, at: string, report: (at: string, message: string) => void) => any} Rule */

/** @returns {Rule} */
export const number = ({ min = -Infinity, max = Infinity, integer = false } = {}) => (value, at, report) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) report(at, '要填数字');
  else if (integer && !Number.isInteger(value)) report(at, '要填整数');
  else if (value < min || value > max) report(at, max === Infinity ? `不能小于 ${min}` : `要在 ${min}～${max} 之间`);
  return value;
};

/** @returns {Rule} */
export const text = (value, at, report) => {
  if (typeof value !== 'string' || value.trim() === '') report(at, '要填文字');
  return value;
};

/** @returns {Rule} */
export const flag = (value, at, report) => {
  if (typeof value !== 'boolean') report(at, '要填 true 或 false');
  return value;
};

/** @param {string[]} values @returns {Rule} */
export const oneOf = (values) => (value, at, report) => {
  if (!values.includes(value)) report(at, `不认识「${value}」，可以填：${values.join('、')}`);
  return value;
};

/** 可以不写，不写就用 fallback。 @param {Rule} rule @returns {Rule} */
export const optional = (rule, fallback) => (value, at, report) => (value === undefined ? structuredClone(fallback) : rule(value, at, report));

/** @param {Rule} rule @returns {Rule} */
export const orNull = (rule) => (value, at, report) => (value === null ? null : rule(value, at, report));

/** 列表里的每一项用序号和名字指明位置。 @param {Rule} rule @returns {Rule} */
export const list = (rule) => (value, at, report) => {
  if (!Array.isArray(value)) {
    report(at, '要填列表 [ ]');
    return [];
  }
  return value.map((item, i) => rule(item, `${at}第 ${i + 1} 个${typeof item?.name === 'string' ? `「${item.name}」` : ''}`, report));
};

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 名字随意、每个值都用同一种规则。 @param {Rule} rule @returns {Rule} */
export const record = (rule) => (value, at, report) => {
  if (!isRecord(value)) {
    report(at, '要填 { }');
    return {};
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rule(item, `${at}「${key}」`, report)]));
};

/**
 * 固定的几个项目。写错名字的也会报告，免得填了却不起作用。
 * @param {Record<string, Rule>} shape
 * @returns {Rule}
 */
export const object = (shape) => (value, at, report) => {
  if (!isRecord(value)) {
    report(at, '要填 { }');
    return {};
  }
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(shape, key)) report(at, `没有「${key}」这个项目，可以用：${Object.keys(shape).join('、')}`);
  }
  const result = {};
  for (const [key, rule] of Object.entries(shape)) {
    const label = `${at} 的 ${key}`;
    if (value[key] === undefined && rule === text) report(label, '没有填');
    else result[key] = rule(value[key], label, report);
    if (result[key] === undefined) delete result[key];
  }
  return result;
};

/**
 * @param {Rule} rule
 * @returns {{value: any, problems: string[]}} 有问题时 value 不能用
 */
export function check(rule, value, name) {
  const problems = [];
  const result = rule(value, name, (at, message) => problems.push(`${at}：${message}`));
  return { value: result, problems };
}
