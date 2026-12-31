/**
 * 战斗记录：把引擎给出的画面写成一行行文字，打完之后再做个总结。
 */
import { formatCount } from '../labels.js';

/**
 * @typedef {import('./battle/fight.js').Frame} Frame
 * @typedef {{unit?: number, foe?: number, text: string}} Line
 */

const EVERYONE = 'everyone';
const signed = (value) => `${value < 0 ? '-' : '+'}${Math.abs(value)}%`;

/** 同一个对象身上发生的事，写成一句话。 @param {object[]} pops */
function describePops(pops) {
  const damages = new Map();
  const texts = [];
  let healed = 0;
  for (const { kind, value, note = '', text, blocked } of pops) {
    if (kind === 'damage') damages.set(note, [...(damages.get(note) ?? []), value]);
    else if (kind === 'heal') healed += value;
    else if (kind === 'charge') texts.push(`奥义槽 ${signed(value)}`);
    else if (kind === 'status') texts.push(blocked ? `${text}（${blocked}）` : text);
    else if (kind === 'note') texts.push(`没模拟：${text}`);
    else texts.push(text);
  }
  const hits = [...damages].map(([note, values]) => {
    const total = formatCount(values.reduce((sum, value) => sum + value, 0));
    return [note, values.length > 1 ? `${values.length} 下共 ${total}` : total].filter(Boolean).join(' ');
  });
  // 同样的字连续出现好几次，写成「回避 ×3」。
  const counted = [...new Set(texts)].map((text) => [text, texts.filter((other) => other === text).length]);
  return [...hits, healed > 0 && `回复 ${formatCount(healed)}`, ...counted.map(([text, count]) => (count > 1 ? `${text} ×${count}` : text))].filter(Boolean).join('、');
}

/**
 * 一个画面写成一条记录。
 * @param {import('./setup.js').Setup} setup
 * @param {Frame} frame
 * @returns {{kind: string, actor: string, title: string, isFoe: boolean, lines: {who: string, isFoe: boolean, text: string}[]}}
 */
export function describeFrame({ units, foes }, { kind, title, by, pops, bars }) {
  const nameOf = ({ side, index }) => (side === 'ally' ? units : foes)[index].name;
  const groups = new Map();
  for (const pop of pops) {
    // 「没模拟」说的是这个技能，不是某个人，单独写一行。
    const key = pop.on && pop.kind !== 'note' ? `${pop.on.side}:${pop.on.index}` : EVERYONE;
    groups.set(key, [...(groups.get(key) ?? []), pop]);
  }
  const lines = [];
  for (const [key, own] of groups) {
    const on = key === EVERYONE ? null : own[0].on;
    const isFoe = on?.side === 'foe';
    const text = describePops(own);
    // 好几个人身上发生了同样的事，合成一行。
    const same = !isFoe && key !== EVERYONE && lines.find((line) => !line.isFoe && line.text === text);
    if (same) same.names.push(nameOf(on));
    else lines.push({ names: on ? [nameOf(on)] : [], isFoe, text });
  }
  const front = bars?.front.filter((index) => index !== null).length ?? 0;
  return {
    kind,
    actor: by ? nameOf(by) : '',
    title,
    isFoe: by?.side === 'foe',
    lines: lines.map(({ names, isFoe, text }) => ({
      who: names.length > 1 && names.length === front ? '全队' : names.join('、'),
      isFoe,
      text,
    })),
  };
}

/** 一次操作的记录。什么都没发生的画面不写，免得刷屏。 @param {Frame[]} frames */
export const describeFrames = (setup, frames) =>
  frames
    .filter(({ kind, pops }) => pops.length > 0 || !['turnEnd', 'passive', 'rule'].includes(kind))
    .map((frame) => describeFrame(setup, frame));

/* ---------- 总结 ---------- */

const SOURCE_LABELS = { attack: '普攻', ca: '奥义', skill: '技能', chain: '连锁', summon: '召唤', other: '其他' };
const sum = (values) => values.reduce((total, value) => total + value, 0);

/** 打完或者打到一半的总结：每个人打了多少、每个预兆的结局。 */
export function summarize({ units, foes }, state) {
  const rows = [...units.map(({ name }, i) => ({ name, dealt: state.units[i].dealt })), { name: '全队（连锁、FC）', dealt: state.shared }]
    .map(({ name, dealt }) => ({ name, total: sum(Object.values(dealt)), parts: dealt }))
    .filter(({ total }) => total > 0);
  const total = sum(rows.map((row) => row.total));
  return {
    turn: state.turn,
    total,
    rows: rows
      .sort((a, b) => b.total - a.total)
      .map(({ name, total: own, parts }) => ({
        name,
        total: own,
        share: own / total,
        parts: Object.entries(parts)
          .sort(([, a], [, b]) => b - a)
          .map(([source, value]) => ({ label: SOURCE_LABELS[source] ?? source, value, share: value / own })),
      })),
    omens: state.foes
      .flatMap(({ history }, index) => history.map(({ turn, move, isCancelled }) => ({ turn, name: foes[index].moves[move].name, isCancelled })))
      .sort((a, b) => a.turn - b.turn),
  };
}
