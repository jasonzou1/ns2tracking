/**
 * 伤害计算器：给定队伍、武器盘、敌人和增减益，算出一下打多少、几回合一共打多少。
 * 和战斗中的预测不同，这里全按公式算，所以没进战斗也能比较两套配置。
 */
import { adjust, BONUSES, combine, echoesOf } from './bonuses.js';
import { chainDamage, critFactor, hitBeforeCap, MATCHUPS, rawOf, rollOf, strikeDamage } from './formula.js';
import { simulate, summarize } from './simulate.js';
import { labelOf, skillList } from './skill-kinds.js';
import { chargeStrike, normalStrike, reachOf, skillStrike } from './strikes.js';
import { amountsOf, isKnownAt } from './weapon-skills.js';

const FULL_CHARGE = 100;
/** 给武器技能排序时，每种技能一共模拟这么多回合。前后用的是同一串随机数，差别误差在 0.5 个百分点以内。 */
const RANKING_TURNS = 3000;
/** 编成页的预测伤害按训练木人算。 */
const DUMMY_DEFENSE = 10;

/**
 * @typedef {import('./bonuses.js').Totals} Totals
 *
 * @typedef {object} Member 一个前排角色
 * @property {string} id
 * @property {string} name
 * @property {number} power        攻击力是主角的百分之几
 * @property {number} da           自己的二连率，不含武器和增益
 * @property {number} ta
 * @property {number} charge       开始时的奥义槽
 * @property {{potency: import('./strikes.js').Potency|null, damage?: number}} ca 不知道倍率时 potency 是 null，用 damage：实战里的平均伤害
 * @property {MemberSkill[]} skills 转好就用
 *
 * @typedef {object} MemberSkill
 * @property {number} recastMax
 * @property {{self: number, party: number}} charge
 * @property {import('../skill-parser.js').Reach|null} ta
 * @property {import('../skill-parser.js').Reach|null} instantCa
 * @property {import('../skill-parser.js').Reach|null} [caRepeat] 下一次奥义再发动一次
 * @property {{reach: import('../skill-parser.js').Reach, count: number}|null} [multiAttack]
 * @property {(import('./strikes.js').Potency & {hits: number})|null} potency 倍率、上限、打几下；不知道的是 null
 * @property {number} damage 不知道倍率时用这个数：实战里的平均伤害
 *
 * @typedef {object} Setup 一支队伍和它的武器盘
 * @property {number} attack 主角的攻击力
 * @property {Totals} weapons 武器技能的合计
 * @property {Member[]} members 第一个是主角
 *
 * @typedef {object} Conditions 打谁、身上有什么
 * @property {keyof MATCHUPS} matchup
 * @property {number} defense
 * @property {number} defenseDown
 * @property {'low'|'high'|'none'} [ceiling] 单次伤害封顶，见 curves.js 的 CEILINGS
 * @property {number} [taken] 敌人身上「受到的伤害增加」的合计
 * @property {Totals} buffs
 * @property {number} turns
 */

function strikesOf({ attack }, member, bonuses, enemy) {
  const raw = hitBeforeCap({ attack: (attack * member.power) / 100, bonuses, ...enemy });
  const skill = (potency) => skillStrike(raw, potency, bonuses, enemy);
  /** 追加伤害都按技能的上限和加成算。 */
  const more = ({ more: parts = [] }) => parts.map(({ hits, ...part }) => ({ hits, strike: skill(part) }));
  return {
    normal: normalStrike(raw, bonuses, enemy),
    /** 不知道倍率的是 null。 */
    charged: member.ca.potency && chargeStrike(raw, member.ca.potency, bonuses, enemy),
    chargedMore: more(member.ca.potency ?? {}),
    /** 和 member.skills 一一对应，不知道倍率的是 null。 */
    skills: member.skills.map(({ potency }) => potency && { ...skill(potency), more: more(potency) }),
  };
}

/** 武器盘加上增益。追击各打各的，不能合成一下。 */
const totalsOf = (/** @type {Totals} */ weapons, /** @type {Totals} */ buffs) => ({ ...combine(weapons, buffs), echoes: [...echoesOf(weapons), ...echoesOf(buffs)] });

export const critChanceOf = ({ crit = 0 }, matchup) => (critFactor(matchup) > 1 ? Math.min(1, crit / 100) : 0);

/* ---------- 模拟用的队伍 ---------- */

const MAX_SWINGS = 3;
/**
 * 每次出手都掷同样多的骰子：一个决定打几下，每一下再各要两个（浮动、暴击）。
 * 这样比较两套配置时，随机的部分能对上，差别只来自配置本身。
 */
const throwDice = (random) => ({
  combo: random(),
  hits: Array.from({ length: MAX_SWINGS }, () => ({ roll: rollOf(random), luck: random() })),
});

const critical = (strike, matchup) => ({ ...strike, raw: strike.raw * critFactor(matchup) });

/** 一下平均打多少：不算随机浮动，暴击按机会平均。 */
const typicalDamage = (strike, critChance, matchup) => strikeDamage(strike) * (1 - critChance) + strikeDamage(critical(strike, matchup)) * critChance;

/** 主要那一下以外的追加伤害，加上固定的伤害。 */
const extraDamage = ({ flat = 0 }, more, critChance, matchup) => more.reduce((sum, { hits, strike }) => sum + hits * typicalDamage(strike, critChance, matchup), flat);

/** 用一次技能平均打多少。 */
const typicalUse = ({ potency, damage }, strike, critChance, matchup) =>
  strike ? potency.hits * typicalDamage(strike, critChance, matchup) + extraDamage(potency, strike.more, critChance, matchup) : damage;

/** 打两下、三下的机会，0～1。游戏先判定三连，没中再判定二连。 */
export function comboOdds(da, ta) {
  const triple = Math.min(1, ta / 100);
  return { triple, double: (1 - triple) * Math.min(1, da / 100) };
}

/** @param {number} combo 0～1 的随机数 */
export function countSwings(combo, { triple, double }) {
  if (combo < triple) return 3;
  return combo < triple + double ? 2 : 1;
}

function toActor(member, isLeader, setup, bonuses, enemy) {
  const { normal, charged, chargedMore, skills } = strikesOf(setup, member, bonuses, enemy);
  const { da = 0, ta = 0 } = bonuses;
  const odds = comboOdds(member.da + da, member.ta + ta);
  const critChance = critChanceOf(bonuses, enemy.matchup);
  const caExtra = charged ? extraDamage(member.ca.potency, chargedMore, critChance, enemy.matchup) : 0;
  const strike = (base, { roll, luck }) => strikeDamage(luck < critChance ? critical(base, enemy.matchup) : base, roll);
  return {
    charge: member.charge,
    chargeMax: FULL_CHARGE,
    caCost: FULL_CHARGE,
    caAllowed: true,
    isLeader,
    attack(random, sureTa) {
      const { combo, hits } = throwDice(random);
      const swings = sureTa ? MAX_SWINGS : countSwings(combo, odds);
      return { swings, damage: hits.slice(0, swings).reduce((sum, hit) => sum + strike(normal, hit), 0) };
    },
    ca(random) {
      const [hit] = throwDice(random).hits;
      return charged ? strike(charged, hit) + caExtra : member.ca.damage * hit.roll;
    },
    skills: member.skills.map((skill, i) => {
      const damage = typicalUse(skill, skills[i], critChance, enemy.matchup);
      return { ...skill, recast: 0, damage: () => damage };
    }),
  };
}

function runTeam(setup, { buffs, turns, ...enemy }, runs) {
  const bonuses = totalsOf(setup.weapons, buffs);
  const { chainCap: capUp = 0, chainDamage: damageUp = 0, chainAmplify: amplify = 0, supplement = 0 } = bonuses;
  const actors = setup.members.map((member, i) => toActor(member, i === 0, setup, bonuses, enemy));
  const chain = (random, dealt) => chainDamage(dealt, enemy.matchup, { capUp, damageUp, amplify, taken: enemy.taken, supplement });
  return simulate({ actors, chain }, { turns, runs });
}

/* ---------- 结果 ---------- */

/**
 * 每个人普攻、奥义、用技能各打多少，按平均的情况算。
 * @param {Setup} setup
 * @param {Omit<Conditions, 'turns'>} conditions
 */
export function typicalHits(setup, { buffs, ...enemy }) {
  const { matchup } = enemy;
  const bonuses = totalsOf(setup.weapons, buffs);
  const { da = 0, ta = 0 } = bonuses;
  const critChance = critChanceOf(bonuses, matchup);
  const typical = (strike) => typicalDamage(strike, critChance, matchup);
  return setup.members.map((member) => {
    const { normal, charged, chargedMore, skills } = strikesOf(setup, member, bonuses, enemy);
    const { triple, double } = comboOdds(member.da + da, member.ta + ta);
    return {
      hit: typical(normal),
      hitReach: reachOf(normal),
      /** 普攻一轮平均打多少，连击算在内。 */
      round: typical(normal) * (1 + double + 2 * triple),
      caHit: charged ? typical(charged) + extraDamage(member.ca.potency, chargedMore, critChance, matchup) : member.ca.damage,
      caReach: charged ? reachOf(charged) : 0,
      /** 每个技能用一次打多少。 */
      skillUses: skills.map((strike, slot) => ({
        damage: typicalUse(member.skills[slot], strike, critChance, matchup),
        reach: strike ? reachOf(strike) : 0,
      })),
    };
  });
}

/**
 * @param {Setup} setup
 * @param {Conditions} conditions
 */
export function calculate(setup, conditions) {
  const result = runTeam(setup, conditions);
  return {
    /** turns 回合的总伤害，八成的情况落在 low～high 之间。 */
    total: summarize(result.cumulative.at(-1)),
    /** 后面几项是 turns 回合里平均各打了多少。 */
    members: typicalHits(setup, conditions).map((hits, i) => ({ ...hits, ...result.actors[i] })),
    chain: result.chain,
    turns: conditions.turns,
  };
}

const averageOf = (setup, conditions) =>
  summarize(runTeam(setup, conditions, Math.ceil(RANKING_TURNS / conditions.turns)).cumulative.at(-1)).average;

/** 拿来比的：常见的武器技能，每种只取最常用的大小。全部都比的话太长，也要算很久。 */
const RANKED = [
  ...['might-big', 'might-big-ii', 'might-massive', 'majesty-big', 'celere-big', 'tyranny-massive', 'progression-big', 'stamina-big', 'enmity-big', 'verity-big', 'trium-medium', 'deathstrike-big', 'sentence-big'].map((id) => `normal-${id}`),
  ...['might-medium', 'might-big', 'majesty-medium', 'celere-medium', 'progression-big', 'stamina-big', 'enmity-big', 'verity-big', 'trium-big', 'glory-medium'].map((id) => `magna-${id}`),
  ...['ex-might-big', 'ex-might-unworldly', 'quintessence', 'strike', 'arts', 'excelsior', 'fixed-pact', 'fixed-crux'],
];

/**
 * 每种武器技能再加一个，总伤害能提升百分之几，从高到低排。这个技能等级没有数据的不列。
 * @param {Setup} setup
 * @param {Conditions} conditions
 * @param {{level: number, hpPercent: number, aura: {normal: number, magna: number}}} situation
 * @returns {{id: string, label: string, amounts: Totals, hp: number, gain: number}[]} hp 是最大 HP 一起变多少，不影响伤害
 */
export function rankSkills(setup, conditions, situation) {
  const before = averageOf(setup, conditions);
  // 进境每回合都在变，取这几回合正中间的。
  const at = { ...situation, turn: (conditions.turns + 1) / 2 };
  return RANKED.map((id) => skillList().get(id))
    .filter((skill) => isKnownAt(skill, at.level))
    .map((skill) => {
      const { hp = 0, ...given } = amountsOf(skill, at);
      const amounts = Object.fromEntries(Object.entries(given).filter(([key]) => BONUSES[key]));
      const after = averageOf({ ...setup, weapons: adjust(setup.weapons, amounts) }, conditions);
      return { id: skill.id, label: labelOf(skill), amounts, hp, gain: (after / before - 1) * 100 };
    })
    .sort((a, b) => b.gain - a.gain);
}

/* ---------- 编成页的预测伤害 ---------- */

/** 编成页的预测伤害：主角普攻一下打训练木人，连击、追击和浮动都不算。暴击率满 100% 时才算暴击。 */
function assumedStrike(attack, weapons, matchup) {
  const raw = hitBeforeCap({ attack, bonuses: weapons, matchup, defense: DUMMY_DEFENSE });
  return normalStrike(raw * (weapons.crit >= 100 ? critFactor(matchup) : 1), { ...weapons, echo: 0 });
}

/** 按公式算出来的预测伤害，用来和编成页显示的核对。 */
export const assumedDamage = ({ attack, weapons }, matchup) => strikeDamage(assumedStrike(attack, weapons, matchup));

/** 衰减之前的伤害。已经顶到上限时，攻击力翻倍数字也几乎不动，反推不出来，返回 null。 */
function solveRaw(damage, strike) {
  const raw = rawOf(damage, strike);
  return reachOf({ ...strike, raw }) < 1 ? raw : null;
}

/**
 * 从编成页的两个预测伤害反推主角的攻击力，以及属性攻击一共加了多少（页面上没有直接写）。
 * 武器技能的合计没填全也没关系，差的部分会算进攻击力里，乘出来的伤害不变。
 * @param {{strong: number, even: number}} estimate 打有利属性、打普通属性
 * @param {Totals} weapons
 * @param {number} [element] 玩家自己填的属性攻击，填了就不再反推
 * @returns {{attack: number|null, element: number|null}} 反推不出来的是 null
 */
export function solveEstimate({ strong, even }, weapons, element) {
  // 攻击力 10 打防御值 10，得到的正好是各项加成的乘积。攻击力先进位到 10 的倍数才参与计算，所以也只能反推到十位。
  const unit = (matchup, percent) => assumedStrike(10, { ...weapons, element: percent }, matchup);
  const rawEven = solveRaw(even, unit('even', 0));
  if (rawEven === null || !(even > 0)) return { attack: null, element: null };

  let percent = element ?? null;
  const rawStrong = percent === null ? solveRaw(strong, unit('strong', 0)) : null;
  if (rawStrong !== null) {
    // 有利比普通多了 0.5 份：strong : even = (1.5 + e) : (1 + e)。
    const perCrit = rawStrong / (weapons.crit >= 100 ? critFactor('strong') : 1);
    const share = (perCrit - rawEven) / 0.5;
    percent = share > 0 ? Math.max(0, Math.round((rawEven / share - 1) * 1000) / 10) : null;
  }
  return { attack: Math.round(rawEven / unit('even', percent ?? weapons.element ?? 0).raw) * 10, element: percent };
}
