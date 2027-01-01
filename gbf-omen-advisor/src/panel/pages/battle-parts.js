/**
 * 战斗页和战斗记录共用的部分：每个人打了多少、挨了多少。
 */
import { formatDamage } from '../../core/labels.js';
import { DEALT_LABELS } from '../../core/record/battles.js';
import { h } from '../dom.js';
import { gameImages } from '../game-image.js';
import { bars, detail, segments } from './parts.js';

const VIEWS = [['total', '合计'], ...Object.entries(DEALT_LABELS), ['taken', '受到']];

function describeFighter({ skills, charges, rates }) {
  const swings = rates && (rates.triple === 100 ? '必三连' : `三连 ${rates.triple}% 二连 ${rates.double}%`);
  return [`技能 ${skills}`, `奥义 ${charges}`, swings].filter(Boolean).join(' · ');
}

/** @param {ReturnType<typeof import('../../core/record/battles.js').summarizeBattle>} summary @param {string} id 用来分开战斗页和记录里各自的选择 */
export function damageChart(summary, { local, set }, id) {
  const view = local[id] ?? 'total';
  const valueOf = (fighter) => (view === 'total' ? fighter.totalDealt : view === 'taken' ? fighter.totalTaken : fighter.dealt[view]);
  const people = summary.fighters.filter((fighter) => fighter.isFront || valueOf(fighter) > 0);
  const faces = gameImages(people);
  const fighters = people.map((fighter, i) => ({ picture: faces[i], label: `${fighter.name}${fighter.isDead ? '（倒下）' : ''}`, value: valueOf(fighter), note: view === 'total' ? describeFighter(fighter) : '', isOff: fighter.isDead }));
  const all = [...fighters, ...(view === 'total' ? summary.shared : [])];
  const sum = all.reduce((total, { value }) => total + value, 0);
  return h(
    'div',
    {},
    segments('看哪种伤害', `${id}-view`, VIEWS, view, (value) => set({ [id]: value })),
    bars(all, (value) => (value > 0 ? formatDamage(value) : '0')),
    view !== 'total' && detail(`合计 ${sum > 0 ? formatDamage(sum) : 0}`),
  );
}
