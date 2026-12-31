/**
 * 这回合能打多少：现在按攻击的预测，以及照方案打完的预测。
 */
import { card, foldable, h } from './dom.js';

const describeReach = ({ percent, chance }) => (chance === null ? `会打到 HP ${percent}%` : `约 ${chance}% 的机会打到 HP ${percent}%`);
const describeLeft = (hpAfter) => (hpAfter === 0 ? '应该能打倒敌人' : `敌人剩约 ${hpAfter}%`);

const renderCrossed = (crossed) =>
  crossed.map(({ percent, chance, names, isDangerous }) =>
    h(
      'p',
      { className: isDangerous ? 'bad' : 'warn' },
      `${describeReach({ percent, chance })}，触发「${names.join('」「')}」。`,
      isDangerous && '到时候估计解不掉，可以先收着打，等技能转好再过线。',
    ),
  );

/** 照方案打完的一句话预测，放在方案下面。 */
export function renderOutlook(outlook) {
  if (!outlook) return null;
  const { damage, range, hpAfter, crossed } = outlook;
  return h(
    'div',
    { className: 'outlook' },
    h('p', {}, '照这样打预计造成 ', h('strong', {}, damage), ' 伤害', range && `（${range}）`, hpAfter !== null && `，${describeLeft(hpAfter)}`),
    renderCrossed(crossed),
  );
}

/** 开关奥义之后的另一种结果。 */
function renderOther({ caOn, damage, hpAfter, crossed }, isCrossingNow) {
  const [line] = crossed;
  const reach = line ? `，${describeReach(line)}` : isCrossingNow ? '，不会过线' : '';
  return h('p', { className: 'muted' }, `${caOn ? '打开' : '关掉'}奥义的话：${damage}`, hpAfter !== null && `，${describeLeft(hpAfter)}`, reach);
}

function renderMembers({ members, chain }) {
  const row = (...cells) => h('tr', {}, cells.map((cell, i) => h(i === 0 ? 'th' : 'td', i === 0 ? { scope: 'row' } : {}, cell)));
  return h(
    'table',
    {},
    h('thead', {}, h('tr', {}, ['角色', '动作', '平均伤害', '依据'].map((title) => h('th', { scope: 'col' }, title)))),
    h('tbody', {}, members.map(({ name, move, damage, basis }) => row(name, move, damage, basis)), chain && row('奥义连锁', '', chain, '')),
  );
}

/** 「现在按攻击」卡片。 */
export function renderAttack(attack, actions) {
  if (!attack) {
    return card('attack', h('h2', {}, '现在按攻击'), h('p', { className: 'detail' }, '这队人还没有攻击记录，打过一回合后就能预测伤害。'));
  }
  const { damage, range, hpAfter, crossed, other, doubt } = attack;
  return card(
    'attack',
    h('h2', {}, '现在按攻击'),
    h('p', { className: 'total' }, h('strong', {}, damage), hpAfter !== null && h('span', {}, describeLeft(hpAfter))),
    range && h('p', { className: 'detail' }, `八成的情况落在 ${range}，只算你自己打的`),
    renderCrossed(crossed),
    other && renderOther(other, crossed.length > 0),
    foldable(actions, 'attack-members', '每个人打多少', renderMembers(attack)),
    doubt && h('p', { className: 'note' }, doubt),
  );
}
