/**
 * 这回合能打多少：现在按攻击的预测，以及照方案打完的预测。
 */
import { card, foldable, h, table } from './dom.js';
import { withImages } from './game-image.js';

/** 「3620 万～3920 万」整段放在一行，不在数字和「万」中间断开。 */
const unbroken = (text) => h('span', { className: 'whole' }, text);

const describeReach = ({ percent, chance }) => (chance === null ? `会打到 HP ${percent}%` : `约 ${chance}% 的机会打到 HP ${percent}%`);

function describeLeft({ hpAfter, winChance }) {
  if (winChance === 100) return '应该能打倒敌人';
  if (winChance !== null) return `约 ${winChance}% 的机会打倒敌人`;
  return `敌人剩约 ${hpAfter}%`;
}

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
    h('p', {}, '照这样打预计造成 ', h('strong', {}, damage), ' 伤害', range && unbroken(`（${range}）`), hpAfter !== null && `，${describeLeft(outlook)}`),
    renderCrossed(crossed),
  );
}

/** 开关奥义之后的另一种结果。 */
function renderOther(other, isCrossingNow) {
  const { caOn, damage, hpAfter, winChance, crossed } = other;
  const [line] = crossed;
  const reach = line ? `，${describeReach(line)}` : isCrossingNow && winChance !== 100 ? '，不会过线' : '';
  return h('p', { className: 'muted' }, `${caOn ? '打开' : '关掉'}奥义的话：${damage}`, hpAfter !== null && `，${describeLeft(other)}`, reach);
}

function renderMembers({ members, chain, after }) {
  const names = withImages(members);
  const rows = members.map(({ move, damage, basis }, i) => [names[i], move, damage, basis]);
  if (chain) rows.push(['奥义连锁', '', chain, '']);
  if (after) rows.push(['敌人行动后', '被动、持续伤害', after, '']);
  return table(['角色', '动作', '平均伤害', '依据'], rows);
}

/** 「现在按攻击」卡片。 */
export function renderAttack(attack, actions) {
  if (!attack) {
    return card('attack', h('h2', {}, '现在按攻击'), h('p', { className: 'detail' }, '这队人还没有攻击记录，打过一回合，或者在游戏里打开过这支队伍的编队页，就能预测伤害。'));
  }
  const { damage, range, hpAfter, crossed, other, doubt } = attack;
  return card(
    'attack',
    h('div', { className: 'total' }, h('h2', {}, '现在按攻击'), h('strong', {}, damage), hpAfter !== null && h('span', {}, describeLeft(attack))),
    range && h('p', { className: 'detail' }, '八成的情况在 ', unbroken(range), '，只算自己打的'),
    renderCrossed(crossed),
    other && renderOther(other, crossed.length > 0),
    foldable(actions, 'attack-members', '每个人打多少', renderMembers(attack)),
    doubt && h('p', { className: 'note' }, doubt),
  );
}
