/**
 * 游戏数据里写着的技能倍率。
 *
 * 角色的详细页上，每个技能除了说明，还带着算伤害用的参数。一个技能有几种作用，每个字段都用逗号隔开、按顺序对应：
 * `type` 是 `damage,loss`，`param_min` 是 `800,10`，意思是打 800%，自己再扣 10。
 * 各个字段的意思参考了 gbf-damage-engine，见 docs/sources.md。
 *
 * 有一点和这里写的不一样就不读：照以前的办法估计，好过读成错的。
 */
import { softCap } from './curves.js';

const LINES = [1, 2, 3, 4];
const FIELDS = ['type', 'attribute', 'param_min', 'param_max', 'param_free2', 'frequency', ...LINES.flatMap((n) => [`damage_limit${n}`, `damage_deduction${n}`])];
/** 现在还用不到，留着核对：附在诊断文件里，看得出还有什么没读懂。 */
const SPARE_FIELDS = ['param_free', 'param_free3', 'limit_value', 'damage_limit_type', 'damage_ability_flag'];
/** 没有技能打得比这更多下，更大的一定是读错了。 */
const MOST_HITS = 100;
/** 例如 `my_aura_ailments_if`：满足条件才有的作用，条件是什么读不出来。 */
const CONDITION = '_if';

/** 把字段照抄下来，以后改了读法，不用再打开一次页面。 @param {object} ability */
export const copyFields = (ability) => Object.fromEntries([...FIELDS, ...SPARE_FIELDS].flatMap((key) => ([undefined, null, ''].includes(ability[key]) ? [] : [[key, String(ability[key])]])));

/** 倍率写成一个范围、另外又写了次数的，不知道什么意思。 */
const steady = (at) => (at('param_min') === at('param_max') && at('frequency') === '' ? at('param_min') : '');
/** 属性里一个数字。 */
const once = (at, hits) => (at('attribute').length === 1 ? hits : '');

/** 打伤害的几种作用，倍率和次数各写在哪。 @type {Record<string, (at: (key: string) => string) => [string, string|number]>} */
const KINDS = {
  damage: (at) => [steady(at), once(at, 1)],
  /** 属性里每个数字是一下。 */
  loop_damage: (at) => [steady(at), at('attribute').length],
  loop_damage_sync_effect: (at) => [at('param_free2'), once(at, at('frequency'))],
};
/** 游戏自己有时会漏写最后一个字母。 */
KINDS.loop_damage_sync_effec = KINDS.loop_damage_sync_effect;

/** 空着的、写成别的样子的是 null。 */
const numberIn = (text) => (/^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null);

/** @returns {import('./strikes.js').Potency & {hits: number}|null} */
function readPart(type, at) {
  const [multiplier, hits] = KINDS[type](at).map(numberIn);
  const lines = LINES.map((n) => [`damage_limit${n}`, `damage_deduction${n}`].map((key) => numberIn(at(key))));
  const isRising = lines.every(([line, keep], i) => line > (lines[i - 1]?.[0] ?? 0) && keep !== null && keep <= 100);
  // 几下的属性不一样时，克制也不一样，不能合在一起算。
  if (!(multiplier > 0 && hits >= 1 && hits <= MOST_HITS && /^([1-6])\1*$/.test(at('attribute')) && isRising)) return null;
  const curve = lines.map(([line, keep]) => [line, keep / 100]);
  return { multiplier, hits, cap: Math.round(softCap(curve)), curve };
}

/**
 * @param {Record<string, string>} fields 见 copyFields
 * @returns {import('./strikes.js').Potency & {hits: number}|null} 不打伤害、看不懂的都是 null
 */
export function readPotency(fields) {
  const types = (fields.type ?? '').split(',');
  const places = types.flatMap((type, i) => (Object.hasOwn(KINDS, type) ? [i] : []));
  if (places.length === 0 || types.some((type) => type.endsWith(CONDITION))) return null;
  const parts = places.map((place) =>
    readPart(types[place], (key) => {
      const values = (fields[key] ?? '').split(',');
      if (values.length === types.length) return values[place];
      // 只打一种伤害的，上限不分列，只写一个数。
      return values.length === 1 && places.length === 1 ? values[0] : '';
    }),
  );
  if (parts.includes(null)) return null;
  const [main, ...more] = parts.sort((a, b) => b.multiplier * b.hits - a.multiplier * a.hits);
  return { ...main, ...(more.length > 0 && { more }) };
}
