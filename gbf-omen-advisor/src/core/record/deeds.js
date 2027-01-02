/**
 * 一次行动里，谁打出了多少伤害、谁挨了多少。
 */
import { isBossActing, nestedHits, readSwing, toEntries, toList, valueOf } from '../scenario.js';

/**
 * @typedef {'attack'|'ca'|'skill'} Kind 普攻（含反击）、奥义、技能（含被动追加的）
 * @typedef {'chain'|'summon'|'fatalChain'|'status'} SharedKind 算不到个人头上的：奥义连锁、召唤、FC、状态造成的
 * @typedef {'attack'|'special'|'other'} TakenKind 敌人的普攻、特殊技、其他
 *
 * @typedef {object} Deeds
 * @property {Map<number, Record<Kind, number>>} dealt    队伍下标 → 打出的伤害
 * @property {Record<SharedKind, number>} shared
 * @property {Map<number, Record<TakenKind, number>>} taken 队伍下标 → 受到的伤害
 * @property {Map<number, number>} charges               队伍下标 → 放了几次奥义
 * @property {{member: number, count: number}[]} swings  普攻一轮连击几下
 * @property {{member: number, kind: 'attack'|'ca', isMiss: boolean}[]} aims 普攻的每一击、奥义的每一次有没有打中；打中几段里的一段也算打中
 * @property {{hits: number, total: number, ca: number, skill: number, charges: number}} strike 敌人行动之前打出的合计
 */

const SHARED = { summon: 'summon', fatalChain: 'fatalChain' };
/** 特效的名字里带着角色编号，例如 `ab_all_3040492000_03`。 */
const effectOwner = (kind) => /_(3\d{9})(?:_|$)/.exec(String(kind ?? ''))?.[1];

const sumOf = (hits) => hits.reduce((sum, hit) => sum + valueOf(hit), 0);

function put(book, index, blank, kind, value) {
  if (!Number.isInteger(index) || value === 0) return;
  if (!book.has(index)) book.set(index, { ...blank });
  book.get(index)[kind] += value;
}

/**
 * @param {object[]} scenario
 * @param {string} action 行动种类，见 battle-state.js
 * @param {{formation: number[], members: {pid: string}[]}} before 行动前的状态
 * @returns {Deeds}
 */
export function readDeeds(scenario, action, before) {
  /** @type {Deeds} */
  const deeds = { dealt: new Map(), shared: { chain: 0, summon: 0, fatalChain: 0, status: 0 }, taken: new Map(), charges: new Map(), swings: [], aims: [], strike: { hits: 0, total: 0, ca: 0, skill: 0, charges: 0 } };
  const formation = [...before.formation];
  const memberByPid = (pid) => before.members.findIndex((member) => member.pid.split('_')[0] === pid);

  /** 接下来的伤害算谁的；null 表示算不到个人头上，记在 shared 里。 @type {number|null} */
  let who = null;
  let shared = SHARED[action] ?? 'status';
  /** 这个人已经打出过伤害。再有别人的特效，就是换人了。 */
  let hasDealt = false;
  let isOurTurn = true;

  const turnTo = (index) => {
    who = index;
    hasDealt = false;
  };
  const deal = (hits, kind) => {
    const value = sumOf(hits);
    if (value === 0) return;
    if (who === null) deeds.shared[shared] += value;
    else put(deeds.dealt, who, { attack: 0, ca: 0, skill: 0 }, kind, value);
    hasDealt = true;
    if (!isOurTurn) return;
    deeds.strike.hits += hits.filter((hit) => valueOf(hit) > 0).length;
    deeds.strike.total += value;
    if (kind !== 'attack' && who !== null) deeds.strike[kind] += value;
  };
  /** 敌人行动之后的是反击，不算。 */
  const aim = (kind, hits) => {
    if (isOurTurn && hits.length > 0) deeds.aims.push({ member: who, kind, isMiss: sumOf(hits) === 0 });
  };
  const suffer = (hits, kind) => {
    for (const hit of hits) put(deeds.taken, formation[Number(hit?.pos)], { attack: 0, special: 0, other: 0 }, kind, valueOf(hit));
  };

  for (const [i, entry] of scenario.entries()) {
    if (isBossActing(entry)) {
      isOurTurn = false;
      turnTo(null);
      shared = 'status';
    }
    switch (entry.cmd) {
      case 'attack': {
        const swings = toEntries(entry.damage);
        const hits = swings.flatMap(([, list]) => toList(list));
        if (entry.from !== 'player') {
          suffer(hits, 'attack');
          break;
        }
        turnTo(Number(entry.num));
        deal(hits, 'attack');
        if (!entry.companion_weapon_flag) for (const [, list] of swings) aim('attack', toList(list));
        const swing = isOurTurn ? readSwing(entry) : null;
        // 打到一半敌人就倒了，看不出本来会连击几下。
        const isCut = swing?.count < 3 && scenario.slice(i + 1, i + 4).some(({ cmd, to }) => cmd === 'die' && to === 'boss');
        if (swing && !isCut) deeds.swings.push(swing);
        break;
      }
      case 'special':
      case 'special_npc':
        turnTo(Number(entry.num));
        deal(nestedHits(entry), 'ca');
        if (!entry.is_summon) {
          aim('ca', nestedHits(entry));
          deeds.charges.set(who, (deeds.charges.get(who) ?? 0) + 1);
          if (isOurTurn) deeds.strike.charges += 1;
        }
        break;
      case 'chain_cutin':
        turnTo(null);
        shared = 'chain';
        break;
      case 'summon':
        turnTo(null);
        shared = 'summon';
        deal(nestedHits(entry), 'skill');
        break;
      case 'ability':
        // 对敌人发动的，是敌人身上的状态被触发了。召唤时主角名下的，是召唤石的效果。
        if (entry.to === 'boss') [who, shared] = [null, 'status'];
        else if (action === 'summon' && Number(entry.num) === 0) [who, shared] = [null, 'summon'];
        else turnTo(Number(entry.num));
        break;
      case 'windoweffect': {
        const owner = hasDealt && who !== null ? memberByPid(effectOwner(entry.kind)) : -1;
        if (owner >= 0) turnTo(owner);
        break;
      }
      case 'wait':
        turnTo(null);
        shared = isOurTurn ? (SHARED[action] ?? 'status') : 'status';
        break;
      case 'replace':
        formation[Number(entry.pos)] = Number(entry.npc);
        break;
      case 'super':
        suffer(nestedHits(entry), 'special');
        break;
      case 'damage':
      case 'loop_damage': {
        const hits = toList(entry.list).flat();
        if (entry.to === 'boss') deal(hits, 'skill');
        else if (entry.to === 'player') suffer(hits, 'other');
        break;
      }
    }
  }
  return deeds;
}
