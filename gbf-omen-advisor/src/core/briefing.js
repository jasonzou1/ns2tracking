/**
 * 简报：把攻略、取舍和伤害预估整理成面板上的文字。
 */
import { FATAL_CHAIN_KEY } from './battle-state.js';
import { conditionsOf, priorityKey } from './guide.js';
import { describeHurt, describeNeed, describeTrigger, formatCount } from './labels.js';
import { LEVELS } from './levels.js';
import { personOf, skillPicture, summonPicture } from './pictures.js';

const MAX_GROUPS = 4;
const MAX_WAIT = 15;

/* ---------- 重要程度 ---------- */

const LEVEL_SOURCES = {
  player: '你设定的',
  guide: '按攻略',
  danger: '现在的 HP 防御也扛不住',
  record: '按以前挨打的记录',
  comment: '按说明里写的伤害',
  effect: '附带的效果很麻烦',
  text: '说明里写着会直接倒下',
  default: '没有资料，先当作要解',
};

export const viewLevel = ({ priority, level, source }) => ({
  key: priority,
  value: level,
  label: LEVELS[level].label,
  reason: LEVEL_SOURCES[source],
  isManual: source === 'player',
});

/* ---------- 会受到多少伤害 ---------- */

const OUTCOME_LABELS = { safe: '扛得住', guard: '要防御', down: '会倒下', unknown: '不确定' };
const THREAT_BASIS = {
  record: '按以前没解掉时受到的伤害估计',
  fixed: '固定伤害，防御挡不住',
  estimate: '按敌人普攻的实际伤害 × 倍数估计',
};
const SHIELDED = '身上的无敌、回避、减伤已经算进去了；没认出来的状态没有算';

/** 一句话结论。 */
function summarizeThreat({ basis, picksSome, members }) {
  const names = (outcome) => members.filter((member) => member.outcome === outcome && !(outcome === 'guard' && member.guarding)).map(({ name }) => name).join('、');
  const [down, guard] = [names('down'), names('guard')];
  const whom = picksSome ? '（只打其中几个人）' : '';
  if (down) return `${down}${whom}防御也会倒下`;
  if (guard) return `${guard}${whom}要防御才扛得住`;
  if (basis === 'unknown') return '没有这一招的伤害资料，挨过一次就会记下来';
  if (basis === 'unmeasured') return '还没挨过敌人的普攻，换算不出具体伤害';
  const most = Math.max(...members.map(({ worst }) => worst));
  return most > 0 ? `都扛得住，最多受到 ${formatCount(most)}` : '身上的状态能全部挡掉，不会受到伤害';
}

/** @param {import('./incoming.js').Threat} threat @param {object} state */
export function viewThreat(threat, state) {
  const { basis, members, outcome } = threat;
  const isShielded = members.some(({ shields }) => shields.length > 0);
  if (members.length === 0 || (!isShielded && members.every(({ worst }) => worst === 0))) return null;
  // 差得不多就不写范围。
  const range = ({ expected, worst }) =>
    worst > expected * 1.05 ? `${formatCount(expected)}～${formatCount(worst)}` : formatCount(expected);
  return {
    outcome,
    summary: summarizeThreat(threat),
    basis: [THREAT_BASIS[basis], isShielded && SHIELDED].filter(Boolean).join('。'),
    members: members.filter(({ expected }) => expected !== null).map((member) => ({
      ...personOf(state.members[member.index]),
      shields: member.shields,
      hp: formatCount(member.hp),
      damage: range(member),
      guarded: formatCount(member.guarded),
      outcome: member.outcome === 'guard' && member.guarding ? 'safe' : member.outcome,
      label: member.outcome === 'guard' && member.guarding ? '已防御' : OUTCOME_LABELS[member.outcome],
    })),
  };
}

/* ---------- 敌人照常攻击时的危险 ---------- */

/** 倒下的机会不到这么多就不提，超过那么多就当作一定会。 */
const WORTH_A_WARNING = 0.1;
const ALMOST_SURE = 0.95;

const describeChance = ({ name, chance }) => (chance >= ALMOST_SURE ? `${name}几乎一定会倒下` : `${name}有 ${Math.round(chance * 100)}% 的机会倒下`);

/**
 * 没有预兆、或者预兆解掉之后，敌人照常普攻，谁有危险。
 * @param {import('./incoming.js').NormalThreat|null} threat
 */
export function viewDanger(threat) {
  const members = (threat?.members ?? []).filter(({ chance }) => chance >= WORTH_A_WARNING).sort((a, b) => b.chance - a.chance);
  if (members.length === 0) return null;
  const { hits, isAll, sureHit } = threat;
  const [{ perHit, end }] = members;
  return {
    summary: `敌人照常攻击时，${members.map(describeChance).join('，')}`,
    basis: [
      `按敌人上次的打法估计：${isAll ? `打全体 ${hits} 轮，每轮` : `一共打 ${hits} 下、随机打人，每下`}约 ${formatCount(perHit)}`,
      end > 0 && `回合结束时还会固定掉 ${formatCount(end)}`,
      sureHit && '带着完全回避也照样挨打',
    ]
      .filter(Boolean)
      .join('；'),
  };
}

/* ---------- 接下来的预兆 ---------- */

/** 几组条件里会随机来一组时，用「或」连起来。 */
const describeVariants = (variants) => variants.map((conditions) => conditions.map(describeNeed).join(' + ')).join(' 或 ');

/** 按回合数触发的算得准，按 HP 和 CT 的只能估计；太远的估了也没意义。 */
export function describeWait({ turns, trigger }) {
  if (turns === 1) return '下回合';
  if (turns > MAX_WAIT) return '还早';
  return trigger.type === 'every' || trigger.type === 'turn' ? `${turns} 回合后` : `约 ${turns} 回合后`;
}

function describeMoment({ trigger }, omens) {
  // 只有自己记录的预兆，触发点是按出现时的 HP 猜的。
  const isRecorded = omens.every(({ guide }) => !guide) && trigger.type === 'hp';
  return isRecorded ? `上次在 HP ${omens[0].entry.hpPercent}% 时出现` : describeTrigger(trigger);
}

const READINESS = {
  unknown: '条件还没认出来',
  unmeasured: '还缺你队伍的实战数据，打过一两回合再看解不解得掉',
  impossible: '按现在的情况，到时候估计解不掉',
  partial: '条件是随机的，有的到时候可能解不掉',
};

/** 到时候怎么应对。 */
function describeReadiness({ verdict, threat, keep, needsCharge }) {
  if (verdict === 'uncancellable') {
    if (threat.isKill) return '';
    return { down: '现在的 HP 扛不住，过之前先回血或准备伤害无效', guard: '有人要防御才扛得住' }[threat.outcome] ?? '';
  }
  return READINESS[verdict] ?? (verdict === 'ready' && keep.length === 0 && !needsCharge ? '不用特意留技能' : '');
}

/** 要留的行动：叫什么、谁的、图标。 */
function viewKeep(state, { key, pos, item }) {
  if (key === FATAL_CHAIN_KEY) return { text: 'FC' };
  if (pos === null) return { text: `召唤「${item.name}」`, picture: summonPicture(item) };
  const { name, picture: face } = personOf(state.members[item.member]);
  return { text: `${name}「${item.name}」`, face, picture: skillPicture(item.icon) };
}

function viewUpcomingOmen(state, omen, using) {
  const { guide, entry, variants, verdict, keep, needsCharge, hurt } = omen;
  const view = (candidates) => candidates.map((candidate) => viewKeep(state, candidate));
  return {
    names: [{ name: guide?.zh ?? entry.name, original: guide ? (entry?.name ?? guide.names[0]) : '' }],
    level: verdict === 'uncancellable' ? null : viewLevel(omen),
    needs: verdict === 'uncancellable' ? '不能解除' : describeVariants(variants.map(conditionsOf)) || entry.texts.join(' / '),
    hurt: hurt.map(describeHurt),
    record: entry && entry.cancelled + entry.fired > 0 ? { cancelled: entry.cancelled, fired: entry.fired } : null,
    readiness: describeReadiness(omen),
    keep: [...view(keep.filter(({ key }) => !using.has(key))), ...(needsCharge ? [{ text: '奥义槽' }] : [])],
    spent: view(keep.filter(({ key }) => using.has(key))).map(({ text }) => text),
  };
}

/** 只有名字不同的（同一招的不同形态）合成一条。 */
function mergeAlike(omens) {
  const merged = new Map();
  for (const { names, ...omen } of omens) {
    const key = JSON.stringify(omen, (field, value) => (field === 'key' ? undefined : value));
    const twin = merged.get(key);
    if (twin) twin.names.push(...names);
    else merged.set(key, { names, ...omen });
  }
  return [...merged.values()];
}

/** 只列最近的几个，但下一条 HP 线一定列出来，好决定这回合要不要收着打。 */
function pickSoonest(ahead) {
  const soonest = ahead.slice(0, MAX_GROUPS);
  const isHpLine = ({ trigger }) => trigger.type === 'hp';
  const nextLine = soonest.some(isHpLine) ? null : ahead.find(isHpLine);
  return nextLine ? [...soonest, nextLine] : soonest;
}

/**
 * @param {ReturnType<import('./strategy.js').planAhead>} ahead
 * @param {Set<string>} using 这回合的方案要用掉的行动，不能再说留着
 */
export function viewUpcoming(state, ahead, using) {
  return pickSoonest(ahead).map((group) => ({
    wait: describeWait(group),
    trigger: describeMoment(group, group.omens),
    boss: state.bosses.length > 1 ? state.bosses[group.pos].name : '',
    omens: mergeAlike(group.omens.map((omen) => viewUpcomingOmen(state, omen, using))),
  }));
}

/* ---------- 攻略 ---------- */

/** 这个敌人的全部技能，中文对照，可以提前改取舍。 */
export function viewGuide({ priorities }, { guide, sameDifficulty }) {
  return {
    name: guide.zh,
    note: sameDifficulty ? '' : '敌人的总 HP 和攻略记录的不一样，可能是另一个难度，下面的触发时机和数值只供参考。',
    tips: guide.tips,
    omens: guide.omens.map((omen) => {
      const key = priorityKey(omen, {});
      const chosen = Object.hasOwn(priorities, key) ? priorities[key] : null;
      return {
        name: omen.zh,
        original: omen.names[0],
        trigger: omen.when.map(describeTrigger).join('，'),
        needs: omen.variants.length > 0 ? describeVariants(omen.variants) : guide.legacy ? '没有预兆' : '不能解除',
        level: omen.level ? viewLevel({ priority: key, level: chosen ?? omen.level, source: chosen ? 'player' : 'guide' }) : null,
        hurt: omen.hurt.map(describeHurt),
        effect: omen.effect,
        why: omen.why,
      };
    }),
  };
}
