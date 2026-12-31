/**
 * 伤害衰减。单次伤害超过几条线之后，超出的部分会打折，越高折得越狠，最后几乎不再增长，
 * 也就是玩家说的「上限」。「上限提升」是把这几条线整体往上推。数值来源见 README。
 */

/** 每一档是 [从多少伤害开始, 超出的部分保留多少]。 */
export const CURVES = {
  attack: [[300_000, 0.8], [400_000, 0.6], [500_000, 0.05], [600_000, 0.01]],
  /** 绝大多数角色的奥义。 */
  ca: [[1_500_000, 0.6], [1_700_000, 0.3], [1_800_000, 0.05], [2_500_000, 0.01]],
  /** 最终上限解放的十天众。 */
  caEternal: [[1_800_000, 0.6], [2_000_000, 0.3], [2_200_000, 0.05], [3_000_000, 0.01]],
  /** 超限的十天众。 */
  caTranscended: [[2_100_000, 0.6], [2_300_000, 0.3], [2_500_000, 0.05], [3_300_000, 0.01]],
  /** 奥义连锁，按几个人一起放。 */
  chain2: [[1_000_000, 0.6], [1_200_000, 0.3], [1_300_000, 0.05], [1_500_000, 0.01]],
  chain3: [[1_250_000, 0.6], [1_450_000, 0.3], [1_500_000, 0.05], [2_000_000, 0.01]],
  chain4: [[1_500_000, 0.6], [1_700_000, 0.3], [1_800_000, 0.05], [2_500_000, 0.01]],
};

/**
 * @param {number} raw   没打折的伤害
 * @param {number[][]} curve
 * @param {number} [capUp] 上限提升，0.2 表示 +20%
 */
export function attenuate(raw, curve, capUp = 0) {
  const scale = 1 + capUp;
  let dealt = 0;
  let from = 0;
  let keep = 1;
  for (const [line, next] of curve) {
    if (raw <= line * scale) break;
    dealt += (line * scale - from) * keep;
    from = line * scale;
    keep = next;
  }
  return dealt + (raw - from) * keep;
}

/** 几乎不再增长的那个数值，即通常说的「上限」。 */
export const softCap = (curve, capUp = 0) => attenuate(curve.at(-1)[0] * (1 + capUp), curve, capUp);
