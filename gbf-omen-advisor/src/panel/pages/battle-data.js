/**
 * 战斗页上的数据：这一场打得怎么样、敌我身上有什么状态、房间里都有谁。
 */
import { formatDuration } from '../../core/clock.js';
import { turnsLeft } from '../../core/gained.js';
import { formatCount, formatDamage } from '../../core/labels.js';
import { jobPicture, personOf, statusPicture } from '../../core/pictures.js';
import { sortStatuses } from '../../core/pages/pins.js';
import { toNumber } from '../../core/pages/read.js';
import { summarizeBattle } from '../../core/record/battles.js';
import { describeStrike } from '../../core/record/describe.js';
import { statusesOf } from '../../core/status-names.js';
import { foldable, h } from '../dom.js';
import { gameImage, withImages } from '../game-image.js';
import { damageChart } from './battle-parts.js';
import { controls, copyButton, detail, field, note, titled, toggle } from './parts.js';

/* ---------- 这一场的数字 ---------- */

/** 几个数字并排，放不下就换行。 @param {[string, string][]} items */
const tiles = (items) => h('dl', { className: 'tiles wrap' }, items.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));

const honorField = ({ questId }, { honor }, edit) =>
  h('label', { className: 'inline' }, '贡献到多少提醒 ', field('不提醒', 'honor', honor[questId], (value) => edit('notices', 'setHonor', { questId, value: toNumber(value) ?? 0 }), { inputMode: 'numeric', size: 12 }));

function fightCard({ state, room, notices }, record, { damage, elapsed, speed }, { now, edit }) {
  const own = room?.raidId === state.raidId ? room : null;
  const live = state.ended ? null : own;
  return titled(
    '这一场',
    null,
    now,
    tiles(
      [
        ['已经打了', formatDuration(elapsed)],
        ['打出伤害', formatDamage(damage || 0)],
        speed !== null && ['每分钟', formatDamage(speed || 0)],
        record.honor > 0 && ['贡献', formatCount(record.honor)],
        live?.limit > 1 && ['人数', `${live.count}/${live.limit}`],
        live?.gauge && live.gauge.value !== null && ['特殊计量', formatCount(live.gauge.value)],
      ].filter(Boolean),
    ),
    (own?.code || (record.questId && !record.isSolo)) &&
      controls(
        own?.code && h('span', { className: 'inline' }, `救援码 ${own.code}`, copyButton('复制', 'copy-code', () => own.code)),
        record.questId && !record.isSolo && honorField(record, notices, edit),
      ),
  );
}

/* ---------- 状态 ---------- */

const timesOf = (count) => count > 1 && ` ×${count}`;
/** 还剩几回合：敌人身上的接口里有，我方的是用技能时自己记的。不知道是 null。 */
function leftOf({ marks, sources }, id, turn) {
  const endsAt = marks?.[id]?.endsAt ?? 0;
  const known = [endsAt - turn, ...(sources?.[id] ?? []).map((source) => turnsLeft(source, turn) ?? 0)];
  return Math.max(...known) > 0 ? Math.max(...known) : null;
}
const NEVER_SEEN = '名字是游戏提示里见过的，没见过的不认识';

/** 有图标的只放图标，名字停在上面看；留意的、没有图标的写出名字。点一下就留意这个状态，再点一下取消。 */
function statusList(unit, side, { pins, statusNames = {}, state }, { edit }) {
  const { named, missing, unknown } = sortStatuses(statusesOf(unit, statusNames), pins[side]);
  const iconOf = (id, name, isLabel = false) => gameImage(statusPicture(id), name, { className: 'symbol', isLabel });
  const chip = ({ id, status = id, name, count = 1, detail: text = '', isPinned }, isMissing = false) => {
    const icon = iconOf(status, name);
    const isShort = icon && !isPinned;
    const left = isMissing ? null : leftOf(unit, status, state.turn);
    return toggle([icon, isMissing && '没有 ', !isShort && name, timesOf(count), left && h('small', {}, `${left}T`)], `status:${side}:${unit.key}:${status}`, isPinned, () => edit('pins', 'toggle', { side, id, name }), {
      title: [icon && name, text, left && `还剩 ${left} 回合`, isPinned ? '点一下不再留意' : '点一下特别留意'].filter(Boolean).join('\n'),
      ...(isShort && { ariaLabel: left ? `${name}，还剩 ${left} 回合` : name }),
      className: ['chip', icon && 'pictured', isMissing && 'missing'].filter(Boolean).join(' '),
    });
  };
  const strangers = unknown.map(({ status, count }) => ({ icon: iconOf(status, `不认识的状态（编号 ${status}）`, true), count }));
  const unseen = strangers.filter(({ icon }) => !icon).length;
  return h(
    'div',
    { className: 'chips' },
    missing.map((pin) => chip({ ...pin, isPinned: true }, true)),
    named.map((status) => chip(status)),
    strangers.map(({ icon, count }) => icon && h('span', { className: 'chip pictured' }, icon, timesOf(count))),
    unseen > 0 && h('span', { className: 'muted', title: NEVER_SEEN }, `还有 ${unseen} 个不认识的`),
  );
}

function statusCard(data, ui) {
  const { bosses, members, formation } = data.state;
  const foes = bosses.filter(({ alive }) => alive).map((boss) => ({ ...boss, key: `b${boss.pos}` }));
  const allies = formation.map((index) => members[index]).filter((member) => member?.alive).map((member) => ({ ...member, key: `m${member.index}` }));
  const names = withImages(members.map(personOf));
  const list = (units, side) => units.map((unit) => h('div', { className: 'member' }, units.length > 1 && h('h3', {}, side === 'ally' ? names[members.findIndex(({ index }) => index === unit.index)] : unit.name), statusList(unit, side, data, ui)));
  return titled(
    '身上的状态',
    null,
    ui.now,
    list(foes, 'boss'),
    foldable(ui, 'ally-statuses', '我方身上的状态', ui.openSections.has('ally-statuses') && h('div', {}, list(allies, 'ally'))),
    note('后面的「3T」是还剩 3 回合，不知道的不写。点一下就特别留意：有的话排在最前面，没有的话写「没有」。'),
  );
}

/* ---------- 房间里的人 ---------- */

function playerList(list, marked, { edit }) {
  const row = (player) => {
    const mark = marked.find(({ id }) => id === player.id);
    const tags = [player.rank && `Rank ${player.rank}`, player.element, player.isHost && '房主', player.isDead && '倒下了', player.group !== null && `第 ${player.group} 组`].filter(Boolean);
    return h(
      'li',
      { className: player.isDead ? 'faded' : '' },
      h('span', {}, gameImage(jobPicture(player.job), '', { className: 'symbol' }), ' ', player.name, ' ', h('span', { className: 'muted' }, tags.join(' · ')), mark && h('small', {}, [mark.rating > 0 && '★'.repeat(mark.rating), mark.comment].filter(Boolean).join(' ') || '标记过')),
      toggle(mark ? '已标记' : '标记', `mark:${player.id}`, Boolean(mark), () => (mark ? edit('players', 'remove', player.id) : edit('players', 'mark', player)), { ariaLabel: `${mark ? '取消标记' : '标记'} ${player.name}` }),
    );
  };
  return h('ul', { className: 'rows' }, list.map(row));
}

/** 房间里（或准备室里）都有谁。不知道时是 null。 */
export function roomCard({ room, players }, ui) {
  const list = room?.lobby ?? room?.players ?? [];
  if (list.length === 0) return null;
  return titled(room.lobby ? '准备室里的人' : '房间里的人', null, ui.now, playerList(list, players, ui), !room.lobby && note('是进房间（或刷新页面）时的名单，之后才来的人看不到。'));
}

/* ---------- 入口 ---------- */

/** @param {import('../../core/record/battles.js').BattleRecord} record 正在打的这一场 @returns {(Node|null)[]} */
export function renderData(data, record, ui) {
  const summary = summarizeBattle(record);
  const latest = record.turns.flatMap(({ actions }) => actions).findLast(({ kind }) => kind === 'attack');
  return [
    fightCard(data, record, summary, ui),
    titled('伤害', null, ui.now, damageChart(summary, ui, 'live'), latest?.strike && note(`最近一次攻击：${describeStrike(latest.strike)}`)),
    statusCard(data, ui),
    roomCard(data, ui),
  ];
}
