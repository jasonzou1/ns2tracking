/**
 * 记录：打过的战斗（最近 20 场），和自己的掉落统计。
 */
import { formatDuration, formatMoment } from '../../core/clock.js';
import { formatDamage, formatLarge } from '../../core/labels.js';
import { viewDrops } from '../../core/pages/drops.js';
import { ARTIFACT } from '../../core/pages/rewards.js';
import { bossPicture, characterPicture, itemPicture, skillPicture, summonPicture } from '../../core/pictures.js';
import { summarizeBattle } from '../../core/record/battles.js';
import { battleAsText, describeDeed, describeStrike, describeTurn, RESULT_LABELS } from '../../core/record/describe.js';
import { card, foldable, h, table } from '../dom.js';
import { crowd, gameImage, named, WIDE, withImages } from '../game-image.js';
import { damageChart } from './battle-parts.js';
import { button, choose, controls, copyButton, detail, downloadLink, facts, note, pictureButtons, riskyButton, segments, titled, toggle, waiting } from './parts.js';

/* ---------- 一场战斗 ---------- */

const factsOf = (record, { damage, elapsed, speed }) =>
  [
    ['用时', formatDuration(elapsed)],
    ['打出伤害', damage > 0 ? formatDamage(damage) : '0'],
    speed && ['每分钟', formatDamage(speed)],
    record.honor > 0 && ['贡献', formatLarge(record.honor)],
    record.standing && ['名次', `${record.standing.place} / ${record.standing.of}`],
    ['回合', String(record.turn)],
  ].filter(Boolean);

/** 一排大数字里放不下这么多，这几样点开之后才有。 */
const SMALL = new Set(['每分钟', '名次']);

/** Boss 的图和名字。 */
const bossName = (record) => named(gameImage(bossPicture({ image: record.image, questId: record.questId }), record.name), record.name);

/** 上过场的人。没有头像时不写，名字在点开之后的图表里都有。 */
function teamLine({ fighters }) {
  const team = crowd(fighters.filter(({ isFront, totalDealt }) => isFront || totalDealt > 0));
  return typeof team !== 'string' && h('p', { className: 'team' }, team);
}

function battleCard(record, { now, set }) {
  const summary = summarizeBattle(record);
  const tags = [formatMoment(record.at, now), RESULT_LABELS[record.result], record.isSolo && '单人', record.standing && `第 ${record.standing.place} 名`].filter(Boolean).join(' · ');
  return card(
    '',
    h('div', { className: 'title' }, h('h2', {}, bossName(record)), h('span', { className: 'muted age' }, tags)),
    teamLine(summary),
    h('dl', { className: 'tiles' }, factsOf(record, summary).filter(([name]) => !SMALL.has(name)).map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))),
    controls(button('看每回合做了什么', `open:${record.raidId}`, () => set({ raidId: record.raidId }))),
  );
}

/** 谁的什么技能、哪个召唤石。 */
function deedImages({ kind, by, id, image, icon, name }, fighters) {
  if (kind === 'summon') return [gameImage(summonPicture({ id, image }), name, { className: 'art', sizes: WIDE })];
  if (kind !== 'skill' || !fighters[by]) return [];
  return [gameImage(characterPicture(fighters[by], by === 0), fighters[by].name), gameImage(skillPicture(icon), name, { className: 'symbol' })];
}

function deedText(deed, fighters) {
  const text = [describeDeed(deed, fighters), deed.isAuto && h('span', { className: 'muted', title: '游戏自带的全自动放的' }, ' 自动')];
  const images = deedImages(deed, fighters).filter(Boolean);
  return images.length > 0 ? h('span', { className: 'named' }, images, h('span', {}, text)) : h('span', {}, text);
}

function turnRow(turn, fighters) {
  const { title, states, omens } = describeTurn(turn, fighters);
  const deeds = turn.actions.map((deed) =>
    h(
      'li',
      {},
      deedText(deed, fighters),
      deed.damage > 0 && h('span', { className: 'muted', title: deed.strike ? describeStrike(deed.strike) : '' }, formatDamage(deed.damage)),
    ),
  );
  return h(
    'section',
    { className: 'turn-record' },
    h('h3', {}, title, states && h('span', { className: 'muted' }, ` · ${states}`)),
    omens.map(({ text, result, label }) => h('p', { className: result === 'cancelled' ? 'good' : result === 'fired' ? 'bad' : 'detail' }, `预兆 ${text}`, label && `（${label}）`)),
    h('ol', { className: 'rows' }, deeds.length > 0 ? deeds : h('li', { className: 'muted' }, '还没有行动')),
  );
}

/** 掉落的东西和个数。 @param {{name: string, count: number, image?: string}[]} rewards */
function rewardFacts(rewards) {
  const names = withImages(rewards.map(({ name, image }) => ({ name, picture: itemPicture(image) })), { className: 'symbol' });
  return facts(rewards.map(({ count }, i) => [names[i], count]));
}

function battleDetail(record, ui) {
  const summary = summarizeBattle(record);
  const text = () => battleAsText(record);
  return [
    controls(button('← 全部战斗', 'back', () => ui.set({ raidId: null }))),
    titled(
      bossName(record),
      null,
      ui.now,
      facts([['时间', formatMoment(record.at, ui.now)], ...factsOf(record, summary), record.result && ['结果', RESULT_LABELS[record.result]]].filter(Boolean)),
      record.rewards?.length > 0 && foldable(ui, 'rewards', `掉落 ${record.rewards.length} 种`, rewardFacts(record.rewards)),
      record.isReloaded && note('打的时候刷新过页面。刷新时还没返回的行动读不到，数字可能比实际少一点。'),
      controls(copyButton('复制成文字', 'copy-battle', text), pictureButtons(record.name), downloadLink('下载数据', 'download-battle', `battle-${record.raidId}.json`, () => JSON.stringify(record, null, 1)), riskyButton('删掉这场', 'remove-battle', () => {
        ui.edit('battles', 'remove', record.raidId);
        ui.set({ raidId: null });
      })),
    ),
    titled('伤害', null, ui.now, damageChart(summary, ui, 'record'), note('「状态等造成的」是中毒、灼伤、触发式伤害这些，看不出是谁的。')),
    titled('每回合做了什么', null, ui.now, record.turns.map((turn) => turnRow(turn, record.fighters))),
  ];
}

function battlesView({ battles }, ui) {
  const opened = battles.find(({ raidId }) => raidId === ui.local.raidId);
  if (opened) return battleDetail(opened, ui);
  if (battles.length === 0) return [waiting('还没有战斗记录', '打过的战斗会记在这里，保留最近 20 场。')];
  return [...battles.map((record) => battleCard(record, ui)), controls(riskyButton('清空战斗记录', 'clear-battles', () => ui.edit('battles', 'clear')))];
}

/* ---------- 掉落统计 ---------- */

const percent = (rate) => `${Math.round(rate * 1000) / 10}%`;
const boxName = (box) => (box === ARTIFACT ? '' : box && `${box} 号箱`);

function questDrops({ id, name, runs, items }, { notices }, ui) {
  const isWanted = (item) => notices.wanted.includes(item);
  const names = withImages(items, { className: 'symbol' });
  return h(
    'div',
    {},
    h('p', { className: 'total' }, h('strong', {}, `${runs} 场`), riskyButton('删掉这个副本的统计', 'remove-drops', () => ui.edit('drops', 'remove', id))),
    table(
      ['道具', '出过', '平均', ''],
      items.map((item, i) => [
        h('span', {}, names[i], boxName(item.box) && h('small', {}, boxName(item.box))),
        h('span', { title: `${runs} 场里有 ${item.times} 场` }, percent(item.rate)),
        String(Math.round(item.average * 100) / 100),
        toggle('提醒', `want:${item.box}:${item.name}`, isWanted(item.name), () => ui.edit('notices', 'toggleWanted', item.name), { ariaLabel: `掉了「${item.name}」就提醒`, title: '掉了就提醒' }),
      ]),
      { className: 'counts' },
    ),
    note(`只有 ${name} 的结算页或历史记录打开过才会算进来；打的场数少时，这个比例和真正的掉率可能差很多。`),
  );
}

function dropsView(data, ui) {
  const quests = viewDrops(data.drops);
  if (quests.length === 0) return [waiting('还没有掉落统计', '看过结算页的战斗会算进来。只统计你自己的，存在这台电脑上。')];
  const chosen = quests.find(({ id }) => id === ui.local.questId) ?? quests[0];
  const options = quests.map(({ id, name, runs }) => [id, `${name}（${runs} 场）`]);
  return [titled('掉落统计', chosen.at, ui.now, controls(choose('副本', 'drop-quest', options, chosen.id, (questId) => ui.set({ questId }))), questDrops(chosen, data, ui))];
}

/* ---------- 入口 ---------- */

/** @type {import('./host.js').Page} */
export const history = {
  id: 'history',
  keys: ['battles', 'drops', 'notices'],
  render(data, ui) {
    const view = ui.local.view ?? 'battles';
    const tabs = segments('看什么', 'history-view', [['battles', '战斗'], ['drops', '掉落统计']], view, (next) => ui.set({ view: next }));
    return [card('switch', tabs), ...(view === 'drops' ? dropsView(data, ui) : battlesView(data, ui))];
  },
};
