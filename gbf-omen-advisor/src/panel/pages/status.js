/**
 * 战况：这一场打得怎么样、敌我身上有什么状态、房间里都有谁。
 */
import { hpRatio } from '../../core/battle-state.js';
import { formatDuration } from '../../core/clock.js';
import { formatCount, formatDamage } from '../../core/labels.js';
import { sortStatuses } from '../../core/pages/pins.js';
import { toNumber } from '../../core/pages/read.js';
import { summarizeBattle } from '../../core/record/battles.js';
import { describeStrike } from '../../core/record/describe.js';
import { statusesOf } from '../../core/status-names.js';
import { foldable, h } from '../dom.js';
import { damageChart } from './battle-parts.js';
import { copyButton, countdown, detail, facts, field, note, titled, toggle, waiting } from './parts.js';

/* ---------- 敌人 ---------- */

function bossCard({ state, room, notices }, record, summary, { now, edit }) {
  const boss = state.bosses.find(({ alive }) => alive) ?? state.bosses[0];
  const percent = Math.round(hpRatio(boss) * 10) / 10;
  const { elapsed, speed } = summary;
  const isLive = !state.ended && room?.raidId === state.raidId;
  return titled(
    record.name,
    null,
    now,
    isLive && room.readyAt > now && h('p', { className: 'warn' }, '刚刷新过，还要等 ', countdown(room.readyAt, { isFine: true, done: '0 秒' }), ' 才能行动'),
    h('p', { className: 'total' }, h('strong', {}, `HP ${percent}%`), h('span', { className: 'muted' }, `${formatCount(boss.hp)} / ${formatCount(boss.hpMax)}`)),
    h('progress', { value: percent, max: 100, ariaLabel: `${boss.name}的 HP` }),
    facts(
      [
        ['回合', `第 ${state.turn} 回合`],
        isLive && room.endsAt && ['副本还剩', countdown(room.endsAt)],
        ['已经打了', formatDuration(elapsed)],
        ['打出伤害', formatDamage(summary.damage || 0)],
        speed !== null && ['每分钟', formatDamage(speed || 0)],
        record.honor > 0 && ['贡献', formatCount(record.honor)],
        isLive && room.limit > 1 && ['人数', `${room.count}/${room.limit}`],
        isLive && room.gauge?.value !== null && room.gauge && ['特殊计量', formatCount(room.gauge.value)],
        isLive && room.gauge?.endsAt > now && ['特殊时限', countdown(room.gauge.endsAt)],
        room?.raidId === state.raidId && room.code && ['救援码', h('span', {}, `${room.code} `, copyButton('复制', 'copy-code', () => room.code))],
      ].filter(Boolean),
    ),
    record.questId && !record.isSolo && honorField(record, notices, edit),
  );
}

const honorField = ({ questId }, { honor }, edit) =>
  h('label', { className: 'inline goal-field' }, '贡献到多少提醒 ', field('不提醒', 'honor', honor[questId], (value) => edit('notices', 'setHonor', { questId, value: toNumber(value) ?? 0 }), { inputMode: 'numeric', size: 12 }));

/* ---------- 状态 ---------- */

/** 点一下就留意这个状态，再点一下取消。 */
function statusList(unit, side, { pins, statusNames }, { edit }) {
  const { named, missing, unknown } = sortStatuses(statusesOf(unit, statusNames), pins[side]);
  const chip = ({ id, name, count = 1, detail: text = '', isPinned }, isMissing = false) =>
    toggle(`${isMissing ? '没有 ' : ''}${name}${count > 1 ? ` ×${count}` : ''}`, `status:${side}:${unit.key}:${id}`, isPinned, () => edit('pins', 'toggle', { side, id, name }), {
      title: [text, isPinned ? '点一下不再留意' : '点一下特别留意'].filter(Boolean).join('\n'),
      className: isMissing ? 'chip missing' : 'chip',
    });
  return h('div', { className: 'chips' }, missing.map((pin) => chip({ ...pin, isPinned: true }, true)), named.map((status) => chip(status)), unknown > 0 && h('span', { className: 'muted' }, `还有 ${unknown} 个不认识的`));
}

function statusCard(data, ui) {
  const { bosses, members, formation } = data.state;
  const foes = bosses.filter(({ alive }) => alive).map((boss) => ({ ...boss, key: `b${boss.pos}` }));
  const allies = formation.map((index) => members[index]).filter((member) => member?.alive).map((member) => ({ ...member, key: `m${member.index}` }));
  const list = (units, side) => units.map((unit) => h('div', { className: 'member' }, units.length > 1 && h('h3', {}, unit.name), statusList(unit, side, data, ui)));
  return titled(
    '身上的状态',
    null,
    ui.now,
    list(foes, 'boss'),
    foldable(ui, 'ally-statuses', '我方身上的状态', ui.openSections.has('ally-statuses') && h('div', {}, list(allies, 'ally'))),
    note('点一下状态就会特别留意：有的话排在最前面，没有的话写「没有」。名字是游戏提示里见过的，没见过的不认识。'),
  );
}

/* ---------- 房间里的人 ---------- */

export function playerList(list, marked, { edit }) {
  const row = (player) => {
    const mark = marked.find(({ id }) => id === player.id);
    const tags = [player.rank && `Rank ${player.rank}`, player.element, player.isHost && '房主', player.isDead && '倒下了', player.group !== null && `第 ${player.group} 组`].filter(Boolean);
    return h(
      'li',
      { className: player.isDead ? 'faded' : '' },
      h('span', {}, player.name, ' ', h('span', { className: 'muted' }, tags.join(' · ')), mark && h('small', {}, [mark.rating > 0 && '★'.repeat(mark.rating), mark.comment].filter(Boolean).join(' ') || '标记过')),
      toggle(mark ? '已标记' : '标记', `mark:${player.id}`, Boolean(mark), () => (mark ? edit('players', 'remove', player.id) : edit('players', 'mark', player)), { ariaLabel: `${mark ? '取消标记' : '标记'} ${player.name}` }),
    );
  };
  return h('ul', { className: 'rows' }, list.map(row));
}

const roomCard = ({ room, players }, ui) => {
  const list = room?.lobby ?? room?.players ?? [];
  if (list.length === 0) return null;
  return titled(room.lobby ? '准备室里的人' : '房间里的人', null, ui.now, playerList(list, players, ui), !room.lobby && note('是进房间（或刷新页面）时的名单，之后才来的人看不到。'));
};

/* ---------- 入口 ---------- */

/** @type {import('./host.js').Page} */
export const status = {
  id: 'status',
  keys: ['room', 'battles', 'players', 'pins', 'notices', 'statusNames'],
  live: ['state'],
  render(data, ui) {
    const { state, battles, statusNames = {} } = data;
    const record = state && battles.find(({ raidId }) => raidId === state.raidId);
    if (!record) return [roomCard(data, ui), waiting('等待战斗数据', '进入战斗后这里会自动显示。已经在战斗里的话，刷新一下游戏页面。')];
    const summary = summarizeBattle(record);
    const latest = record.turns.flatMap(({ actions }) => actions).findLast(({ kind }) => kind === 'attack');
    return [
      bossCard(data, record, summary, ui),
      titled('伤害', null, ui.now, damageChart(summary, ui, 'live'), latest?.strike && detail(`最近一次攻击：${describeStrike(latest.strike)}`)),
      statusCard({ ...data, statusNames }, ui),
      roomCard(data, ui),
    ];
  },
};
