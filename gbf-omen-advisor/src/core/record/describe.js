/**
 * 把战斗记录写成文字：面板上一行一行显示，也可以整场复制出去。
 */
import { formatDuration } from '../clock.js';
import { formatCount, formatDamage } from '../labels.js';
import { LEADER_NAME } from '../party.js';
import { summarizeBattle } from './battles.js';

export const RESULT_LABELS = { win: '打赢了', lose: '全灭', over: '已经结束' };
const OMEN_RESULTS = { cancelled: '解掉了', fired: '没解掉' };

/** 做了什么，不含伤害。 @param {import('./battles.js').Deed} deed @param {import('./battles.js').Fighter[]} fighters */
export function describeDeed({ kind, name, by, to = [] }, fighters) {
  const target = to.length > 0 ? ` → ${to.join('、')}` : '';
  switch (kind) {
    case 'attack':
      return '攻击';
    case 'fatalChain':
      return 'FC';
    case 'summon':
      return `召唤 ${name ?? ''}`.trim();
    case 'skill':
      return `${fighters[by]?.name || LEADER_NAME}「${name || '技能'}」${target}`;
    case 'potion':
      return `${name}${target}`;
    case 'item':
      return `道具${target}`;
    case 'recovery':
      return '全员复活';
    default:
      return '特殊计量';
  }
}

/** 一次攻击打出了什么。 @param {import('./deeds.js').Deeds['strike']} strike */
export const describeStrike = ({ hits, total, ca, skill, charges }) =>
  [`命中 ${hits} 次`, `合计 ${formatDamage(total || 0)}`, charges > 0 && `奥义 ${charges} 个 ${formatDamage(ca || 0)}`, skill > 0 && `技能 ${formatDamage(skill)}`].filter(Boolean).join(' · ');

/** @param {import('./battles.js').TurnRecord} turn @param {import('./battles.js').Fighter[]} fighters */
export function describeTurn({ turn, hpPercent, isCaLocked, guards, omens }, fighters) {
  const states = [isCaLocked && '奥义关', guards.length > 0 && `防御：${guards.map((i) => fighters[i]?.name).join('、')}`].filter(Boolean);
  return {
    title: `第 ${turn} 回合 · HP ${Math.round(hpPercent * 10) / 10}%`,
    states: states.join(' · '),
    omens: omens.map(({ name, texts, result }) => ({ text: `${name || '预兆'}：${texts.join(' / ') || '没有写条件'}`, result, label: OMEN_RESULTS[result] ?? '' })),
  };
}

/** 「第 3 名（共 12 人，占 14%）」，没有排名时是空的。 @param {import('./battles.js').BattleRecord} record */
const describePlace = ({ standing }) => standing && `第 ${standing.place} 名（共 ${standing.of} 人${standing.share === null ? '' : `，占 ${Math.round(standing.share)}%`}）`;

/** 整场战斗写成文字，方便贴到别处。 @param {import('./battles.js').BattleRecord} record */
export function battleAsText(record) {
  const { damage, elapsed, speed, fighters, shared } = summarizeBattle(record);
  const head = [record.name, formatDuration(elapsed), `伤害 ${formatDamage(damage || 0)}`, speed && `每分钟 ${formatDamage(speed)}`, record.honor > 0 && `贡献 ${formatCount(record.honor)}`, describePlace(record), record.isSolo && '单人'];
  const people = [...fighters.filter(({ isFront, totalDealt }) => isFront || totalDealt > 0).map(({ name, totalDealt }) => [name, totalDealt]), ...shared.map(({ label, value }) => [label, value])];
  const turns = record.turns.flatMap((turn) => {
    const { title, states, omens } = describeTurn(turn, record.fighters);
    return [
      '',
      [title, states].filter(Boolean).join(' · '),
      ...omens.map(({ text, label }) => `  预兆 ${text}${label && `（${label}）`}`),
      ...turn.actions.map((deed) => `  ${describeDeed(deed, record.fighters)}${deed.damage > 0 ? `（${formatDamage(deed.damage)}）` : ''}`),
    ];
  });
  return [head.filter(Boolean).join(' · '), ...people.map(([name, value]) => `  ${name}：${value > 0 ? formatDamage(value) : 0}`), ...turns].join('\n');
}
