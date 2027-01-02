/**
 * 策略库的写法：解除条件、出现时机、伤害都用这里的小函数来写，读起来接近攻略里的表格。
 *
 * 一条预兆长这样：
 *   {
 *     names: ['日文名', 'English name'],     游戏里显示的名字，用来对上号
 *     zh: '中文译名',
 *     when: ctMax(75, 52),                  出现时机，可以是数组
 *     cancel: [damage(20_000_000)],         解除条件，要全部满足；null 表示不能解除
 *     pace: 3,                              可以跨回合累计时，建议分几回合解完
 *     hurt: [single(40)],                   不解除会受到的伤害；空数组表示倍数不明
 *     effect: '附加的效果',
 *     cover: gains('无敌', 2),              敌人打不进去的时候，没有就不写
 *     level: 'should',                      见 levels.js
 *     why: '为什么这样取舍、该怎么应对',
 *   }
 */

/* ---------- 解除条件：和 omen-parser.js 认出来的结构一样 ---------- */

/** 命中次数；threshold 是单次伤害的门槛，source 是伤害来源。 */
export const hits = (need, { source = 'any', threshold } = {}) => ({
  kind: 'hits',
  source,
  need,
  ...(threshold && { threshold }),
});
/** 合计伤害。 */
export const damage = (need, source = 'any') => ({ kind: 'damage', source, need });
export const debuffs = (need) => ({ kind: 'debuff', need });
/** 附加指定的弱体，满足其中一种即可。 */
export const status = (...statuses) => ({ kind: 'status', need: 1, statuses });
export const dispel = (need = 1) => ({ kind: 'dispel', need });
export const charge = (need) => ({ kind: 'caCount', need });
export const triple = (need) => ({ kind: 'ta', need });
export const skills = (need, skillType) => ({ kind: 'skillUse', need, ...(skillType && { skillType }) });
/** 攻击行动：普攻一轮或奥义一次都算。 */
export const attacks = (need) => ({ kind: 'attackAction', need });
/** 造成几种不同属性的伤害。 */
export const elements = (need) => ({ kind: 'elements', need });
export const fatalChain = { kind: 'fatalChain', need: 1 };

/** 每次出现时从几组条件里选一组，事先不知道是哪组。 */
export const either = (...variants) => ({ variants });

/* ---------- 出现时机 ---------- */

/** HP 降到这些百分比时。 */
export const atHp = (...percents) => ({ type: 'hp', percents });
/** CT 满时，HP 在 from%～to% 之间。 */
export const ctMax = (from = 100, to = 0) => ({ type: 'ct', from, to });
/** 每隔几回合，HP 在 from%～to% 之间；offset 为 1 表示第 1、1+n、1+2n……回合。 */
export const everyTurns = (turns, { from = 100, to = 0, offset = 0 } = {}) => ({ type: 'every', turns, offset, from, to });
export const atTurn = (turn) => ({ type: 'turn', turn });
/** 紧跟在另一个技能之后的回合；同名的有好几条时，指列表里前面最近的那条。 */
export const after = (name) => ({ type: 'after', name });
/** 其他条件，只能用文字说明。 */
export const special = (text) => ({ type: 'special', text });

/* ---------- 伤害：倍率以敌人的一次普攻为 1 ---------- */

/** 每人各受 times 倍。 */
export const toAll = (times) => ({ target: 'all', times });
/** 随机打 count 次，合计 times 倍。 */
export const random = (count, times) => ({ target: 'random', count, times });
/** 打 count 名角色，每人受 times 倍。 */
export const single = (times, count = 1) => ({ target: 'single', count, times });
/** 固定数值的伤害。 */
export const fixedToAll = (amount) => ({ target: 'all', amount });
export const fixedRandom = (count, amount) => ({ target: 'random', count, amount });
export const fixedSingle = (amount, count = 1) => ({ target: 'single', count, amount });
/** 最大 HP 的百分比。 */
export const maxHpToAll = (percent) => ({ target: 'all', maxHp: percent });
export const maxHpSingle = (percent, count = 1) => ({ target: 'single', count, maxHp: percent });
/** 当前 HP 的百分比，不会打倒人。 */
export const currentHpToAll = (percent) => ({ target: 'all', currentHp: percent });
/** 不打人，只有附加效果。攻略没写清楚倍数时不要用它，留空数组。 */
export const harmless = { target: 'all', times: 0 };
/** 直接打倒：强制全灭、即死等。 */
export const wipe = { target: 'all', maxHp: 100, ko: true };
/** 防御姿态挡不住这份伤害。 */
export const pierce = (hurt) => ({ ...hurt, pierce: true });

/* ---------- 敌人打不进去的时候 ---------- */

/** 发动之后敌人得到这种状态；不知道几回合时不写。 */
export const gains = (name, turns = null) => ({ from: 'fired', name, turns });
/** 从预兆出来的那回合起，敌人连着这么多回合不掉血。 */
export const sealed = (turns) => ({ from: 'now', name: '不掉血', turns });
