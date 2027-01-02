/**
 * 增益技能现在该不该按。一样样地看要给的东西有没有用（buff-checks.js），合起来下结论。
 */
import { effectOf, isSkillReady, readySummons, skillKey, summonKey } from './battle-state.js';
import { checkCharge, checkStatus, FITS, MISSING, SHARED_CHECKS } from './buff-checks.js';
import { kindLabel } from './buff-kinds.js';
import { giftsOf } from './gifts.js';
import { personOf, skillPicture, summonPicture } from './pictures.js';
import { skillUserOf } from './skill-notes.js';
import { reaches } from './skill-parser.js';
import { statusesOf } from './status-names.js';

/** @typedef {import('./buff-checks.js').Worth} Worth @typedef {import('./buff-checks.js').Check} Check */

/* ---------- 我方打不中 ---------- */

const BLINDS = /暗闇|命中率(?:DOWN|低下|下降)|失明|\bblind|\baccuracy (?:down|lowered)/i;

/** 前排有人带着暗闇之类的弱体，攻击会打空。没有是空的。 @param {import('./advisor.js').Context} context */
export function warnOfBlindness({ state, statusNames = {} }) {
  const blinded = state.formation.map((index) => state.members[index]).filter((member) => member?.alive).flatMap((member) => {
    const status = statusesOf(member, statusNames).find(({ id, name }) => member.debuffs?.includes(id) && BLINDS.test(name));
    return status ? [{ member: member.name, status: status.name }] : [];
  });
  if (blinded.length === 0) return '';
  const names = [...new Set(blinded.map(({ status }) => `「${status}」`))].join('');
  return `${blinded.map(({ member }) => member).join('、')}身上有${names}，攻击会打空，先清掉再开攻击增益`;
}

/* ---------- 一样东西 ---------- */

const isFor = (gift, giver) => ({ member }) =>
  reaches(gift.reach, { isUser: member.index === giver.member, isLeader: member.index === 0 }) && (gift.element === 0 || member.element === gift.element);

/** 二连率、三连率一起加的，合起来叫连击率。 */
const joinRates = (kinds) => (kinds.includes('daUp') && kinds.includes('taUp') ? kinds.flatMap((kind) => (kind === 'daUp' ? 'multiUp' : kind === 'taUp' ? [] : kind)) : kinds);

const PLAIN_LABELS = { heal: '回复 HP', clear: '清弱体', ready: '技能立即可用' };
function labelOf({ type, amount, name, kinds, turns, text }) {
  switch (type) {
    case 'charge':
      return `奥义槽 +${amount}%`;
    case 'chain':
      return `FC 槽 +${amount}%`;
    case 'cool':
      return `冷却缩短 ${amount} 回合`;
    case 'extend':
      return `强化延长 ${amount} 回合`;
    case 'status': {
      const what = joinRates(kinds).map((kind) => (kind === 'again' && amount > 0 ? `一回合出手 ${amount} 次` : kindLabel(kind))).join('、');
      const label = name ? `「${name}」${what && `（${what}）`}` : what || text;
      return turns > 1 ? `${label} ${turns} 回合` : label;
    }
    default:
      return PLAIN_LABELS[type];
  }
}

/** 几个人合起来：大半用得上才算用得上。 @param {Check[]} checks @returns {Worth} */
function overall(checks) {
  const count = (worth) => checks.filter((item) => item.worth === worth).length;
  if (count('useful') > checks.length / 2) return 'useful';
  if (count('useful') + count('partial') > 0) return 'partial';
  return ['unsure', 'wait', 'useless'].find((worth) => count(worth) > 0);
}

const rangeOf = (amounts) => (new Set(amounts).size > 1 ? `${Math.min(...amounts)}～${Math.max(...amounts)}` : String(amounts[0]));

/** 说法一样的人写在一起，没有问题的不提。 @param {Check[]} checks @param {string[]} names */
function describe(checks, names) {
  const groups = new Map();
  checks.forEach(({ text, amount }, i) => {
    const { people, amounts } = groups.get(text) ?? { people: [], amounts: [] };
    groups.set(text, { people: [...people, names[i]], amounts: [...amounts, amount] });
  });
  groups.delete(FITS);
  if (groups.size === 1) groups.delete(MISSING);
  const whoOf = (people) => (people.length < names.length ? people.join('、') : names.length > 1 ? '全员' : '');
  return [...groups].map(([text, { people, amounts }]) => text.replace(/^%/, whoOf(people)).replace('#', rangeOf(amounts))).join('；');
}

/** 一样东西值不值得。 @returns {{label: string, worth: Worth, text: string}} */
function judge(gift, giver, front, situation, context) {
  const label = labelOf(gift);
  const targets = front.filter(isFor(gift, giver));
  if (targets.length === 0) return { label, worth: 'useless', text: '前排没有人用得上' };
  if (Object.hasOwn(SHARED_CHECKS, gift.type)) {
    const { worth, text } = SHARED_CHECKS[gift.type](gift, targets, giver, context.state);
    return { label, worth, text: text === FITS ? '' : text };
  }
  const checks = targets.map((target) => (gift.type === 'charge' ? checkCharge(gift, target, situation) : checkStatus(gift, giver, target, situation, context)));
  return { label, worth: overall(checks), text: describe(checks, targets.map(({ member }) => member.name)) };
}

/** 说法一样的写在一行。 */
function mergeLines(judged) {
  const lines = new Map();
  for (const { label, worth, text } of judged) {
    const key = `${worth}:${text}`;
    lines.set(key, { labels: [...(lines.get(key)?.labels ?? []), label], worth, text });
  }
  return [...lines.values()].map(({ labels, ...line }) => ({ label: labels.join('、'), ...line }));
}

/* ---------- 一个技能 ---------- */

/** 结论，也是排列的顺序：方案里有 / 推荐 / 部分溢出 / 说不准 / 先留着 / 溢出。 */
export const VERDICTS = ['planned', 'press', 'partial', 'unsure', 'wait', 'wasted'];

/** @param {Worth[]} worths */
function conclude(worths, { isPlanned, isKept }) {
  const has = (...wanted) => worths.some((worth) => wanted.includes(worth));
  if (isPlanned) return 'planned';
  if (isKept) return 'wait';
  if (has('useful')) return has('useless', 'partial') ? 'partial' : 'press';
  if (has('partial')) return 'partial';
  return has('unsure') ? 'unsure' : has('wait') ? 'wait' : 'wasted';
}

/** 增益白给了，也可能为了别的去按。 */
const describeRest = ({ hits, debuffs, dispels, extraAttack }) =>
  [hits > 0 && '伤害', debuffs > 0 && '弱体', dispels > 0 && '驱散', extraAttack && '追加普攻'].filter(Boolean).join('、');

/**
 * @typedef {object} BuffAdvice
 * @property {string} key
 * @property {'skill'|'summon'} type
 * @property {string} name
 * @property {string} actor  谁的技能
 * @property {import('./pictures.js').Picture|null} [face]
 * @property {import('./pictures.js').Picture|null} picture
 * @property {number} [iconType]
 * @property {number} [slot]
 * @property {'planned'|'press'|'partial'|'unsure'|'wait'|'wasted'} verdict
 * @property {{label: string, worth: Worth, text: string}[]} lines
 * @property {string} rest   增益以外还有什么
 * @property {string[]} tags 补充的话
 */

/**
 * 现在能用的、会给我方增益的技能和召唤石，该不该按。
 * @param {import('./advisor.js').Context} context
 * @param {import('./buff-checks.js').Situation & {planned: Set<string>, kept: Map<string, string>}} situation
 *   planned 是解预兆的方案里要用的行动；kept 是要留给后面哪个预兆的
 * @returns {BuffAdvice[]} 该按的在前面
 */
export function adviseBuffs({ state, statusNames = {}, preferences = {} }, situation) {
  const front = state.formation.flatMap((index, pos) => (state.members[index]?.alive ? [{ member: state.members[index], pos }] : []));

  const advise = (key, giver, parsed, effect) => {
    const gifts = parsed.gifts.filter(({ isSure }) => isSure);
    if (gifts.length === 0) return null;
    const judged = gifts.map((gift) => judge(gift, giver, front, situation, { state, statusNames }));
    const unread = parsed.unread.map((text) => ({ label: text, worth: 'unsure', text: '看不懂是什么效果' }));
    const lines = mergeLines([...judged, ...unread]);
    const isPlanned = situation.planned.has(key);
    const keptFor = !isPlanned && situation.kept.get(key);
    const isSaved = !isPlanned && preferences[giver.id] === 'avoid';
    return {
      key,
      name: giver.name,
      verdict: conclude(lines.map(({ worth }) => worth), { isPlanned, isKept: keptFor || isSaved }),
      lines,
      rest: describeRest(effect),
      tags: [keptFor && `后面的「${keptFor}」要靠它`, isSaved && '你设了「保留」'].filter(Boolean),
    };
  };

  const skills = state.skills.filter((skill) => isSkillReady(state, skill)).flatMap((skill) => {
    const member = state.members[skill.member];
    const user = skillUserOf(member, statusNames);
    const advice = advise(skillKey(skill), skill, giftsOf(skill, { user, element: member.element, names: statusNames }), effectOf(state, skill, statusNames));
    const { name: actor, picture: face } = personOf(member);
    return advice ? { type: 'skill', ...advice, actor, face, picture: skillPicture(skill.icon), iconType: skill.iconType, slot: skill.slot } : [];
  });
  const summons = readySummons(state).flatMap((summon) => {
    const byLeader = { ...summon, member: 0 };
    const advice = advise(summonKey(summon), byLeader, giftsOf({ text: summon.text, iconType: 1 }, { names: statusNames }), {});
    return advice ? { type: 'summon', ...advice, actor: summon.key === 'supporter' ? '支援召唤' : '召唤', picture: summonPicture(summon) } : [];
  });
  return [...skills, ...summons].sort((a, b) => VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict));
}
