/**
 * 战斗状态：把游戏接口的返回值整理成扩展自己的数据结构，并随每次行动更新。
 * 状态是纯 JSON，会存进 `chrome.storage.session`，后台休眠后也能接着用。
 */
import { addContribution, createContribution, skillUseOf } from './contribution.js';
import { rawDamage } from './incoming.js';
import { LEADER_NAME } from './party.js';
import { isMissed, nestedHits, tallyScenario, toEntries, toList } from './scenario.js';
import { parseSkill, reaches } from './skill-parser.js';
import { namedStatuses } from './status-names.js';
import { normalizeText } from './text.js';

/** 接口名 → 行动种类。 */
export const ACTIONS = {
  normal_attack_result: 'attack',
  ability_result: 'ability',
  summon_result: 'summon',
  fatal_chain_result: 'fatalChain',
  group_gauge_action_result: 'other',
  temporary_item_result: 'other',
  event_temporary_item_result: 'other',
  arcarum_temporary_item_result: 'other',
  user_recovery: 'other',
};

/** FC 槽攒到 100 就能放（上限可能是 200）。 */
const FATAL_CHAIN_GAUGE = 100;

/** 表示战斗已经结束的指令：打赢了、别人先打完了、时间到。 */
const BATTLE_OVER = new Set(['win', 'finished', 'time_up']);

/** 可能发生在后备角色身上的指令，用队伍下标 `index` 而不是前排位置 `pos` 指定角色。 */
const COMMANDS_BY_INDEX = new Set(['die_back', 'resurrection', 'resurrection_back']);

/** 奥义槽每回合大约涨多少，推算之后的局面时用。 */
const CHARGE_PER_TURN = 20;
/** 普攻伤害、掉血速度都只看最近几次。 */
const RECENT_NORMAL_HITS = 3;
const RECENT_TURNS = 6;

/** FC 没有技能编号，学习时借用这个。 */
export const FATAL_CHAIN_ID = 'fatal-chain';

/** 「再攻击」：一回合出手好几次。编号都一样，几次要看获得时跳出来的文字，没看到就按 2 次。 */
const MULTI_ATTACK = '6107';
const MULTI_ATTACK_WORDS = [
  { count: 2, words: /再攻撃|再攻击|[二两2]回攻撃|\bdouble strike\b/i },
  { count: 3, words: /[三3]回攻撃|\btriple strike\b/i },
  { count: 4, words: /[四4]回攻撃|\bquadruple strike\b/i },
];

/** 服务器的布尔值有 true、1、"1" 几种写法。 */
const flag = (value) => value === true || Number(value) > 0;
/** 数字常以字符串形式给出；空字符串表示没有值，不能当成 0（用过的支援石 CD 就是空的）。 */
const number = (value, fallback = 0) => {
  const parsed = value === '' ? NaN : Number(value ?? NaN);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** 名字可能是一个字符串，也可能日英各一份。 */
function namesOf(name) {
  const all = typeof name === 'string' ? [name] : [name?.ja, name?.en];
  return [...new Set(all.map(normalizeText).filter(Boolean))];
}

const localizedName = (name) => namesOf(name)[0] ?? '';

/**
 * 接口里的 CT 是倒着数的：`recastmax` 是刚放完特殊技时的数，每回合减 1，减到 1 就满了，这回合会放特殊技。
 * 换成游戏画面上的样子：`ctMax` 一共几格，`ct` 亮了几格。没有 CT 的敌人 `ctMax` 是 null。
 */
function readCt(recast, recastMax) {
  const slots = number(recastMax) - 1;
  if (slots < 0) return { ct: 0, ctMax: null };
  return { ct: Math.min(slots, Math.max(0, slots + 1 - number(recast, slots + 1))), ctMax: slots };
}

function readBoss(raw, pos) {
  return {
    pos,
    enemyId: String(raw.enemy_id ?? raw.cjs ?? ''),
    name: localizedName(raw.name),
    names: namesOf(raw.name),
    /** 立绘可能用的编号。 */
    images: [raw.cjs, raw.enemy_id].map((value) => String(value ?? '').replace(/^enemy_/, '')).filter(Boolean),
    element: number(raw.attr),
    hp: number(raw.hp),
    hpMax: number(raw.hpmax),
    ...readCt(raw.recast, raw.recastmax),
    alive: flag(raw.alive ?? 1),
    statuses: readStatuses(raw.condition),
    /** 状态编号 → 上状态时跳出来的名字，这场战斗里见过的。 */
    labels: {},
  };
}

function readMember(raw, index) {
  return {
    index,
    pid: String(raw.pid ?? raw.cjs ?? index),
    /** 现在这身打扮的立绘编号，换了皮肤时和 pid 不一样。 */
    image: String(raw.pid_image ?? ''),
    // 主角的名字是玩家自己的昵称，不记。
    name: (flag(raw.leader) ? LEADER_NAME : localizedName(raw.name)) || `角色 ${index + 1}`,
    alive: flag(raw.alive ?? 1),
    hp: number(raw.hp),
    hpMax: number(raw.hpmax),
    element: number(raw.attr),
    /** 最近几次被敌人普攻打中的伤害，减伤之前的；防御时挨的不算。 */
    normalHits: [],
    charge: number(raw.recast),
    chargeMax: number(raw.recastmax, 100),
    caCost: number(raw.special_skill_recast, 100),
    caAllowed: flag(raw.special_skill_activate_flag ?? 1),
    guarding: flag(raw.is_guard_status),
    canGuard: raw.is_guard_unavailable !== undefined && !flag(raw.is_guard_unavailable),
    ...readSeals(raw.condition),
    statuses: readStatuses(raw.condition),
    labels: {},
    sureTaTurn: null,
    /** 这回合要出手几次，平时是 1。 */
    attackCount: 1,
  };
}

/** 角色身上的封印：技能（按槽位）、奥义、召唤。 */
function readSeals(condition) {
  return {
    sealedSlots: toEntries(condition?.ability_available_list)
      .filter(([, available]) => available === false)
      .map(([slot]) => slot),
    caSealed: flag(condition?.seal_flag),
    summonSealed: condition?.summon_available_flag === false,
  };
}

/** 身上全部增减益的编号，例如 `1234`、`1234_3`（后面是层数）。只用来比较两次的局面像不像，不去理解含义。 */
const readStatuses = (condition) =>
  [...toList(condition?.buff), ...toList(condition?.debuff)].flatMap((item) => (item?.status ? [String(item.status)] : []));

function readSkills(rawAbility) {
  return toList(rawAbility).flatMap((character) =>
    toEntries(character?.list).flatMap(([slot, variants]) => {
      const raw = toList(variants)[0];
      if (!raw?.['ability-id']) return [];
      return {
        id: String(raw['ability-id']),
        member: number(character.pos),
        slot,
        name: normalizeText(raw['ability-name']),
        text: String(raw['text-data'] ?? ''),
        iconType: number(raw['icon-type']),
        /** 图标的编号，写在样式名里。 */
        icon: /\bico-ability(\w+)/.exec(raw.class)?.[1] ?? '',
        recast: number(raw['ability-recast']),
        // 字段名里的拼写错误是游戏自己的。
        recastMax: number(raw['recaset-default']),
        /** 有的技能要攒够层数之类才能用，不够时这里是 false。 */
        isUnlocked: raw.requirement_result_flag !== false,
      };
    }),
  );
}

/** `recast` 为 null 表示已经不能再用（例如支援石用过了）；`recastMax` 是用过之后要等几回合，不能再次召唤的是 null。 */
function readSummon(raw, key) {
  return {
    key,
    id: String(raw.id),
    image: String(raw.image_id ?? ''),
    name: localizedName(raw.name),
    element: number(raw.attribute),
    text: String(raw.comment ?? ''),
    recast: number(raw.recast, null),
    recastMax: flag(raw.special_once_flag) ? null : number(raw.require, number(raw.start_recast, null)),
  };
}

/** 这场战斗的敌人。 @param {object} response 进入战斗时的 */
export const readBosses = (response) => toList(response.boss?.param).map(readBoss);

/** 带进战斗的召唤石，最后一个是好友的。 @param {object} response 进入战斗时的 */
export function readSummons(response) {
  const own = toList(response.summon).map((raw, index) => (raw?.id ? readSummon(raw, String(index + 1)) : null));
  const support = response.supporter?.id ? readSummon(response.supporter, 'supporter') : null;
  return [...own, support].filter(Boolean);
}

function readOmens(rawList) {
  return toList(rawList).map((raw) => ({
    pos: number(raw.pos),
    name: normalizeText(raw.special_skill_name),
    type: String(raw.special_skill_type ?? ''),
    comment: normalizeText(raw.special_skill_comment),
    isCtMax: flag(raw.is_ct_max),
    targets: flag(raw.is_target_all) ? 'all' : toList(raw.target_character_pos).map(Number),
    texts: toList(raw.interrupt_display_text).map(String).filter(normalizeText),
  }));
}

const sameOmen = (a, b) => a.pos === b.pos && a.type === b.type && a.name === b.name;
const newOmens = (current, previous) => current.filter((omen) => !previous.some((known) => sameOmen(known, omen)));

/** 新出现的预兆从零开始累计；还在的预兆沿用之前的累计。 */
function continueOmens(current, previous, turn) {
  return current.map((omen) => {
    const known = previous.find((candidate) => sameOmen(candidate, omen));
    return {
      ...omen,
      shownAt: known?.shownAt ?? turn,
      firstTexts: known?.firstTexts ?? omen.texts,
      sinceShown: known?.sinceShown ?? createContribution(),
      thisTurn: known?.thisTurn ?? createContribution(),
    };
  });
}

function startBattle(previous, response) {
  const raidId = String(response.raid_id ?? '');
  const turn = number(response.turn, 1);
  const indicated = toList(response.special_skill_indicate);
  const omens = readOmens(indicated.length > 0 ? indicated : response.status?.special_skill_indicate);
  const earlier = previous?.raidId === raidId ? previous : null;
  // 同一回合内刷新页面，之前累计的进度仍然有效。
  const sameTurn = earlier?.turn === turn ? earlier : null;
  const known = sameTurn?.omens ?? [];

  const state = {
    raidId,
    turn,
    ended: false,
    bosses: readBosses(response),
    members: toList(response.player?.param).map(readMember),
    formation: toList(response.formation).map(Number),
    skills: readSkills(response.ability),
    summons: readSummons(response),
    summonEnabled: flag(response.summon_enable ?? 1),
    summonDisabled: flag(response.summon_disable_type),
    caLocked: flag(response.special_skill_flag),
    chainGauge: number(response.chain_burst_gauge, null),
    omens: continueOmens(omens, known, turn),
    /** 最近一次行动中结束的预兆，给玩家一个反馈。 */
    resolved: { turn: 0, omens: [] },
    /** 这回合里已经解除的预兆，推算连续出现的下一个时要用。 */
    clearedThisTurn: sameTurn?.clearedThisTurn ?? [],
    /** 这场战斗里解除过的预兆的名字。 */
    cleared: earlier?.cleared ?? [],
    /** 最近几回合开始时各个敌人的 HP 百分比，用来估计掉血速度。 */
    trail: earlier?.trail ?? [],
  };
  state.members.forEach((member, i) => {
    const known = earlier?.members[i];
    member.normalHits = known?.normalHits ?? [];
    member.attackCount = known?.attackCount ?? 1;
    member.labels = known?.labels ?? {};
  });
  state.bosses.forEach((boss, i) => (boss.labels = earlier?.bosses[i]?.labels ?? {}));
  settleAttackCounts(state);
  extendTrail(state);
  return { state, outcome: null, appeared: newOmens(state.omens, known) };
}

/** HP 百分比。舍掉浮点误差，免得正好 55% 时算成 55.00000000000001%。 */
export const hpRatio = ({ hp, hpMax }) => (hpMax > 0 ? Math.round((hp / hpMax) * 1e6) / 1e4 : 0);

function extendTrail(state) {
  const hp = state.bosses.map(hpRatio);
  state.trail = [...state.trail.filter(({ turn }) => turn < state.turn), { turn: state.turn, hp }].slice(-RECENT_TURNS);
}

/** 按回放逐条更新敌人和我方的数值，返回本次行动中预兆的结局。`fired` 的值是各角色受到的伤害。 */
function applyScenario(state, scenario, names) {
  const cancelled = new Set();
  const fired = new Map();
  /** 正在结算的特殊技造成的伤害，以队伍下标为键。 */
  let taken = null;
  for (const entry of scenario) {
    const pos = Number(entry.pos);
    if (entry.cmd === 'special_skill_interrupt') cancelled.add(pos);
    if (entry.cmd === 'super') {
      taken = fired.get(pos) ?? new Map();
      fired.set(pos, taken);
    }
    if (entry.cmd === 'attack' || entry.cmd === 'turn') taken = null;
    if (BATTLE_OVER.has(entry.cmd)) state.ended = true;
    if (entry.cmd === 'message') readMessages(state, entry.data);
    if (entry.cmd === 'chain_burst_gauge') state.chainGauge = number(entry.value, state.chainGauge);
    // `replace`：后备角色顶上来。
    if (entry.cmd === 'replace') state.formation[pos] = Number(entry.npc);
    applyHits(state.bosses, entry);
    applyHitsOnParty(state, entry, taken, names);
    if (entry.to === 'boss' || entry.cmd === 'boss_gauge') {
      if (state.bosses[pos]) applyToBoss(state.bosses[pos], entry);
    } else if (entry.to === 'player' || entry.to === undefined) {
      const member = state.members[COMMANDS_BY_INDEX.has(entry.cmd) ? entry.index : state.formation[pos]];
      if (member) applyToMember(member, entry);
    }
  }
  return { cancelled, fired };
}

/** 上状态时跳出来的提示：记下名字；「再攻撃」「三回攻撃」还要记下这个人要出手几次。 */
function readMessages(state, data) {
  for (const [pos, messages] of toEntries(data?.boss)) {
    for (const { id, name } of state.bosses[pos] ? namedStatuses(messages) : []) state.bosses[pos].labels[id] = name;
  }
  for (const [pos, messages] of toEntries(data?.player)) {
    const member = state.members[state.formation[pos]];
    for (const { id, name } of member ? namedStatuses(messages) : []) {
      member.labels[id] = name;
      const found = MULTI_ATTACK_WORDS.find(({ words }) => words.test(name));
      if (found) member.attackCount = found.count;
    }
  }
}

/** 状态没了就恢复成 1 次；有状态却没看到提示（例如刷新过页面），当作 2 次。 */
function settleAttackCounts({ members }) {
  for (const member of members) {
    const isMulti = member.statuses.some((status) => status.split('_')[0] === MULTI_ATTACK);
    member.attackCount = isMulti ? Math.max(2, member.attackCount) : 1;
  }
}

/** 打在敌人身上的每一下都带着结算后的 HP。 */
function applyHits(bosses, entry) {
  for (const hit of hitsOnBosses(entry)) {
    const boss = bosses[Number(hit?.pos ?? 0)];
    if (boss) boss.hp = number(hit?.hp, boss.hp);
  }
}

/** 打在我方身上的伤害：更新 HP，并记下普攻和特殊技各打了多少。 */
function applyHitsOnParty(state, entry, taken, names) {
  const memberAt = (hit) => state.members[state.formation[Number(hit?.pos)]];
  const landed = hitsOnParty(entry).filter((hit) => memberAt(hit) && !isMissed(hit));
  for (const hit of landed) memberAt(hit).hp = number(hit.hp, memberAt(hit).hp);

  /** 减伤之前的伤害；看不出来的、防御时挨的都不要。0 是伤害无效，也不能说明敌人打多少。 */
  const rawOf = (hit) => {
    const member = memberAt(hit);
    const value = number(hit.value);
    const element = number(hit.attr ?? hit.color, state.bosses[Number(entry.pos)]?.element ?? 0);
    return member.guarding || value <= 0 ? null : rawDamage(member, value, element, names);
  };
  if (entry.cmd === 'attack' && entry.from === 'boss') {
    const swings = toList(entry.damage).map((hits) => toList(hits).filter((hit) => landed.includes(hit)));
    rememberNormalHits(swings, memberAt, rawOf);
  }
  if (!taken || entry.cmd === 'heal') return;
  for (const hit of landed) {
    const raw = rawOf(hit);
    if (raw !== null) taken.set(memberAt(hit).index, (taken.get(memberAt(hit).index) ?? 0) + Math.round(raw));
  }
}

/** 同一击里打中同一个人的几下算在一起，那才是「1 倍」的伤害。 */
function rememberNormalHits(swings, memberAt, rawOf) {
  for (const swing of swings) {
    const sums = new Map();
    for (const hit of swing) {
      const raw = rawOf(hit);
      if (raw !== null) sums.set(memberAt(hit), (sums.get(memberAt(hit)) ?? 0) + raw);
    }
    for (const [member, sum] of sums) member.normalHits = [...member.normalHits, Math.round(sum)].slice(-RECENT_NORMAL_HITS);
  }
}

function hitsOnParty(entry) {
  switch (entry.cmd) {
    case 'attack':
      return entry.from === 'boss' ? toList(entry.damage).flatMap(toList) : [];
    case 'super':
      return nestedHits(entry);
    case 'damage':
    case 'loop_damage':
    case 'heal':
      return entry.to === 'player' ? toList(entry.list).flat() : [];
    default:
      return [];
  }
}

function hitsOnBosses(entry) {
  switch (entry.cmd) {
    case 'attack':
      return entry.from === 'player' ? toList(entry.damage).flatMap(toList) : [];
    case 'damage':
    case 'loop_damage':
    case 'heal':
      return entry.to === 'boss' ? toList(entry.list).flat() : [];
    case 'special':
    case 'special_npc':
    case 'summon':
      return nestedHits(entry);
    default:
      return [];
  }
}

function applyToBoss(boss, entry) {
  switch (entry.cmd) {
    case 'recast':
      Object.assign(boss, readCt(entry.value, entry.max ?? boss.ctMax + 1));
      break;
    case 'boss_gauge':
      // 变换形态时名字也会跟着换。
      if (namesOf(entry.name).length > 0) Object.assign(boss, { name: localizedName(entry.name), names: namesOf(entry.name) });
      boss.hp = number(entry.hp, boss.hp);
      boss.hpMax = number(entry.hpmax, boss.hpMax);
      if (entry.recast !== undefined) Object.assign(boss, readCt(entry.recast, entry.recastmax ?? boss.ctMax + 1));
      break;
    case 'condition':
      boss.statuses = readStatuses(entry.condition);
      break;
    case 'die':
      boss.alive = false;
      boss.hp = 0;
      break;
    case 'resurrection':
      boss.alive = true;
      boss.hpMax = number(entry.hpmax, boss.hpMax);
      boss.hp = number(entry.hp, boss.hpMax);
      break;
  }
}

function applyToMember(member, entry) {
  switch (entry.cmd) {
    case 'recast':
      member.charge = number(entry.value, member.charge);
      break;
    case 'hp':
      member.hp = number(entry.value, member.hp);
      member.hpMax = number(entry.max, member.hpMax);
      break;
    case 'condition':
      Object.assign(member, readSeals(entry.condition), { statuses: readStatuses(entry.condition) });
      break;
    case 'special_change':
      member.caCost = number(entry.special_skill_recast, member.caCost);
      break;
    case 'die':
    case 'die_back':
      member.alive = false;
      member.hp = 0;
      break;
    case 'resurrection':
    case 'resurrection_back':
      member.alive = true;
      member.hpMax = number(entry.hpmax, member.hpMax);
      member.hp = number(entry.hp, member.hpMax);
      break;
  }
}

function applyStatus(state, status) {
  if (status.formation) state.formation = toList(status.formation).map(Number);
  if (status.ability) state.skills = readSkills(status.ability);
  for (const [index, raw] of toEntries(status.summon)) {
    const summon = state.summons.find(({ key }) => key === String(index + 1));
    if (summon && raw?.recast !== undefined) summon.recast = number(raw.recast, null);
  }
  const support = state.summons.find(({ key }) => key === 'supporter');
  if (support && status.supporter) support.recast = number(status.supporter.recast, null);
  if (status.summon_enable !== undefined) state.summonEnabled = flag(status.summon_enable);
  state.summonDisabled = flag(status.summon_disable_type);
  for (const raw of toList(status.is_guard_status)) {
    const member = state.members[state.formation[Number(raw.pos)]];
    if (member) Object.assign(member, readGuard(raw));
  }
  for (const raw of toList(status.special_skill_activate)) {
    const member = state.members[state.formation[Number(raw.pos)]];
    if (member) member.caAllowed = flag(raw.special_skill_activate_flag);
  }
  state.chainGauge = number(status.chain_burst_gauge, state.chainGauge);
}

function readGuard(raw) {
  return { guarding: flag(raw.is_guard_status), canGuard: !flag(raw.is_guard_unavailable) };
}

/* ---------- 现在能用什么 ---------- */

export function isSkillReady(state, skill) {
  const member = state.members[skill.member];
  const isFree = skill.recast === 0 && skill.isUnlocked;
  return Boolean(member?.alive && state.formation.includes(skill.member) && isFree && !member.sealedSlots.includes(skill.slot));
}

/** 召唤由主角发动：主角必须在前排、活着、没被封印，而且每回合只能一次。 */
export function readySummons(state) {
  const leader = state.members[0];
  const available =
    state.summonEnabled && !state.summonDisabled && leader?.alive && !leader.summonSealed && state.formation.includes(0);
  return available ? state.summons.filter(({ recast }) => recast === 0) : [];
}

export function isFatalChainReady(state) {
  return state.chainGauge >= FATAL_CHAIN_GAUGE;
}

/** 每个行动的固定标识：`skill:编号`、`summon:编号`、`fatalChain`。 */
export const skillKey = ({ id }) => `skill:${id}`;
export const summonKey = ({ key }) => `summon:${key}`;
export const FATAL_CHAIN_KEY = 'fatalChain';

/** 标识对应的行动现在能不能用。 */
export function isReady(state, key) {
  if (key === FATAL_CHAIN_KEY) return isFatalChainReady(state);
  return (
    state.skills.some((skill) => skillKey(skill) === key && isSkillReady(state, skill)) ||
    readySummons(state).some((summon) => summonKey(summon) === key)
  );
}

/**
 * 推算若干回合之后的局面，用来判断哪些技能要提前留着。
 * @param {object} state
 * @param {number} turns
 * @param {{spent?: Map<string, number>, releaseNow?: boolean}} [plans]
 *   spent 是在那之前会用掉的行动，值是几回合后用（0 表示现在）；releaseNow 表示这回合就把奥义都放掉
 */
export function projectState(state, turns, { spent = new Map(), releaseNow = false } = {}) {
  const coolDown = (keyOf) => (item) => {
    const usedAt = spent.get(keyOf(item));
    // 支援石用过就没了，它没有自己的 CD。
    const [recast, elapsed] = usedAt === undefined ? [item.recast, turns] : [item.recastMax, turns - usedAt];
    return { ...item, recast: recast === null ? null : Math.max(0, recast - elapsed) };
  };
  return {
    ...state,
    turn: state.turn + turns,
    skills: state.skills.map(coolDown(skillKey)),
    summons: state.summons.map(coolDown(summonKey)),
    summonEnabled: true,
    chainGauge: spent.has(FATAL_CHAIN_KEY) ? state.chainGauge - FATAL_CHAIN_GAUGE : state.chainGauge,
    members: state.members.map((member) => {
      const charge = releaseNow && member.charge >= member.caCost ? 0 : member.charge;
      // 「再攻击」基本只有一回合。
      return { ...member, guarding: false, attackCount: 1, charge: Math.min(member.chargeMax, charge + CHARGE_PER_TURN * turns) };
    }),
  };
}

/* ---------- 行动结果 ---------- */

/** 这次行动用的是哪个技能 / 召唤石，在状态更新之前查出来。 */
function findUsed(state, action, request) {
  if (action === 'ability') {
    const id = String(request?.ability_id ?? '');
    const skill = state.skills.find((candidate) => candidate.id === id);
    return skill ? { type: 'skill', id, iconType: skill.iconType, recastMax: skill.recastMax, member: skill.member, text: skill.text } : null;
  }
  if (action === 'summon') {
    const summon = state.summons.find(({ key }) => key === String(request?.summon_id ?? ''));
    return summon ? { type: 'summon', id: summon.id } : null;
  }
  if (action === 'fatalChain') return { type: 'skill', id: FATAL_CHAIN_ID, recastMax: 0 };
  return null;
}

/** 接口不会直接说谁有「必定三连击」，用过相应技能的回合自己记一下。 */
function rememberSureTa(state, used) {
  const reach = used?.text ? parseSkill(used.text, used.iconType).ta : null;
  for (const index of state.formation) {
    const isFor = reaches(reach, { isUser: index === used?.member, isLeader: index === 0 });
    if (isFor && state.members[index]) state.members[index].sureTaTurn = state.turn;
  }
}

function countAction(total, action, used) {
  if (action === 'summon') total.shared.summon += 1;
  if (action === 'fatalChain') total.shared.fatalChain += 1;
  // 没有 CD 的技能据玩家反馈不计入「使用技能」条件，这里也不算。
  if (used?.type === 'skill' && used.recastMax > 0) {
    addContribution(total.shared, createContribution({ skillUse: skillUseOf(used.iconType) }));
  }
}

function applyResult(previous, action, request, response, names) {
  const state = structuredClone(previous);
  const used = findUsed(state, action, request);
  if (request?.lock !== undefined) state.caLocked = flag(request.lock);

  const scenario = toList(response.scenario);
  // 出手时战斗已经被别人打完，或者服务器没接受这次操作：什么都没发生，不能当成「打出 0」。
  const isExecuted = scenario.length > 0 && !scenario.some(({ cmd }) => cmd === 'finished');
  const status = response.status ?? {};
  const tally = tallyScenario(scenario, action);
  if (isExecuted) countAction(tally.total, action, used);

  const { cancelled, fired } = applyScenario(state, scenario, names);
  settleAttackCounts(state);
  rememberSureTa(state, used);
  applyStatus(state, status);
  state.turn = number(status.turn, state.turn);

  const isNewTurn = state.turn !== previous.turn;
  if (isNewTurn) extendTrail(state);
  const isResolved = ({ pos }) => cancelled.has(pos) || fired.has(pos);
  const pending = state.omens
    .filter((omen) => !isResolved(omen))
    .map((omen) => {
      const dealt = tally.total.toward(omen.pos);
      return {
        ...omen,
        sinceShown: addContribution(omen.sinceShown, dealt),
        thisTurn: isNewTurn ? createContribution() : addContribution(omen.thisTurn, dealt),
      };
    });
  const indicated = status.special_skill_indicate;
  state.omens = continueOmens(indicated ? readOmens(indicated) : pending, pending, state.turn).filter(
    ({ pos }) => state.bosses[pos]?.alive ?? true,
  );

  const ended = {
    cancelled: previous.omens.filter(({ pos }) => cancelled.has(pos)),
    fired: previous.omens.filter(({ pos }) => fired.has(pos) && !cancelled.has(pos)).map((omen) => withTaken(omen, fired)),
  };
  state.cleared = [...new Set([...state.cleared, ...ended.cancelled.map(({ name }) => name)])];
  state.clearedThisTurn = isNewTurn ? [] : [...state.clearedThisTurn, ...ended.cancelled];
  if (ended.cancelled.length + ended.fired.length > 0) {
    const describe = (result) => ended[result].map(({ name }) => ({ name, result }));
    state.resolved = { turn: state.turn, omens: [...describe('cancelled'), ...describe('fired')] };
  }
  return {
    state,
    appeared: newOmens(state.omens, pending),
    outcome: isExecuted ? { action, used, tally, before: previous, after: state, ...ended } : null,
  };
}

/** 把特殊技实际打出的伤害附在预兆上：没有防御的角色平均受到多少、最多多少。 */
function withTaken(omen, fired) {
  const amounts = [...fired.get(omen.pos).values()].filter((amount) => amount > 0);
  if (amounts.length === 0) return omen;
  const average = Math.round(amounts.reduce((sum, amount) => sum + amount, 0) / amounts.length);
  return { ...omen, taken: { average, max: Math.max(...amounts) } };
}

/**
 * @param {object|null} previous 上一个状态
 * @param {{endpoint: string, request: object|null, response: object|null}} event
 * @param {import('./status-names.js').StatusNames} [names] 状态字典
 * @returns {{state: object|null, outcome: object|null, appeared: object[]}}
 *   outcome 只有实际行动才有，供 learner 学习，其中 before、after 是行动前后的状态；appeared 是这次新出现的预兆
 */
export function reduceBattle(previous, { endpoint, request, response }, names = {}) {
  const only = (state) => ({ state, outcome: null, appeared: [] });

  if (endpoint === 'start') return response?.boss ? startBattle(previous, response) : only(previous);
  if (!previous) return only(null);
  if (Object.hasOwn(ACTIONS, endpoint)) return response ? applyResult(previous, ACTIONS[endpoint], request, response, names) : only(previous);
  switch (endpoint) {
    case 'result':
      return only({ ...previous, ended: true });
    case 'special_skill_setting':
      return only({ ...previous, caLocked: flag(request?.value) });
    case 'guard_setting': {
      const guards = new Map(toEntries(response?.guard_status));
      const members = previous.members.map((member) =>
        guards.has(member.index) ? { ...member, ...readGuard(guards.get(member.index)) } : member,
      );
      return only({ ...previous, members });
    }
    default:
      return only(previous);
  }
}
