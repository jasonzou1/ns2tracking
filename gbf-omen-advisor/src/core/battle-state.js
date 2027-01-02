/**
 * 战斗状态：把游戏接口的返回值整理成扩展自己的数据结构，并随每次行动更新。
 * 状态是纯 JSON，会存进 `chrome.storage.session`，后台休眠后也能接着用。
 */
import { castsOf, chargeRate, keepGains, measureGains } from './charge.js';
import { addContribution, createContribution, skillUseOf } from './contribution.js';
import { EnemyTurnRecorder } from './enemy-turn.js';
import { givenBy, receive, settleSources } from './gained.js';
import { withoutOthers } from './live/personal.js';
import { LEADER_NAME } from './party.js';
import { hitsOnBosses, isBossActing, readSwing, tallyScenario, toEntries, toList, valueOf } from './scenario.js';
import { skillUserOf } from './skill-notes.js';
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

/** FC 槽攒到 100 就能放，上限是 100 或 200，接口里写着。 */
export const FATAL_CHAIN_GAUGE = 100;

/** 结束回合写成这个数的，是一直都在。 */
const FOREVER = 10_000;

/** 表示战斗已经结束的指令：打赢了、别人先打完了、时间到。 */
const BATTLE_OVER = new Set(['win', 'finished', 'time_up']);

/** 可能发生在后备角色身上的指令，用队伍下标 `index` 而不是前排位置 `pos` 指定角色。 */
const COMMANDS_BY_INDEX = new Set(['die_back', 'resurrection', 'resurrection_back']);

/** 奥义槽每回合大约涨多少，推算之后的局面时用。 */
const CHARGE_PER_TURN = 20;
/** 掉血速度只看最近几回合。 */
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

/** 敌人身上的状态，去掉只对别的参战者算数的。 @param {string} me 自己的账号 */
const mineOnly = (condition, me) => ({ ...condition, buff: withoutOthers(condition?.buff, me), debuff: withoutOthers(condition?.debuff, me) });

function readBoss(raw, pos, me) {
  const condition = mineOnly(raw.condition, me);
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
    ...readEffects(condition),
    marks: readMarks(condition, {}),
    /** 状态编号 → 上状态时跳出来的名字，这场战斗里见过的。 */
    labels: {},
    /** 带着某个状态的时候，打过去打中几下、落空几下，键见 testKey。 @type {Record<string, Hits>} */
    tests: {},
    /** 最近一次打它的结果。 @type {Hits|null} */
    latest: null,
  };
}

/**
 * @typedef {Record<'attack'|'ca'|'other', [number, number]>} Hits 普攻、奥义、其他各打中几下、落空几下
 */

/**
 * @typedef {object} Mark 敌人身上的一种状态，名字以外的事
 * @property {string} [family]    编号去掉回合数：`1032_43` 还剩 3 回合，去掉是 `1032_4`
 * @property {number} [endsAt]    到第几回合就没了；按时间算的、一直都在的没有
 * @property {boolean} [isLasting] 一直都在
 * @property {boolean} [isFixed]  驱散不掉、回复不掉，刚进战斗（或刷新页面）时才知道
 */

/** 同一种状态过了一回合，编号的最后一位会变，所以记结果的时候不看那一位。 @param {Record<string, Mark>} marks */
export const testKey = (marks, id) => marks[id]?.family ?? id;

const markOf = (marks, id) => marks[id] ?? Object.values(marks).find(({ family }) => family && id.length === family.length + 1 && id.startsWith(family));

/**
 * 每次行动的最后一份才写着到第几回合，其余的只有编号，沿用之前知道的。
 * @param {Record<string, Mark>} known 之前的，以状态编号为键
 * @returns {Record<string, Mark>}
 */
function readMarks(condition, known) {
  const marks = {};
  for (const item of [...toList(condition?.buff), ...toList(condition?.debuff)]) {
    if (!item?.status) continue;
    const id = String(item.status);
    const mark = marks[id] ?? structuredClone(markOf(known, id) ?? {});
    const endsAt = number(item.personal_buff_end_turn || item.personal_debuff_end_turn || '', null);
    if (item.personal_status && flag(item.icon_add_turn_flag)) mark.family = String(item.personal_status);
    if (endsAt === FOREVER) mark.isLasting = true;
    else if (endsAt !== null) mark.endsAt = marks[id] ? Math.max(endsAt, mark.endsAt ?? 0) : endsAt;
    if (item.is_unusable_harb !== undefined) mark.isFixed = flag(item.is_unusable_harb);
    marks[id] = mark;
  }
  return marks;
}

function readMember(raw, index) {
  return {
    index,
    pid: String(raw.pid ?? raw.cjs ?? index),
    /** 现在这身打扮的立绘编号，换了皮肤时和 pid 不一样。 */
    image: String(raw.pid_image ?? ''),
    /** 人物的动画、普攻打中时的特效，是哪个文件。 */
    motion: String(raw.cjs ?? ''),
    hit: String(raw.effect ?? ''),
    // 主角的名字是玩家自己的昵称，不记。
    name: (flag(raw.leader) ? LEADER_NAME : localizedName(raw.name)) || `角色 ${index + 1}`,
    alive: flag(raw.alive ?? 1),
    hp: number(raw.hp),
    hpMax: number(raw.hpmax),
    element: number(raw.attr),
    /** 最近挨过的敌人普攻，见 enemy-turn.js；防御时挨的不算。 @type {import('./enemy-turn.js').NormalHits[]} */
    normalHits: [],
    charge: number(raw.recast),
    chargeMax: number(raw.recastmax, 100),
    caCost: number(raw.special_skill_recast, 100),
    caAllowed: flag(raw.special_skill_activate_flag ?? 1),
    guarding: flag(raw.is_guard_status),
    canGuard: raw.is_guard_unavailable !== undefined && !flag(raw.is_guard_unavailable),
    ...readSeals(raw.condition),
    ...readEffects(raw.condition),
    labels: {},
    /** 身上的增益是哪个技能给的，见 gained.js。 @type {Record<string, import('./gained.js').Source[]>} */
    sources: {},
    sureTaTurn: null,
    /** 这回合要出手几次，平时是 1。 */
    attackCount: 1,
    /** 最近几次奥义槽涨的是平常的几倍，见 charge.js。 */
    chargeGains: [],
    /** 最近几轮普攻各连击几下，最新的在后面。 */
    swings: [],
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

const idsIn = (list) => toList(list).flatMap((item) => (item?.status ? [String(item.status)] : []));

/** 身上全部增减益的编号，例如 `1234`、`1234_3`（后面是层数）；`debuffs` 是其中的弱体。 @returns {{statuses: string[], debuffs: string[]}} */
function readEffects(condition) {
  const debuffs = idsIn(condition?.debuff);
  return { statuses: [...idsIn(condition?.buff), ...debuffs], debuffs };
}

/**
 * 认技能要看编号加名字。游戏会重复使用编号：主角自己选的技能不管是哪个，都是 8000～8002；变了样的技能也还是原来的编号。
 */
export const skillIdentity = (abilityId, name) => `${abilityId}:${name}`;

const TURNS = /(\d+)\s*(?:ターン|回合|turns?)/i;

/**
 * @typedef {object} Gives 技能详情里写的、会给我方的一种状态
 * @property {string} id
 * @property {string[]} details 一种状态可以有好几个作用，每个一条
 * @property {number|null} turns 持续几回合；用掉为止的、按时间算的是 null
 */

/** @returns {Gives[]} */
function readGives(detail) {
  const gives = new Map();
  for (const { status, detail: text, effect } of toList(detail?.buff)) {
    if (!status) continue;
    const id = String(status);
    const known = gives.get(id) ?? { id, details: [], turns: number(TURNS.exec(effect)?.[1], null) };
    known.details.push(normalizeText(text));
    gives.set(id, known);
  }
  return [...gives.values()];
}

/** 前排每个人的技能，后备的游戏不给。 @param {object} rawAbility 接口里的 `ability` */
export function readSkills(rawAbility) {
  return toList(rawAbility).flatMap((character) =>
    toEntries(character?.list).flatMap(([slot, variants]) => {
      const raw = toList(variants)[0];
      if (!raw?.['ability-id']) return [];
      const abilityId = String(raw['ability-id']);
      const name = normalizeText(raw['ability-name']);
      return {
        id: skillIdentity(abilityId, name),
        /** 游戏里的编号，同一时刻不会重复。 */
        abilityId,
        member: number(character.pos),
        slot,
        name,
        text: String(raw['text-data'] ?? ''),
        iconType: number(raw['icon-type']),
        /** 图标的编号，写在样式名里。 */
        icon: /\bico-ability(\w+)/.exec(raw.class)?.[1] ?? '',
        recast: number(raw['ability-recast']),
        // 字段名里的拼写错误是游戏自己的。
        recastMax: number(raw['recaset-default']),
        /** 有的技能要攒够层数之类才能用，不够时这里是 false。 */
        isUnlocked: raw.requirement_result_flag !== false,
        gives: readGives(raw.ability_detail),
        /** 效果持续几回合，有几种时是最长的；没写是 null。主角自己选的技能没有上面那份详情，只有这个。 */
        turns: number(raw.duration, null),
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
export const readBosses = (response) => toList(response.boss?.param).map((raw, pos) => readBoss(raw, pos, String(response.user_id ?? '')));

/** 带进战斗的队员，照编队的顺序：前 4 个是前排，后面是后备。中途有人倒下换了人，顺序也不变。 @param {object} response 进入战斗时的 */
export const readMembers = (response) => toList(response.player?.param).map(readMember);

/** 主召唤在 readSummons 里的 key。 */
const MAIN_SUMMON = '1';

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

/** 主手武器和主召唤。这两样换了，就是另一套武器盘；不知道时是空的。 */
const readGrid = ({ weapon }, summons) => (weapon?.weapon ? `${weapon.weapon}/${summons.find(({ key }) => key === MAIN_SUMMON)?.id ?? ''}` : '');

const readChainLimit = (response, known) => number(response.fatal_chain?.limit, known);

/** 接口里没有、自己记下来的，刷新页面之后接着用。 */
function keep(target, earlier, keys) {
  for (const key of keys) if (earlier?.[key] !== undefined) target[key] = earlier[key];
}

function startBattle(previous, response, names) {
  const raidId = String(response.raid_id ?? '');
  const turn = number(response.turn, 1);
  const indicated = toList(response.special_skill_indicate);
  const omens = readOmens(indicated.length > 0 ? indicated : response.status?.special_skill_indicate);
  const earlier = previous?.raidId === raidId ? previous : null;
  // 同一回合内刷新页面，之前累计的进度仍然有效。
  const sameTurn = earlier?.turn === turn ? earlier : null;
  const known = sameTurn?.omens ?? [];
  const summons = readSummons(response);

  const me = String(response.user_id ?? '');
  const state = {
    raidId,
    /** 自己的账号，只用来认出敌人身上哪些状态是别人专属的。 */
    me,
    questId: String(response.quest_id ?? ''),
    turn,
    ended: false,
    bosses: readBosses(response),
    members: readMembers(response),
    formation: toList(response.formation).map(Number),
    skills: readSkills(response.ability),
    summons,
    grid: readGrid(response, summons),
    summonEnabled: flag(response.summon_enable ?? 1),
    summonDisabled: flag(response.summon_disable_type),
    caLocked: flag(response.special_skill_flag),
    chainGauge: number(response.chain_burst_gauge, null),
    chainLimit: readChainLimit(response, FATAL_CHAIN_GAUGE),
    omens: continueOmens(omens, known, turn),
    /** 最近一次行动中结束的预兆，给玩家一个反馈。 */
    resolved: { turn: 0, omens: [] },
    /** 这回合里已经解除的预兆，推算连续出现的下一个时要用。 */
    clearedThisTurn: sameTurn?.clearedThisTurn ?? [],
    /** 这场战斗里解除过的预兆的名字。 */
    cleared: earlier?.cleared ?? [],
    /** 技能编号 → 这回合用过几次；有的技能一回合能用两次。 */
    usedThisTurn: sameTurn?.usedThisTurn ?? {},
    /** 最近几回合开始时各个敌人的 HP 百分比，用来估计掉血速度。 */
    trail: earlier?.trail ?? [],
    /** 敌人最近几次照常普攻的样子。 @type {import('./enemy-turn.js').EnemyTurn[]} */
    enemyTurns: earlier?.enemyTurns ?? [],
  };
  state.members.forEach((member, i) => keep(member, earlier?.members[i], ['normalHits', 'attackCount', 'labels', 'chargeGains', 'sources', 'swings']));
  state.bosses.forEach((boss, i) => {
    keep(boss, earlier?.bosses[i], ['labels', 'tests', 'latest']);
    boss.marks = readMarks(mineOnly(toList(response.boss.param)[i].condition, me), earlier?.bosses[i]?.marks ?? {});
  });
  // 刚开战时，上面都是开场效果（敌人的先手、给我方的状态）发生之前的数值。
  applyScenario(state, toList(response.scenario), names);
  settleAttackCounts(state);
  settleSources(state);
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
  const suffered = new EnemyTurnRecorder(state, names);
  /** 敌人行动之后的是持续伤害之类，和打不打得中没有关系。 */
  let isOurTurn = true;
  /** 敌人的位置 → 这次行动打中几下、落空几下。 @type {Map<number, Hits>} */
  const aims = new Map();
  for (const entry of scenario) {
    const pos = Number(entry.pos);
    if (isBossActing(entry)) isOurTurn = false;
    if (entry.cmd === 'special_skill_interrupt') cancelled.add(pos);
    if (BATTLE_OVER.has(entry.cmd)) state.ended = true;
    if (entry.cmd === 'message') readMessages(state, entry.data);
    if (entry.cmd === 'chain_burst_gauge') state.chainGauge = number(entry.value, state.chainGauge);
    // `replace`：后备角色顶上来。
    if (entry.cmd === 'replace') state.formation[pos] = Number(entry.npc);
    applyHits(state.bosses, entry);
    if (isOurTurn) {
      countAims(state.bosses, entry, aims);
      countSwing(state.members, entry);
    }
    suffered.apply(entry);
    if (entry.to === 'boss' || entry.cmd === 'boss_gauge') {
      if (state.bosses[pos]) applyToBoss(state.bosses[pos], entry, state.me);
    } else if (entry.to === 'player' || entry.to === undefined) {
      const member = state.members[COMMANDS_BY_INDEX.has(entry.cmd) ? entry.index : state.formation[pos]];
      if (member) applyToMember(member, entry);
    }
  }
  suffered.finish();
  for (const [pos, hits] of aims) state.bosses[pos].latest = hits;
  return { cancelled, fired: suffered.fired };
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

/** 打在敌人身上的每一下都带着结算后的 HP，敌人回血时也一样。 */
function applyHits(bosses, entry) {
  const isHeal = entry.cmd === 'heal' && entry.to === 'boss';
  for (const hit of isHeal ? toList(entry.list).flat() : hitsOnBosses(entry)) {
    const boss = bosses[Number(hit?.pos ?? 0)];
    if (boss) boss.hp = number(hit?.hp, boss.hp);
  }
}

const SOURCES = { attack: 'attack', special: 'ca', special_npc: 'ca' };
/** @returns {Hits} */
const noHits = () => ({ attack: [0, 0], ca: [0, 0], other: [0, 0] });

/** 打过去的每一下中没中，记在敌人那时带着的每个状态名下。 */
function countAims(bosses, entry, aims) {
  for (const hit of hitsOnBosses(entry)) {
    const pos = Number(hit?.pos ?? 0);
    const boss = hit && bosses[pos];
    if (!boss) continue;
    if (!aims.has(pos)) aims.set(pos, noHits());
    const books = [aims.get(pos), ...new Set(boss.statuses.map((id) => (boss.tests[testKey(boss.marks, id)] ??= noHits())))];
    for (const book of books) book[SOURCES[entry.cmd] ?? 'other'][valueOf(hit) > 0 ? 0 : 1] += 1;
  }
}

/** 够看出是不是「每次都三连」就行。 */
const RECENT_SWINGS = 10;
function countSwing(members, entry) {
  const swing = readSwing(entry);
  const member = swing && members[swing.member];
  if (member) member.swings = [...member.swings, swing.count].slice(-RECENT_SWINGS);
}

/** 换成新的状态。 */
function putCondition(boss, condition, me) {
  const mine = mineOnly(condition, me);
  Object.assign(boss, readEffects(mine), { marks: readMarks(mine, boss.marks) });
}

function applyToBoss(boss, entry, me) {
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
      putCondition(boss, entry.condition, me);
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
      Object.assign(member, readSeals(entry.condition), readEffects(entry.condition));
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
  state.chainLimit = readChainLimit(status, state.chainLimit);
}

function readGuard(raw) {
  return { guarding: flag(raw.is_guard_status), canGuard: !flag(raw.is_guard_unavailable) };
}

/* ---------- 现在能用什么 ---------- */

/** 技能现在用出来是什么效果。推算以后的局面时，不知道那时身上有什么状态。 */
export function effectOf(state, skill, statusNames) {
  const member = state.isLater ? null : state.members[skill.member];
  return parseSkill(skill.text, skill.iconType, member ? skillUserOf(member, statusNames) : undefined);
}

/** 从现在起，这回合还能用几次这个技能（就绪的前提下）。 */
export const usesLeft = (state, { id }, { perTurn, again }) => Math.max(1, perTurn - (state.usedThisTurn?.[id] ?? 0)) + again;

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

/** 每个行动的标识，在当前局面里不会重复：`skill:编号`、`summon:编号`、`fatalChain`。 */
export const skillKey = ({ abilityId }) => `skill:${abilityId}`;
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
    /** 身上的状态到时候多半不一样了，见 traits.js。 */
    isLater: true,
    usedThisTurn: {},
    skills: state.skills.map(coolDown(skillKey)),
    summons: state.summons.map(coolDown(summonKey)),
    summonEnabled: true,
    chainGauge: spent.has(FATAL_CHAIN_KEY) ? state.chainGauge - FATAL_CHAIN_GAUGE : state.chainGauge,
    members: state.members.map((member) => {
      const charge = releaseNow ? member.charge - castsOf(member.charge, member.caCost) * member.caCost : member.charge;
      // 「再攻击」基本只有一回合。
      return { ...member, guarding: false, attackCount: 1, charge: Math.min(member.chargeMax, charge + CHARGE_PER_TURN * chargeRate(member) * turns) };
    }),
  };
}

/* ---------- 行动结果 ---------- */

/** 这次行动用的是哪个技能 / 召唤石，在状态更新之前查出来；`sureTa` 是它让谁必定三连击。 */
function findUsed(state, action, request, names) {
  if (action === 'ability') {
    const skill = state.skills.find(({ abilityId }) => abilityId === String(request?.ability_id ?? ''));
    if (!skill) return null;
    const { id, iconType, recastMax, member } = skill;
    return { type: 'skill', id, iconType, recastMax, member, sureTa: effectOf(state, skill, names).ta };
  }
  if (action === 'summon') {
    const summon = state.summons.find(({ key }) => key === String(request?.summon_id ?? ''));
    return summon ? { type: 'summon', id: summon.id } : null;
  }
  if (action === 'fatalChain') return { type: 'skill', id: FATAL_CHAIN_ID, recastMax: 0 };
  return null;
}

/** 用过之后会留下增益的：技能、召唤石。 @returns {import('./gained.js').Giver|null} */
function findGiver(state, action, request) {
  if (action === 'ability') return state.skills.find(({ abilityId }) => abilityId === String(request?.ability_id ?? '')) ?? null;
  return action === 'summon' ? (state.summons.find(({ key }) => key === String(request?.summon_id ?? '')) ?? null) : null;
}

/** 接口不会直接说谁有「必定三连击」，用过相应技能的回合自己记一下。 */
function rememberSureTa(state, used) {
  for (const index of state.formation) {
    const isFor = reaches(used?.sureTa ?? null, { isUser: index === used?.member, isLeader: index === 0 });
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
  const used = findUsed(state, action, request, names);
  const giver = findGiver(state, action, request);
  if (request?.lock !== undefined) state.caLocked = flag(request.lock);

  const scenario = toList(response.scenario);
  // 出手时战斗已经被别人打完，或者服务器没接受这次操作：什么都没发生，不能当成「打出 0」。
  const isExecuted = scenario.length > 0 && !scenario.some(({ cmd }) => cmd === 'finished');
  // 推送说打完了，自己却还打得动，那就是没打完。
  if (isExecuted) state.ended = false;
  const status = response.status ?? {};
  const tally = tallyScenario(scenario, action);
  if (isExecuted) countAction(tally.total, action, used);

  for (const { pos, ratio } of measureGains(scenario, state.formation.map((index) => state.members[index]))) {
    const member = state.members[state.formation[pos]];
    member.chargeGains = keepGains(member.chargeGains, ratio);
  }
  const { cancelled, fired } = applyScenario(state, scenario, names);
  settleAttackCounts(state);
  rememberSureTa(state, used);
  receive(state, giver, givenBy(scenario));
  applyStatus(state, status);
  state.turn = number(status.turn, state.turn);
  settleSources(state);

  const isNewTurn = state.turn !== previous.turn;
  if (isNewTurn) extendTrail(state);
  if (isNewTurn) state.usedThisTurn = {};
  else if (isExecuted && used?.type === 'skill') state.usedThisTurn[used.id] = (state.usedThisTurn[used.id] ?? 0) + 1;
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
    const describe = (result) => ended[result].map(({ name, pos }) => ({ name, pos, result }));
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
 * 别人打了敌人，服务器推来了新的 HP 和状态。只动敌人，自己这边的都不碰。
 * @param {object} state
 * @param {import('./live/push.js').BossNews[]} news
 * @returns {object} 新的状态
 */
export function updateBosses(state, news) {
  const bosses = state.bosses.map((known) => {
    const found = news.find(({ pos }) => pos === known.pos);
    if (!found) return known;
    const boss = structuredClone(known);
    if (found.hp !== null) {
      boss.hp = Math.max(0, found.hp);
      boss.alive = boss.hp > 0;
    }
    // 换了形态却没说上限是多少，就先当作满的，下次自己行动时会更正。
    boss.hpMax = Math.max(found.hpMax ?? boss.hpMax, boss.hp);
    if (found.condition) putCondition(boss, found.condition, state.me);
    return boss;
  });
  return { ...state, bosses };
}

/** 服务器说已经打完了。 */
export const endBattle = (state) => ({ ...state, ended: true, bosses: state.bosses.map((boss) => ({ ...boss, hp: 0 })) });

/**
 * @param {object|null} previous 上一个状态
 * @param {{endpoint: string, request: object|null, response: object|null}} event
 * @param {import('./status-names.js').StatusNames} [names] 状态字典
 * @returns {{state: object|null, outcome: object|null, appeared: object[]}}
 *   outcome 只有实际行动才有，供 learner 学习，其中 before、after 是行动前后的状态；appeared 是这次新出现的预兆
 */
export function reduceBattle(previous, { endpoint, request, response }, names = {}) {
  const only = (state) => ({ state, outcome: null, appeared: [] });

  if (endpoint === 'start') return response?.boss ? startBattle(previous, response, names) : only(previous);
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
