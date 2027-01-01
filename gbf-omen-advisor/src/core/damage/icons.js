/**
 * 编队页给的武器技能合计只有图标的文件名和数值，例如 `01_icon_might_03.png`、135。
 * 文件名是按意思起的，这里照着认出是哪一项加成。认得不对的，玩家可以在面板上改。
 *
 * 已经在实际的编队页上见过：might、stamina、e_atk、da_rate、ta_rate、windoptimus、hp、turn_dmg。
 * 其余的写法是按同样的规律推测的。
 */
import { BONUSES, combine, IRRELEVANT } from './bonuses.js';

/**
 * 攻刃、浑身、背水后面的数字是技能的种类。哪个数字是哪一类是推测的：全是神石武器的盘里只有 01、03、04，
 * 所以 02 当作方阵。各类之间是相乘的，认错了也不影响总伤害，只影响「再加一个武器技能」。
 */
const CLASSES = { '01': 'normal', '02': 'magna', '03': 'ex', '04': 'others' };
const BY_CLASS = { might: '', stamina: 'Stamina', enmity: 'Enmity' };

const CHARGE = '(?:ca|charge|sp|special)';
const CHAIN = '(?:cb|chain|burst)';
const SKILL = '(?:ab|abi|ability|skill)';
const ATTACK = '(?:n|na|normal|attack|atk)';
/** 从上往下找第一个符合的。 */
const WORDS = [
  [`${CHARGE}_\\w*cap`, 'caCap'],
  [`${CHAIN}_\\w*cap`, 'chainCap'],
  [`${SKILL}_\\w*cap`, 'skillCap'],
  [`${ATTACK}_\\w*cap`, 'attackCap'],
  ['(?:dmg|damage)_cap', 'cap'],
  [`${CHARGE}_supp`, 'caSupplement'],
  [`${SKILL}_supp`, 'skillSupplement'],
  ['(?:(?:dmg|damage|all)_)?supp', 'supplement'],
  [`${ATTACK}_amp`, 'attackAmplify'],
  ['(?:(?:e|elem|element|dmg|damage)_)?amp', 'amplify'],
  [`${CHARGE}_(?:dmg|damage|atk)`, 'caDamage'],
  [`${CHAIN}_(?:dmg|damage|atk)`, 'chainDamage'],
  [`${SKILL}_(?:dmg|damage|atk)`, 'skillDamage'],
  ['(?:e|elem|element)_atk', 'element'],
  ['da(?:_rate)?$', 'da'],
  ['ta(?:_rate)?$', 'ta'],
  ['(?:\\w_)?crit', 'crit'],
  ['echo|bonus_(?:dmg|damage)', 'echo'],
  // 加护的加成已经算在攻刃里，HP、防御、回合伤害和打出的伤害没有关系。
  ['\\w*optimus|\\w*magna|hp|def|heal|turn_dmg|debuff|resist', IRRELEVANT],
].map(([words, key]) => [new RegExp(`^(?:${words})`), key]);

/** 和伤害无关的合计叫什么，只用来显示。从上往下找第一个符合的。 */
const OTHER_LABELS = [
  ['\\w*optimus', '神石加护'],
  ['\\w*magna', '方阵加护'],
  ['hp', 'HP'],
  ['def', '防御'],
  ['heal', '回复性能'],
  ['turn_dmg', '回合伤害'],
  ['debuff_res|resist', '弱体耐性'],
  ['debuff', '弱体成功率'],
].map(([words, label]) => [new RegExp(`^(?:${words})`), label]);

/** `…/01_icon_might_03.png` → `might_03` */
export const iconName = (icon) => icon.split('/').at(-1).replace(/\.\w+$/, '').replace(/^\d+_icon_/, '').toLowerCase();

/** @param {string} icon 图标的文件名 @returns {string|null} 见 bonuses.js，认不出来是 null */
export function recognizeIcon(icon) {
  const name = iconName(icon);
  const [, word, kind] = name.match(/^([a-z]+)_(\d+)$/) ?? [];
  if (Object.hasOwn(BY_CLASS, word)) {
    const family = CLASSES[kind];
    return family === undefined ? null : family === 'others' ? family : family + BY_CLASS[word];
  }
  const plain = name.replace(/_\d+$/, '');
  return WORDS.find(([words]) => words.test(plain))?.[1] ?? null;
}

/**
 * 把读到的合计归到各项加成，认不出来的列出来。
 * @param {{icon: string, value: number}[]} effects
 * @param {Record<string, string>} icons 玩家指定过的：图标 → 它是哪一项加成
 */
export function readEffects(effects, icons) {
  /** @type {import('./bonuses.js').Totals} */
  let weapons = {};
  const unknown = [];
  for (const { icon, value } of effects) {
    const key = icons[icon] ?? recognizeIcon(icon);
    if (!key) unknown.push({ icon, value });
    else if (key !== IRRELEVANT) weapons = combine(weapons, { [key]: value });
  }
  return { weapons, unknown };
}

/** 这项合计叫什么。认不出来的写图标的文件名，方便和游戏里对照。 @param {string} icon @param {Record<string, string>} icons 见 readEffects */
export function effectLabel(icon, icons) {
  const key = icons[icon] ?? recognizeIcon(icon);
  if (key && key !== IRRELEVANT) return BONUSES[key].label;
  const name = iconName(icon);
  return OTHER_LABELS.find(([words]) => words.test(name))?.[1] ?? name;
}
