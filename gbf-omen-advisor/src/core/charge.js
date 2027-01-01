/**
 * 奥义槽：平常涨多少，每个人实际涨得有多快。
 *
 * 武器技能和状态会让奥义槽涨得比平常快，接口不说快多少，但每次涨到多少都写着，和平常的一比就知道。
 */

/** 每一击各增加多少奥义槽：单次 10%，二连 22%，三连 37%。 */
const CHARGE_BY_SWING = [10, 12, 15];
/** 有人放了奥义，其他人奥义槽 +10%（所以 100/90/80/70 就能四连）；这回合自己已经放过的不涨。 */
export const CHAIN_CHARGE = 10;

/** 奥义槽够用两次（上限 200% 的人攒满了）时，一次出手连放两次。 @returns {number} 这次出手放几次奥义 */
export const castsOf = (charge, cost) => Math.min(2, Math.floor(charge / cost));

const RECENT_GAINS = 5;

/** 三连击两轮的话，充能也算两轮。 */
export function chargeFrom(swings) {
  let gained = 0;
  for (let i = 0; i < swings; i += 1) gained += CHARGE_BY_SWING[i % CHARGE_BY_SWING.length];
  return gained;
}

/**
 * 被敌人打中一下平常涨多少：每少掉最大 HP 的 2% 涨 1，零头也算 1；躲开、挡下的不涨。
 * 实战记录里 1.4%～3.9% 的普攻和 52%～54% 的大招都对得上。
 */
export const chargeFromHurt = (damage, hpMax) => Math.ceil((damage / hpMax) * 50);

/** 平常涨 usual 的，涨得快或慢 rate 倍时实际涨多少，小数进位。技能给的奥义槽也一样。 */
export const scaleCharge = (usual, rate) => Math.ceil(Number((usual * rate).toFixed(6)));

/**
 * 一次行动里，各人的奥义槽涨的是平常的几倍。涨满了的看不出来，不算。
 * @param {object[]} scenario
 * @param {({charge: number, chargeMax: number}|undefined)[]} front 行动之前，以前排位置为下标
 * @returns {{pos: number, ratio: number}[]}
 */
export function measureGains(scenario, front) {
  const charges = front.map((member) => member?.charge ?? 0);
  const released = new Set();
  const found = [];
  /** 刚才那次出手平常会让谁涨多少；每人只看它之后的第一次变化，后面的是别的效果给的。 */
  let usual = new Map();
  for (const entry of scenario) {
    const pos = Number(entry.pos);
    if (entry.cmd === 'attack' && entry.from === 'player') {
      usual = new Map([[pos, chargeFrom(Number(entry.total_attack_num ?? 0))]]);
    } else if ((entry.cmd === 'special' || entry.cmd === 'special_npc') && !entry.is_summon) {
      released.add(pos);
      usual = new Map(front.flatMap((_, other) => (released.has(other) ? [] : [[other, CHAIN_CHARGE]])));
    } else if (entry.cmd === 'chain_cutin' || entry.cmd === 'turn') {
      usual = new Map();
    } else if (entry.cmd === 'recast' && entry.to === 'player' && front[pos]) {
      const value = Number(entry.value);
      const gain = value - charges[pos];
      if (usual.get(pos) > 0 && gain > 0 && value < front[pos].chargeMax) found.push({ pos, ratio: gain / usual.get(pos) });
      usual.delete(pos);
      charges[pos] = value;
    }
  }
  return found;
}

/** 只留最近几次。 */
export const keepGains = (known, ratio) => [...known, ratio].slice(-RECENT_GAINS);

/** 涨得有多快，1 是平常的速度。偶尔有别的效果混进来，所以取中位数。 */
export function chargeRate({ chargeGains = [] }) {
  const sorted = chargeGains.toSorted((a, b) => a - b);
  return sorted.length > 0 ? sorted[Math.floor((sorted.length - 1) / 2)] : 1;
}
