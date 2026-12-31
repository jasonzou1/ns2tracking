/**
 * 预兆的重要程度。budget 是扛得住的时候最多愿意花多少代价去解，尺度见 solver.js 里的代价。
 */
export const LEVELS = {
  must: { label: '必解', rank: 3, budget: Infinity },
  should: { label: '建议解', rank: 2, budget: 8 },
  optional: { label: '顺手解', rank: 1, budget: 2 },
  skip: { label: '不用解', rank: 0, budget: 0.2 },
};
