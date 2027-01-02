/**
 * 记下实战里打出的数字，供 infer.js 反推倍率。
 *
 * 奥义或技能打出伤害时，找同一个人在同一场战斗里、增减益最接近的普攻，配成一条线索。
 * 敌人的防御、武器盘、增益对两边的影响一样，相除就抵消了，剩下的就是倍率。
 */
import { BOSS_CEILING } from '../../data/boss-ceiling.js';
import { findBoss } from '../guide.js';
import { differences, situationAt } from '../learner.js';
import { characterId, fingerprint, LEADER, traitsKey } from '../party.js';
import { CEILINGS } from './curves.js';

/** 一场战斗里最多拿多少次出手来配对，够打一二十个回合。 */
const MAX_STRIKES = 80;
/** 每场战斗只留配得最好的几条，免得一场长战斗把别的都挤掉。 */
const CLUES_PER_BATTLE = 3;
const CLUES_PER_ENTRY = 8;
const VALUES_PER_CLUE = 10;
const MAX_ENTRIES = { cas: 80, skills: 240 };
/** 增减益差得比这还多，就没有可比性了。 */
const MAX_GAP = 4;

/** 同一击里有第二个数字达到这个比例，说明这一击是分成几段打的，看不出整下是多少。追击比这小。 */
const SPLIT_SWING = 0.6;
/** 相邻两个数字差到这么多倍，就不是同一种伤害。浮动加上暴击最多差 1.66 倍。 */
const DIFFERENT_KIND = 1.7;
/** 同一种伤害要占到这么多，不然是几种伤害拼起来的，没法用一个倍率表示。 */
const MAIN_SHARE = 0.9;

/**
 * @typedef {object} Clue 一条线索
 * @property {string} battle   哪一场战斗
 * @property {string|null} grid 当时的武器盘，见 Evidence.grids；没读到过这支队伍的编队页是 null
 * @property {number[]} normal 普攻每一击的伤害，不含追击
 * @property {number[]} hits   奥义一次、或者技能每一下的伤害
 * @property {number} times    用一次打几下
 * @property {number} gap      普攻和它出手时，增减益有几个对不上
 *
 * @typedef {object} Strikes 一个人一次行动打出的同一种伤害
 * @property {string} owner    角色 id
 * @property {string} enemyId
 * @property {string[]} boss   出手时敌人身上的增减益
 * @property {string[]} self   出手时自己身上的增减益
 * @property {number[]} values
 *
 * @typedef {object} Evidence
 * @property {Record<string, {clues: Clue[], at: number}>} cas    奥义，键见 traitsKey
 * @property {Record<string, {clues: Clue[], at: number}>} skills 以技能 id 为键
 * @property {Record<string, import('../party.js').Party['effects']>} grids 线索里提到的武器盘
 * @property {Battle|null} battle 正在打的这一场
 *
 * @typedef {object} Battle
 * @property {string} id
 * @property {string} party 带的是哪支队伍，不知道是空的
 * @property {Strikes[]} normals
 * @property {(Strikes & {book: 'cas'|'skills', key: string, times: number})[]} uses
 */

/** @returns {Evidence} */
export const createEvidence = () => ({ cas: {}, skills: {}, grids: {}, battle: null });

const sum = (values) => values.reduce((total, value) => total + value, 0);
/** 随攻击力变化的伤害。无属性伤害多半是固定的，不算。 */
const scaling = (hits) => hits.filter(({ plain }) => !plain);
const isMost = (values, hits) => sum(values) >= sum(hits.map(({ value }) => value)) * MAIN_SHARE;

/** 普攻每一击本身的伤害，不含追击。 */
function mainHits(hits) {
  const swings = new Map();
  for (const { swing, value } of scaling(hits)) {
    if (swing !== undefined) swings.set(swing, [...(swings.get(swing) ?? []), value]);
  }
  return [...swings.values()].flatMap((values) => {
    const [main, second = 0] = values.sort((a, b) => b - a);
    return second < main * SPLIT_SWING ? [main] : [];
  });
}

/** 奥义一次的伤害，分成几下打的也合在一起。 */
function wholeCharge(hits) {
  const values = scaling(hits).map(({ value }) => value);
  return isMost(values, hits) ? [sum(values)] : [];
}

/** 技能每一下的伤害。 */
function sameKind(hits) {
  const groups = [];
  for (const { value } of scaling(hits).sort((a, b) => b.value - a.value)) {
    const group = groups.at(-1);
    if (group && group.at(-1) < value * DIFFERENT_KIND) group.push(value);
    else groups.push([value]);
  }
  const main = groups.sort((a, b) => sum(b) - sum(a))[0] ?? [];
  return isMost(main, hits) ? main : [];
}

/** 大到可能碰到封顶的数字，看不出衰减之前是多少。没查到这个 Boss 封在哪里时按低的算。 */
function isCeiled(values, boss) {
  const reaches = (ceiling) => Math.max(...values) > CEILINGS[ceiling][0][0];
  return reaches('low') && reaches(BOSS_CEILING[findBoss(boss)?.guide.id] ?? 'low');
}

/** 被动、反应顺带打出的不是技能本身的伤害，不算。 */
const hitsOf = (contributions, target, source) => contributions.toward(target).hits.filter((hit) => hit.source === source && !hit.extra);

/** 这次行动里有哪些能用来反推的数字。 */
function strikesIn(outcome, party) {
  const { action, used, tally, before } = outcome;
  const found = { normals: [], uses: [] };
  const describe = (index, target, values, nth = 0) => {
    const { enemyId, boss, self } = situationAt(outcome, index, target, nth);
    return { owner: characterId(before.members[index]), enemyId, boss, self, values: values.length > 0 && isCeiled(values, before.bosses[target]) ? [] : values };
  };

  if (action === 'attack') {
    for (const [pos, { actions }] of tally.actors) {
      const index = before.formation[pos];
      const member = before.members[index];
      if (!member) continue;
      actions.forEach(({ isCharge, dealt }, nth) => {
        const target = dealt.mainTarget();
        if (!isCharge) {
          found.normals.push(describe(index, target, mainHits(hitsOf(dealt, target, 'attack')), nth));
        } else if (characterId(member) !== LEADER || party) {
          // 主角的奥义跟着主手武器走，不知道是哪支队伍就没法记。
          const values = wholeCharge(hitsOf(dealt, target, 'ca'));
          found.uses.push({ ...describe(index, target, values, nth), book: 'cas', key: traitsKey(characterId(member), party), times: 1 });
        }
      });
    }
  }
  if (used?.type === 'skill' && before.members[used.member]) {
    const target = tally.total.mainTarget();
    const values = sameKind(hitsOf(tally.total, target, 'skill'));
    found.uses.push({ ...describe(used.member, target, values), book: 'skills', key: used.id, times: values.length });
  }
  const isUseful = ({ values }) => values.length > 0 && values.every((value) => value > 0);
  return { normals: found.normals.filter(isUseful), uses: found.uses.filter(isUseful) };
}

/** 给一次奥义或技能配上增减益最接近的普攻，没有可比的就是 null。 */
function pair({ owner, enemyId, boss, self, values, times }, normals) {
  const candidates = normals
    .filter((normal) => normal.owner === owner && normal.enemyId === enemyId)
    .map((normal) => ({ values: normal.values, gap: differences(normal.boss, boss) + differences(normal.self, self) }));
  const gap = Math.min(...candidates.map((candidate) => candidate.gap));
  if (!(gap <= MAX_GAP)) return null;
  const normal = candidates.filter((candidate) => candidate.gap === gap).flatMap((candidate) => candidate.values);
  return { normal: normal.slice(-VALUES_PER_CLUE), hits: values.slice(0, VALUES_PER_CLUE).map(Math.round), times, gap };
}

/** 换上这一场的线索。没有变化时 `at` 也不变，不用重新反推。@param {Clue[]} latest */
function replaceClues(evidence, { book, key }, battleId, latest, at) {
  const entries = evidence[book];
  const known = entries[key]?.clues ?? [];
  const clues = [...known.filter(({ battle }) => battle !== battleId), ...latest].slice(-CLUES_PER_ENTRY);
  if (JSON.stringify(clues) === JSON.stringify(known)) return;
  entries[key] = { clues, at };
  const keys = Object.keys(entries);
  if (keys.length > MAX_ENTRIES[book]) delete entries[keys.reduce((a, b) => (entries[a].at <= entries[b].at ? a : b))];
}

/**
 * 把一次行动里的数字记进 evidence（原地修改）。
 * @param {Evidence} evidence
 * @param {object} outcome 见 battle-state.js 的 reduceBattle
 * @param {import('../party.js').Party|null} party 带的是哪支队伍，见 findParty
 */
export function observe(evidence, outcome, party, at) {
  const { normals, uses } = strikesIn(outcome, party);
  if (normals.length + uses.length === 0) return;
  const id = outcome.before.raidId;
  const known = evidence.battle?.id === id ? evidence.battle : { normals: [], uses: [] };
  const battle = { id, party: party?.id ?? '', normals: [...known.normals, ...normals].slice(-MAX_STRIKES), uses: [...known.uses, ...uses].slice(-MAX_STRIKES) };
  evidence.battle = battle;

  // 先放技能、后普攻也要对得上，所以每次行动之后把这一场重新配一遍。
  const grid = party && !party.isPartial ? fingerprint(party) : null;
  const found = new Map();
  for (const use of battle.uses) {
    const clue = pair(use, battle.normals);
    const name = `${use.book}:${use.key}`;
    if (clue) found.set(name, { use, clues: [...(found.get(name)?.clues ?? []), { battle: id, grid, ...clue }] });
  }
  for (const { use, clues } of found.values()) {
    const best = clues.sort((a, b) => a.gap - b.gap).slice(0, CLUES_PER_BATTLE);
    replaceClues(evidence, use, id, best, at);
  }
  if (grid !== null) evidence.grids[grid] = party.effects;
  const mentioned = new Set([evidence.cas, evidence.skills].flatMap(Object.values).flatMap(({ clues }) => clues.map((clue) => clue.grid)));
  for (const key of Object.keys(evidence.grids)) if (!mentioned.has(key)) delete evidence.grids[key];
}
