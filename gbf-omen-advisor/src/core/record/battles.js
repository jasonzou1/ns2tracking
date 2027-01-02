/**
 * 战斗记录：每一场打了多久、每个人打出多少、每回合做了什么。
 */
import { ACTIONS, hpRatio } from '../battle-state.js';
import { LEADER_NAME } from '../party.js';
import { characterPicture } from '../pictures.js';
import { toList } from '../scenario.js';
import { normalizeText } from '../text.js';
import { questName, raidIdIn } from '../pages/quests.js';
import { rewardsIn } from '../pages/rewards.js';
import { readDeeds } from './deeds.js';

const MAX_BATTLES = 20;

/**
 * @typedef {object} Fighter
 * @property {string} id     角色编号，主角是职业的编号
 * @property {string} [image] 立绘的编号，换了皮肤时和 id 不一样
 * @property {string} name
 * @property {boolean} isDead
 * @property {number} skills  用了几次技能
 * @property {number} charges 放了几次奥义
 * @property {[number, number, number]} swings 单击、二连、三连各几次
 * @property {Record<'attack'|'ca', [number, number]>} [aims] 普攻几击、奥义几次，其中完全打空几次；0.7 以前的记录没有
 * @property {{attack: number, ca: number, skill: number}} dealt
 * @property {{attack: number, special: number, other: number}} taken
 *
 * @typedef {object} Deed 一次行动
 * @property {'skill'|'summon'|'fatalChain'|'attack'|'potion'|'item'|'recovery'|'gauge'} kind
 * @property {string} [id]
 * @property {string} [name]
 * @property {string} [icon]   技能的图标
 * @property {string} [image]  召唤石的图
 * @property {number} [by]     谁的技能
 * @property {string[]} [to]   给谁用的、选了哪一种
 * @property {number} damage
 * @property {boolean} [isAuto] 游戏自带的全自动放的
 * @property {import('./deeds.js').Deeds['strike']} [strike] 攻击才有
 *
 * @typedef {object} TurnRecord
 * @property {number} turn
 * @property {number} hpPercent 回合开始时第一个敌人的 HP
 * @property {boolean} isCaLocked 关着奥义
 * @property {number[]} guards  谁在防御
 * @property {{name: string, texts: string[], result: 'cancelled'|'fired'|null}[]} omens
 * @property {Deed[]} actions
 *
 * @typedef {object} BattleRecord
 * @property {string} raidId
 * @property {string} questId
 * @property {string} name
 * @property {string} image      敌人立绘的编号
 * @property {number} at         开打的时间
 * @property {number} timerFrom  开打时副本还剩几秒
 * @property {number} timer      最近一次行动时还剩几秒
 * @property {number} wave
 * @property {boolean} isReloaded 中途刷新过页面
 * @property {boolean} isSolo
 * @property {'win'|'lose'|'over'|null} result over 是被别人打完或者时间到了
 * @property {number} honor      贡献
 * @property {{place: number, of: number, share: number|null}} [standing] 多人战里排第几、排名里几个人、占百分之几（只报前几名的副本算不出来）
 * @property {number} turn
 * @property {Fighter[]} fighters
 * @property {import('./deeds.js').Deeds['shared']} shared 算不到个人头上的伤害
 * @property {number[]} formation
 * @property {TurnRecord[]} turns
 * @property {{name: string, count: number}[]} [rewards] 看过结算页才有
 */

const isOn = (value) => value === true || Number(value) > 0;
const add = (target, added) => Object.fromEntries(Object.entries(target).map(([key, value]) => [key, value + (added?.[key] ?? 0)]));
/** 只记阵亡之外看得出来的；编号后面带着立绘。 */
const idOf = ({ pid }) => pid.split('_')[0];

const newFighter = (member) => ({
  id: idOf(member),
  ...(member.image && { image: member.image }),
  name: member.name,
  isDead: !member.alive,
  skills: 0,
  charges: 0,
  swings: [0, 0, 0],
  aims: { attack: [0, 0], ca: [0, 0] },
  dealt: { attack: 0, ca: 0, skill: 0 },
  taken: { attack: 0, special: 0, other: 0 },
});

const newTurn = (state) => ({
  turn: state.turn,
  hpPercent: hpRatio(state.bosses[0] ?? { hp: 0, hpMax: 0 }),
  isCaLocked: state.caLocked,
  guards: state.members.filter(({ guarding }) => guarding).map(({ index }) => index),
  omens: state.omens.map(({ name, texts }) => ({ name, texts, result: null })),
  actions: [],
});

/** 存下来的记录，见 pages/index.js。每次行动由 recordBattle 更新。 */
export const battles = {
  /** @type {BattleRecord[]} */
  initial: [],
  on: {
    /** 结算页：补上掉落。能看到结算，说明打赢了。 */
    result(state, { path, response }) {
      const raidId = raidIdIn(path);
      const rewards = rewardsIn(response);
      if (!rewards || !state.some((record) => record.raidId === raidId)) return state;
      return state.map((record) => (record.raidId === raidId ? { ...record, result: 'win', rewards: rewards.map(({ name, count }) => ({ name, count })) } : record));
    },
  },
  actions: {
    remove: (state, raidId) => state.filter((record) => record.raidId !== raidId),
    clear: () => [],
  },
};

/** 只有自己一个人的房间，或者单人副本。 */
const isAlone = (response) => !isOn(response.multi) || toList(response.multi_raid_member_info).length === 1;

function openRecord(response, state, now) {
  const timer = Number(response.timer) || 0;
  return {
    raidId: state.raidId,
    questId: String(response.quest_id ?? ''),
    name: questName(response) || state.bosses[0]?.name || '战斗',
    image: String(toList(response.boss?.param)[0]?.cjs ?? '').split('_')[1] ?? '',
    at: now,
    timerFrom: timer,
    timer,
    wave: Number(response.battle?.count) || 1,
    isReloaded: false,
    isSolo: isAlone(response),
    result: null,
    honor: 0,
    turn: state.turn,
    fighters: state.members.map(newFighter),
    shared: { chain: 0, summon: 0, fatalChain: 0, status: 0 },
    formation: state.formation,
    turns: [newTurn(state)],
  };
}

/** 刷新页面，或者进入下一波。 */
function reopen(record, response, state) {
  const wave = Number(response.battle?.count) || 1;
  const turns = record.turns.at(-1).turn === state.turn && wave === record.wave ? record.turns : [...record.turns, newTurn(state)];
  return {
    ...record,
    wave,
    isReloaded: record.isReloaded || wave === record.wave,
    isSolo: record.isSolo && isAlone(response),
    fighters: record.fighters.map((fighter, i) => ({ ...fighter, isDead: !(state.members[i]?.alive ?? true) })),
    formation: state.formation,
    turn: state.turn,
    turns,
  };
}

/* ---------- 一次行动 ---------- */

const POTIONS = { one: '单体药水', all: '全体药水' };

/** 这次做了什么。 */
function describeAction(event, action, { before, outcome }, choices) {
  const { endpoint, request } = event;
  const nameAt = (index) => before.members[Number(index)]?.name;
  const isGiven = (value) => value !== null && value !== undefined && value !== '';
  const targets = [request?.ability_aim_num ?? request?.character_num].filter(isGiven).map(nameAt).filter(Boolean);
  const auto = isOn(request?.is_by_auto) && { isAuto: true };
  switch (action) {
    case 'attack':
      return { kind: 'attack' };
    case 'fatalChain':
      return { kind: 'fatalChain' };
    case 'summon': {
      const summon = before.summons.find(({ key }) => key === String(request?.summon_id));
      return { kind: 'summon', id: summon?.id, name: summon?.name, ...(summon?.image && { image: summon.image }), ...auto };
    }
    case 'ability': {
      const id = String(request?.ability_id ?? '');
      const skill = before.skills.find(({ abilityId }) => abilityId === id);
      const picked = toList(request?.ability_sub_param).map((value) => choices[id]?.[value] ?? (choices[id] ? null : nameAt(value)));
      return { kind: 'skill', id, name: skill?.name || normalizeText(request?.abilityName), ...(skill?.icon && { icon: skill.icon }), by: outcome.used?.member ?? Number(request?.ability_character_num ?? 0), to: [...targets, ...picked.filter(Boolean)], ...auto };
    }
    default:
      if (endpoint === 'user_recovery') return { kind: 'recovery' };
      if (endpoint === 'group_gauge_action_result') return { kind: 'gauge' };
      if (isGiven(request?.item_id)) return { kind: 'item', id: String(request.item_id), to: targets };
      return { kind: 'potion', name: targets.length > 0 ? POTIONS.one : POTIONS.all, to: targets };
  }
}

const RESULTS = { win: 'win', lose: 'lose', finished: 'over', time_up: 'over' };

function resultOf(scenario) {
  const over = scenario.filter(({ cmd, is_last_raid: isLast }) => RESULTS[cmd] && !(cmd === 'win' && isLast !== undefined && !isOn(isLast)));
  return over.length > 0 ? RESULTS[over[0].cmd] : null;
}

function advanceFighters(record, deeds, after, by) {
  return record.fighters.map((fighter, i) => {
    const swings = [...fighter.swings];
    for (const { member, count } of deeds.swings) if (member === i) swings[Math.min(3, Math.max(1, count)) - 1] += 1;
    const aims = structuredClone(fighter.aims ?? { attack: [0, 0], ca: [0, 0] });
    for (const { kind, isMiss } of deeds.aims.filter(({ member }) => member === i)) {
      aims[kind][0] += 1;
      if (isMiss) aims[kind][1] += 1;
    }
    return {
      ...fighter,
      isDead: !(after.members[i]?.alive ?? true),
      skills: fighter.skills + (by === i ? 1 : 0),
      charges: fighter.charges + (deeds.charges.get(i) ?? 0),
      swings,
      aims,
      dealt: add(fighter.dealt, deeds.dealt.get(i)),
      taken: add(fighter.taken, deeds.taken.get(i)),
    };
  });
}

function advanceTurns(turns, before, { after, outcome }, deed) {
  // 行动算在出手的那一回合。中途才开始记录时，可能还没有这一回合。
  const known = turns.at(-1)?.turn === before.turn ? turns : [...turns, newTurn(before)];
  const current = known.at(-1);
  const resultOfOmen = (name) => (outcome.cancelled.some((omen) => omen.name === name) ? 'cancelled' : outcome.fired.some((omen) => omen.name === name) ? 'fired' : null);
  const appeared = after.turn === before.turn ? after.omens.filter(({ name }) => !current.omens.some((omen) => omen.name === name)) : [];
  const updated = {
    ...current,
    omens: [...current.omens, ...appeared.map(({ name, texts }) => ({ name, texts, result: null }))].map((omen) => ({ ...omen, result: omen.result ?? resultOfOmen(omen.name) })),
    actions: [...current.actions, deed],
  };
  return [...known.slice(0, -1), updated, ...(after.turn !== before.turn && !after.ended ? [newTurn(after)] : [])];
}

function act(record, event, action, change, choices) {
  const scenario = toList(event.response?.scenario);
  const { before, after, outcome } = change;
  const deeds = readDeeds(scenario, action, before);
  const honor = scenario.filter(({ cmd }) => cmd === 'contribution').reduce((sum, { amount }) => sum + (Number(amount) || 0), 0);
  const base = { ...record, timer: Number(event.response?.status?.timer) || record.timer, honor: record.honor + honor, result: resultOf(scenario) ?? record.result };
  if (!outcome) return base;
  const damage = [...deeds.dealt.values(), deeds.shared].flatMap(Object.values).reduce((sum, value) => sum + value, 0);
  const deed = { ...describeAction(event, action, change, choices), damage, ...(action === 'attack' && { strike: deeds.strike }) };
  return {
    ...base,
    turn: after.turn,
    formation: after.formation,
    fighters: advanceFighters(record, deeds, after, deed.kind === 'skill' ? deed.by : null),
    shared: add(record.shared, deeds.shared),
    turns: advanceTurns(record.turns, before, change, deed),
  };
}

/* ---------- 入口 ---------- */

/**
 * 记下一次行动。
 * @param {BattleRecord[]} battles 最近的在前
 * @param {object} event
 * @param {{before: object|null, after: object|null, outcome: object|null}} change 见 battle-state.js
 * @param {Record<string, Record<string, string>>} choices 见 room.js
 * @returns {BattleRecord[]} 没有变化时原样返回
 */
export function recordBattle(battles, event, change, choices, now) {
  const { endpoint, response } = event;
  const { before, after } = change;
  if (endpoint === 'start') {
    if (!response?.boss || !after) return battles;
    const known = battles.find(({ raidId }) => raidId === after.raidId);
    const record = known ? reopen(known, response, after) : openRecord(response, after, now);
    // 有的敌人一开场就放特殊技，挨的伤害也要算。
    const opening = known ? null : readDeeds(toList(response.scenario), 'other', after);
    const next = opening ? { ...record, fighters: advanceFighters(record, opening, after, null) } : record;
    return [next, ...battles.filter(({ raidId }) => raidId !== after.raidId)].slice(0, MAX_BATTLES);
  }
  const index = battles.findIndex(({ raidId }) => raidId === before?.raidId);
  if (index < 0) return battles;
  const replace = (record) => battles.map((other, i) => (i === index ? record : other));
  const record = battles[index];
  if (Object.hasOwn(ACTIONS, endpoint)) return response ? replace(act(record, event, ACTIONS[endpoint], change, choices)) : battles;
  if (endpoint === 'assist_check') return record.isSolo ? replace({ ...record, isSolo: false }) : battles;
  if (endpoint === 'guard_setting' || endpoint === 'special_skill_setting') {
    const { guards, isCaLocked } = newTurn(after);
    return replace({ ...record, turns: [...record.turns.slice(0, -1), { ...record.turns.at(-1), guards, isCaLocked }] });
  }
  return battles;
}

/** 队友打完了。自己也看到了结局的，以自己看到的为准。 */
export const closeRecord = (battles, raidId) => battles.map((record) => (record.raidId === raidId && !record.result ? { ...record, result: 'over' } : record));

/**
 * 排名里自己的那一行。贡献比自己数的多时（中途才装的插件），以排名为准。
 * @param {number} points
 * @param {NonNullable<BattleRecord['standing']>} standing
 */
export function noteRanking(battles, raidId, points, standing) {
  const isSame = ({ honor, standing: known }) => honor >= points && known?.place === standing.place && known.of === standing.of && known.share === standing.share;
  return battles.some((record) => record.raidId === raidId && !isSame(record)) ? battles.map((record) => (record.raidId === raidId ? { ...record, honor: Math.max(record.honor, points), standing } : record)) : battles;
}

/* ---------- 算出来的数字 ---------- */

const total = (parts) => Object.values(parts).reduce((sum, value) => sum + value, 0);

/** 用掉的时间（毫秒）。按副本的倒计时算，所以中途离开也算在内。 */
export const elapsedOf = ({ timerFrom, timer }) => Math.max(0, timerFrom - timer) * 1000;

export const damageOf = ({ fighters, shared }) => fighters.reduce((sum, { dealt }) => sum + total(dealt), 0) + total(shared);

export const SHARED_LABELS = { chain: '奥义连锁', summon: '召唤', fatalChain: 'FC', status: '状态等造成的' };
export const DEALT_LABELS = { attack: '普攻', ca: '奥义', skill: '技能' };
export const TAKEN_LABELS = { attack: '普攻', special: '特殊技', other: '其他' };

/** 一场战斗的数字。 */
export function summarizeBattle(record) {
  const damage = damageOf(record);
  const elapsed = elapsedOf(record);
  return {
    damage,
    elapsed,
    /** 每分钟的伤害。不到一分钟的不算，数字会大得没意义。 */
    speed: elapsed >= 60_000 ? damage / (elapsed / 60_000) : null,
    fighters: record.fighters.map((fighter, index) => {
      const rounds = total(fighter.swings);
      const rate = (count) => (rounds > 0 ? Math.round((count / rounds) * 100) : null);
      const [single, double, triple] = fighter.swings.map(rate);
      const picture = characterPicture(fighter, index === 0);
      return { ...fighter, index, picture, isFront: record.formation.includes(index), name: fighter.name || LEADER_NAME, totalDealt: total(fighter.dealt), totalTaken: total(fighter.taken), rounds, rates: rounds > 0 ? { single, double, triple } : null };
    }),
    shared: Object.entries(record.shared).filter(([, value]) => value > 0).map(([key, value]) => ({ key, label: SHARED_LABELS[key], value })),
  };
}
