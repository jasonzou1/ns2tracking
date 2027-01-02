/**
 * 一样增益对一个人（或几个人）现在有没有用：是不是已经有了、装不装得下、用不用得上。
 *
 * 有没有、还剩几回合、奥义槽还差多少，游戏数据里都有，说得准；
 * 每个增益加多少、同类的叠不叠得上，游戏不写，除了玩家整理的 gbf.wiki 状态表里写明了的，只能说「说不准」。
 */
import { isBlock, isForAttack, isForCa, isForNormal, isGuard, kindLabel, kindsIn } from './buff-kinds.js';
import { chargeRate, scaleCharge } from './charge.js';
import { turnsLeft } from './gained.js';
import { formatCount } from './labels.js';
import { cutAgainst, protectionsOf, readProtection } from './protection.js';
import { familyOf, levelOf, statusesOf } from './status-names.js';
import { nameKey } from './text.js';

/**
 * @typedef {'useful'|'partial'|'unsure'|'wait'|'useless'} Worth 用得上 / 用得上一部分 / 说不准 / 现在按早了 / 白按
 *
 * @typedef {object} Check
 * @property {Worth} worth
 * @property {string} text     开头的「%」是谁，「#」是 amount
 * @property {number} [amount] 几个人不一样时写成范围
 *
 * @typedef {object} Target 前排的一个人
 * @property {object} member
 * @property {number} pos
 *
 * @typedef {object} Situation 这回合的情况
 * @property {(pos: number) => {cas: number, attacks: number}|undefined} moveOf 直接攻击的话，前排某个位置怎么出手；说不准是 undefined
 * @property {boolean} needsGuard 有要挡的攻击
 * @property {'open'|'shut'|'doubtful'} access 敌人打不打得进去，见 foe-guard.js
 *
 * @typedef {{id: string, member: number}} Giver 要用的技能、召唤石；member 是用它的人
 */

const check = (worth, text, amount) => ({ worth, text, amount });
/** 都是这样的话，说了给什么就够了。 */
export const MISSING = '%还没有';
export const FITS = '%装得下';

const textOf = ({ name, detail }) => `${name}\n${detail}`;
const quote = (names) => names.map((name) => `「${name}」`).join('、');

/* ---------- 身上已经有的 ---------- */

const isSameKind = (gift) => (status) =>
  gift.name ? nameKey(status.name).startsWith(nameKey(gift.name)) : gift.kinds.length > 0 && kindsIn(textOf(status)).some((kind) => gift.kinds.includes(kind));

/**
 * 身上已经有的那一份：`mine` 是这个技能以前给的，`others` 是别的技能给的。
 * 主角自己选的技能和召唤石，用过一次才知道给的是什么编号，没用过就比作用。
 * @returns {{status: object|null, mine: import('./gained.js').Source|null, others: string[]}} 没有时 status 是 null；不知道哪来的，两边都是空的
 */
function findHeld(gift, by, member, own) {
  const like = own.filter(gift.id ? ({ id }) => id === gift.id : isSameKind(gift));
  const sources = like.flatMap(({ id }) => member.sources[id] ?? []);
  return {
    status: like[0] ?? null,
    mine: sources.find((source) => source.by === by) ?? null,
    others: [...new Set(sources.map((source) => source.by))].filter((id) => id !== by),
  };
}

/** 这个技能以前给的还在，再按只是重新计时。 @returns {Check} */
function checkOwn(mine, turn) {
  const left = turnsLeft(mine, turn);
  if (left > 1) return check('useless', '%还剩 # 回合，再按只是重新计时', left);
  if (left === 1) return check('wait', '%只剩这回合，下回合再按正好接上');
  return mine.turns === null ? check('useless', '%身上的还在，没用掉') : check('unsure', '%还在，剩几回合说不准');
}

/** 同类的有两份时怎么算，只写状态表里写明了的。 @type {Record<string, [Worth, string]>} */
const TOGETHER = {
  mirror: ['useless', '同时只能有一个'],
  shield: ['unsure', '不叠加，只留剩得多的'],
  chargeRegen: ['unsure', '不叠加，只算强的'],
  drainUp: ['unsure', '一般不叠加，只算强的'],
};
const UNKNOWN = ['unsure', '叠不叠得上说不准'];
/** 角色给的和召唤石给的各算一边。 */
const SIDED = new Set(['regen', 'revitalize']);
const WILD_FLURRY = /猛乱撃|猛乱击/;

/** @param {boolean} isOtherSide 一份是角色给的，一份是召唤石给的 @returns {[Worth, string]} */
function ruleFor({ kinds, text }, status, isOtherSide) {
  if (WILD_FLURRY.test(text)) return ['useful', '猛乱击能叠'];
  // 一个状态有好几种作用的，状态表里没有。
  const [kind, ...more] = kinds;
  if (more.length > 0 || kindsIn(textOf(status)).join() !== kind) return UNKNOWN;
  if (SIDED.has(kind)) return isOtherSide ? ['useful', '角色和召唤石给的能叠'] : ['unsure', '同一边给的不叠，只算强的'];
  return TOGETHER[kind] ?? UNKNOWN;
}

/** 已经有别的技能给的，或者不知道哪来的。 @returns {Check} */
function checkOther(gift, { status, others }, giver, { skills, summons }) {
  const isSummon = (id) => summons.some((summon) => summon.id === id);
  const isOtherSide = others.length > 0 && others.every((id) => isSummon(id) !== isSummon(giver.id));
  const names = [...new Set(others.map((id) => [...skills, ...summons].find((item) => item.id === id)?.name).filter(Boolean))];
  const same = gift.id ? '同一种' : '同类增益';
  const what = names.length > 0 ? `${quote(names)}给的${same}` : gift.id ? '一份' : `同类的${status.name ? `「${status.name}」` : '增益'}`;
  const [worth, text] = ruleFor(gift, status, isOtherSide);
  return check(worth, `%已经有${what}，${text}`);
}

/* ---------- 有层数的、再攻击 ---------- */

const maxIn = (text) => Number(/最大(?:Lv)?(\d{1,2})(?!\d)/.exec(text)?.[1] ?? 0);

/** 身上同一种有层数的状态现在几层。没有编号时按作用找，例如主角技能给的刻印。 @returns {Check|null} 没有层数、还没有的是 null */
function checkLevel(gift, own) {
  const crest = !gift.id && gift.kinds.includes('crest') && own.find((status) => maxIn(status.detail) > 0 && kindsIn(textOf(status)).includes('crest'));
  const max = crest ? maxIn(crest.detail) : gift.id ? gift.max : 0;
  if (max === 0) return null;
  const level = crest ? levelOf(crest) : Math.max(0, ...own.filter(({ id }) => familyOf(id) === familyOf(gift.id)).map(levelOf));
  if (level >= max) return check('useless', `%已经满 ${max} 层`);
  return level > 0 ? check('useful', `%现在 # 层，最多 ${max} 层`, level) : null;
}

/** 「再攻击」不叠加，次数多的算。 @returns {Check|null} 现在没有再攻击时是 null */
function checkAgain({ kinds, amount }, { attackCount }) {
  if (kinds.join() !== 'again' || amount === 0 || attackCount < 2) return null;
  return attackCount >= amount ? check('useless', `%这回合已经能出手 ${attackCount} 次`) : check('useful', `%从 ${attackCount} 次变成 ${amount} 次`);
}

/* ---------- 挡伤害的 ---------- */

/** 不同来源的减伤加在一起，到 100% 就满了。 @returns {Check|null} 不是减伤、身上还没有的是 null */
function checkCut({ kinds, amount }, member, statusNames, element) {
  if (amount === 0 || !kinds.every((kind) => kind === 'cut' || kind === 'elementCut')) return null;
  const now = cutAgainst(protectionsOf(member, statusNames), element);
  if (now === 0) return null;
  if (now >= 100) return check('useless', '%已经减伤 100%，不会再少了');
  return now + amount > 100 ? check('partial', '%已经减伤 #%，加上这个超过 100%', now) : check('useful', '%已经减伤 #%，能加在一起', now);
}

/** 挡几次就没的，不是按回合算的。 @param {{id?: string, name: string, detail: string}} status */
const isCounted = (status) => /\d(?:回|次)(?!合)/.test(status.name) || readProtection(status)?.uses > 0;

/** 无敌、回避同时有两个，就撞在一起了。 @returns {Check|null} */
function checkClash({ kinds, text, turns }, own) {
  const same = isBlock(kinds) && own.find((status) => isBlock(kindsIn(status.name || status.detail)));
  if (!same) return null;
  const has = `%已经有「${same.name || kindLabel(kindsIn(same.detail)[0])}」，会撞在一起`;
  const areTimed = !isCounted(same) && (turns !== null || !isCounted({ name: text, detail: '' }));
  return areTimed ? check('useless', `${has}，白费一个`) : check('unsure', `${has}，先用掉哪个说不准`);
}

/* ---------- 状态 ---------- */

/** 最近这么多轮普攻全是三连，就当作三连率已经满了。 */
const ENOUGH_SWINGS = 6;
const alwaysTriples = ({ swings = [] }) => swings.length >= ENOUGH_SWINGS && swings.slice(-ENOUGH_SWINGS).every((count) => count >= 3);
const MULTI_ATTACK_RATES = new Set(['daUp', 'taUp', 'sureTa']);

/** 身上没有这种增益时，用不用得上。 @returns {Check} */
function checkNew({ kinds, turns }, { member, pos }, { moveOf, access }) {
  if (isGuard(kinds)) return check('useful', '这回合正用得上');
  if (kinds.length > 0 && kinds.every((kind) => MULTI_ATTACK_RATES.has(kind)) && alwaysTriples(member)) return check('useless', `%最近 ${ENOUGH_SWINGS} 轮普攻全是三连，再加也没用`);
  if (isForAttack(kinds) && access === 'shut') return check('wait', '敌人现在打不进去，等打得进去再开');
  if (isForAttack(kinds) && access === 'doubtful') return check('wait', '敌人身上有无敌或回避，先试一下打不打得进去');
  const move = turns === 1 ? moveOf(pos) : undefined;
  if (move && move.cas === 0 && isForCa(kinds)) return check('wait', '%这回合放不了奥义');
  if (move && move.attacks === 0 && isForNormal(kinds)) return check('wait', '%这回合不普攻');
  return check('useful', MISSING);
}

/**
 * 一个状态给一个人。
 * @param {import('./gifts.js').Gift} gift
 * @param {Giver} giver
 * @param {Target} target
 * @param {Situation} situation
 * @param {{state: object, statusNames: import('./status-names.js').StatusNames}} context
 * @returns {Check}
 */
export function checkStatus(gift, giver, target, situation, { state, statusNames }) {
  const { member } = target;
  const own = statusesOf(member, statusNames);
  const counted = checkLevel(gift, own) ?? checkAgain(gift, member);
  if (counted) return counted;

  const held = findHeld(gift, giver.id, member, own);
  if (held.status && gift.isStacking) return check('useful', `${held.mine ? '%叠了 # 次' : '%已经有了'}，再按还会往上加；上限多少游戏里没写`, held.mine?.times);
  if (held.mine) return checkOwn(held.mine, state.turn);
  if (isGuard(gift.kinds)) {
    if (!situation.needsGuard) return check('wait', '这回合没有要挡的，先留着');
    const foe = state.bosses.find(({ alive }) => alive);
    const guard = checkCut(gift, member, statusNames, foe?.element ?? 0) ?? checkClash(gift, own);
    if (guard) return guard;
  }
  return held.status ? checkOther(gift, held, giver, state) : checkNew(gift, target, situation);
}

/* ---------- 奥义槽和其他 ---------- */

/** 浪费这么几点不算溢出。 */
const TOLERANCE = 5;
/** @returns {Check} */
export function checkCharge({ amount }, { member, pos }, { moveOf }) {
  const gain = scaleCharge(amount, chargeRate(member));
  const room = member.chargeMax - member.charge;
  if (room <= 0) return moveOf(pos)?.cas > 0 ? check('wait', '%已经满了，放完奥义再按') : check('useless', '%已经满了');
  // 有的人涨得比写的多，只说装得下多少会看不懂。
  if (gain - room > TOLERANCE) return check('partial', gain === amount ? '%只装得下 #%' : `%能加 ${gain}%，只装得下 #%`, room);
  return check('useful', member.charge < member.caCost && member.charge + gain >= member.caCost ? '%加完就能放奥义' : FITS);
}

/** 下面这些不分人，合起来看一次。 */

function checkChain({ amount }, { chainGauge, chainLimit }) {
  if (chainGauge === null) return check('unsure', '现在攒了多少不知道');
  const room = chainLimit - chainGauge;
  if (room <= 0) return check('useless', `已经满 ${chainLimit}%，先放一次 FC`);
  return amount > room ? check('partial', `现在 ${chainGauge}%，只装得下 ${room}%`) : check('useful', FITS);
}

/** 掉了这么多血才值得专门回。 */
const WORTH_HEALING = 0.1;
function checkHeal(targets) {
  const hurt = targets.map(({ member: { name, hp, hpMax } }) => ({ name, ratio: hpMax > 0 ? hp / hpMax : 1, left: hpMax - hp })).sort((a, b) => a.ratio - b.ratio);
  const [worst] = hurt;
  if (worst.left <= 0) return check('useless', 'HP 都是满的');
  const text = `${targets.length > 1 ? `最少的是${worst.name}，` : ''}还有 ${Math.max(1, Math.floor(worst.ratio * 100))}%，少了 ${formatCount(worst.left)}`;
  return check(1 - worst.ratio >= WORTH_HEALING ? 'useful' : 'unsure', text);
}

function checkClear(targets) {
  const weakened = targets.filter(({ member }) => member.debuffs?.length > 0).map(({ member }) => member.name);
  return weakened.length > 0 ? check('useful', `${weakened.join('、')}身上有弱体`) : check('useless', '身上没有弱体');
}

function checkCooldowns(targets, giver, { skills }) {
  const cooling = skills.filter((skill) => skill.id !== giver.id && skill.recast > 0 && targets.some(({ member }) => member.index === skill.member));
  if (cooling.length === 0) return check('useless', '技能都好了，没有要缩短的');
  const names = cooling.slice(0, 2).map(({ name }) => `「${name}」`).join('');
  return check('useful', `${names}${cooling.length > 2 ? `等 ${cooling.length} 个技能` : ''}还在冷却`);
}

/** 只剩一回合的，有的技能不能延长，所以不算。 */
function checkExtend(targets, { turn }) {
  const lasting = targets.flatMap(({ member }) => Object.values(member.sources).flat()).filter((source) => turnsLeft(source, turn) > 1).length;
  return lasting > 0 ? check('useful', `现在有 ${lasting} 份强化能延长`) : check('unsure', '没有看到还剩两回合以上的强化');
}

/** @type {Record<string, (gift: import('./gifts.js').Gift, targets: Target[], giver: Giver, state: object) => Check>} */
export const SHARED_CHECKS = {
  chain: (gift, targets, giver, state) => checkChain(gift, state),
  heal: (gift, targets) => checkHeal(targets),
  clear: (gift, targets) => checkClear(targets),
  ready: (gift, targets, giver, state) => checkCooldowns(targets, giver, state),
  cool: (gift, targets, giver, state) => checkCooldowns(targets, giver, state),
  extend: (gift, targets, giver, state) => checkExtend(targets, state),
};
