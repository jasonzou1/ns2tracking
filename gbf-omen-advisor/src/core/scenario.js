/**
 * 从战斗回放（接口返回的 `scenario` 指令列表）统计我方这一次行动打出了什么。
 */
import { addContribution, createContribution } from './contribution.js';
import { findStatuses } from './statuses.js';

/** 伤害条目的 miss 字段：1 未命中，4 被回避；2、3 是弱体被抵抗 / 无效。 */
const MISSED = new Set([1, 4]);
export const isMissed = (raw) => MISSED.has(Number(raw?.miss));
/** 状态提示的 type：1、7 是强化（金色字），其余按弱体处理。 */
const BUFF_MESSAGE_TYPES = new Set([1, 7]);

/** 服务器的列表有时是数组，有时是以下标为键的对象，下面两个函数对两种都适用。 */
export function toEntries(collection) {
  return Object.entries(collection ?? {}).map(([key, value]) => [Number(key), value]);
}

export function toList(collection) {
  return Object.values(collection ?? {});
}

/** 奥义和召唤的伤害藏在 `list[].damage[]` 里。 */
export function nestedHits(entry) {
  return toList(entry.list).flatMap((part) => toList(part?.damage));
}

function toHit(raw, source, commandColor) {
  if (isMissed(raw)) return null;
  const value = Number(raw.value ?? raw.split?.join?.(''));
  if (!(value > 0)) return null;
  const element = raw.attr ?? raw.color ?? commandColor;
  if (element === undefined || element === null || element === '') return { value, source };
  const plain = Number(element) === 0;
  return { value, source, element: Number(element), ...(plain && { plain }) };
}

/** 按敌人位置分别累计，返回时再挑出需要的那一个。 */
class TargetedContributions {
  shared = createContribution();
  byBoss = new Map();

  boss(pos) {
    if (!this.byBoss.has(pos)) this.byBoss.set(pos, createContribution());
    return this.byBoss.get(pos);
  }

  addHits(rawHits, source, commandColor, extra) {
    for (const raw of rawHits) {
      const hit = raw && toHit(raw, source, commandColor);
      if (hit) this.boss(Number(raw.pos ?? 0)).hits.push({ ...hit, ...extra });
    }
  }

  /** 合并成针对某个敌人的贡献。 */
  toward(pos) {
    const total = addContribution(createContribution(), this.shared);
    const targeted = this.byBoss.get(pos);
    return targeted ? addContribution(total, targeted) : total;
  }

  /** 受到推进最多的敌人位置，用来记录技能的单体效果。 */
  mainTarget() {
    const weight = ({ hits, debuffs, dispels }) => hits.length + debuffs + dispels;
    return [...this.byBoss].sort(([, a], [, b]) => weight(b) - weight(a))[0]?.[0] ?? 0;
  }
}

function countMessages(messages, contribution) {
  for (const message of toList(messages)) {
    if (Number(message?.miss) > 0) continue;
    if (message?.dispel !== undefined) {
      contribution.dispels += 1;
    } else if (!BUFF_MESSAGE_TYPES.has(Number(message?.type))) {
      contribution.debuffs += 1;
      for (const id of findStatuses(String(message?.text ?? ''))) {
        contribution.statuses[id] = (contribution.statuses[id] ?? 0) + 1;
      }
    }
  }
}

function isBossActing(entry) {
  return (entry.cmd === 'turn' && entry.mode === 'boss') || (entry.cmd === 'attack' && entry.from === 'boss') || entry.cmd === 'super';
}

const INITIAL_SOURCE = { ability: 'skill', summon: 'summon', fatalChain: 'chain' };

/**
 * @param {object[]} scenario
 * @param {'attack'|'ability'|'summon'|'fatalChain'|'other'} action 这次行动的种类
 * @returns {{
 *   total: TargetedContributions,
 *   actors: Map<number, {swings: number, caCount: number, dealt: TargetedContributions}>,
 *   chainBurst: TargetedContributions,
 * }} actors 以前排位置为键，是攻击阶段里每个角色各自的贡献
 */
export function tallyScenario(scenario, action) {
  const total = new TargetedContributions();
  const chainBurst = new TargetedContributions();
  const actors = new Map();
  const actorAt = (pos) => {
    if (!actors.has(pos)) actors.set(pos, { swings: 0, caCount: 0, dealt: new TargetedContributions() });
    return actors.get(pos);
  };

  let source = INITIAL_SOURCE[action] ?? 'other';
  let actor = null;
  let swing = 0;
  const addHits = (rawHits, hitSource, commandColor, extra) => {
    total.addHits(rawHits, hitSource, commandColor);
    if (hitSource === 'chain') chainBurst.addHits(rawHits, hitSource, commandColor);
    else actor?.dealt.addHits(rawHits, hitSource, commandColor, extra);
  };
  const countActor = (key) => {
    total.shared[key] += 1;
    actor.dealt.shared[key] += 1;
  };

  for (const entry of scenario) {
    // 攻击之后轮到敌人行动，预兆在这时结算，后面的伤害不再计入。
    if (action === 'attack' && isBossActing(entry)) break;

    switch (entry.cmd) {
      case 'attack': {
        if (entry.from !== 'player') break;
        const swings = toEntries(entry.damage);
        actor = actorAt(Number(entry.pos));
        for (const [, hits] of swings) {
          // 同一击里有攻击本身和追击，编上号才分得出哪些是一起的。
          swing += 1;
          addHits(toList(hits), 'attack', entry.color, entry.companion_weapon_flag ? {} : { swing });
        }
        source = 'other';
        // 一次连击可能拆成几条指令，每条只带自己是第几击，所以只在第一击时统计。
        if (swings[0]?.[0] === 0 && !entry.companion_weapon_flag) {
          const count = Number(entry.total_attack_num ?? swings.length);
          actor.swings += count;
          countActor('attackAction');
          if (count >= 3) countActor('ta');
        }
        break;
      }
      case 'special':
      case 'special_npc':
        actor = actorAt(Number(entry.pos));
        addHits(nestedHits(entry), 'ca', entry.color);
        source = 'other';
        if (!entry.is_summon) {
          actor.caCount += 1;
          countActor('caCount');
          countActor('attackAction');
        }
        break;
      case 'chain_cutin':
        total.shared.chainBurst += 1;
        chainBurst.shared.chainBurst += 1;
        source = 'chain';
        actor = null;
        break;
      case 'ability':
        if (entry.to === 'boss') break;
        source = 'skill';
        if (action === 'attack' && entry.pos !== undefined) actor = actorAt(Number(entry.pos));
        break;
      case 'summon':
        addHits(nestedHits(entry), 'summon', entry.color);
        source = 'summon';
        break;
      case 'damage':
      case 'loop_damage':
        if (entry.to === 'boss') addHits(toList(entry.list).flat(), source, entry.color);
        break;
      case 'message':
        for (const [pos, messages] of toEntries(entry.data?.boss)) {
          countMessages(messages, total.boss(pos));
          if (actor) countMessages(messages, actor.dealt.boss(pos));
        }
        break;
      case 'heal':
        if (entry.to === 'player') total.shared.heal += 1;
        break;
    }
  }
  return { total, actors, chainBurst };
}
