/**
 * 同时开着的别的战斗：另一个窗口里的，或者出手之后放着的。每一场占一小块，点一下就换过来看。
 */
import { formatAgo } from '../../core/clock.js';
import { formatCount } from '../../core/labels.js';
import { fightIn } from '../../core/live/fights.js';
import { totalHp } from '../../core/live/live.js';
import { standingsOf } from '../../core/live/standings.js';
import { card, h } from '../dom.js';
import { button, countdown } from './parts.js';

/** 这么久没听到动静，多半是那个标签页去打别的、或者关掉了。 */
const SILENT_MS = 90_000;

/** HP 是什么时候的，还在更新时不写。 */
function describeAge({ live, seat }, now) {
  const seenAt = Math.max(live?.heardAt ?? 0, seat?.at ?? 0);
  return now - seenAt > SILENT_MS && h('span', { title: '那个标签页去打别的、或者关掉了，听不到新的消息' }, `HP 是${formatAgo(seenAt, now)}的`);
}

/** 有没有要过去处理的。 */
function describeNeed({ state, view }) {
  if (state.ended) return h('strong', {}, '打完了');
  const names = (view?.omens ?? []).map(({ name }) => `「${name}」`).join('');
  return names && h('strong', { className: 'warn' }, `正在出预兆${names}`);
}

function describeMine(live) {
  const mine = live && standingsOf(live).mine;
  return mine?.points > 0 && `第 ${mine.place} 名，贡献 ${formatCount(mine.points)}`;
}

function otherCard(data, raidId, own, ui) {
  const fight = fightIn(data, raidId);
  const { state, room, live, view } = fight;
  const hp = totalHp(state);
  const name = room?.name || state.bosses[0]?.name || '副本';
  const next = (view?.lines ?? []).find((line) => line < hp);
  const facts = [
    describeNeed(fight),
    !state.ended && describeAge(fight, ui.now),
    room?.endsAt && !state.ended && h('span', {}, '还剩 ', countdown(room.endsAt)),
    describeMine(live),
    next !== undefined && !state.ended && `下一条线 ${next}%`,
  ].filter(Boolean);
  return card(
    state.ended ? 'other over' : 'other',
    h(
      'div',
      { className: 'title' },
      h('h2', { title: name }, name),
      h('span', { className: 'whole' }, `HP ${Math.ceil(hp * 10) / 10}%`),
      button('看这场', `watch:${raidId}:${own}`, () => ui.set({ pick: raidId === own ? null : { raidId, instead: own } }), { title: '换过来看这一场' }),
      raidId !== own && button('✕', `put-away:${raidId}`, () => ui.send({ type: 'putAway', raidId }), { ariaLabel: `收起 ${name}`, title: '不再显示这一场。回去出手的话会自己出现' }),
    ),
    h('progress', { value: hp, max: 100, ariaLabel: `${name}里敌人的 HP` }),
    h('p', { className: 'detail' }, facts.map((fact, i) => [i > 0 && ' · ', fact])),
  );
}

/** @param {Record<string, any>} data @param {ReturnType<typeof import('../../core/live/fights.js').raidsOn>} raids */
export function othersRow(data, { own, others }, ui) {
  const known = others.filter((raidId) => fightIn(data, raidId).state);
  return known.length > 0 && h('div', { className: 'others' }, known.map((raidId) => otherCard(data, raidId, own, ui)));
}
