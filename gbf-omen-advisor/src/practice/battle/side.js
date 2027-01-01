/**
 * 战斗时右边那一栏：提示、记录、Boss 资料、总结。
 */
import { formatLarge } from '../../core/labels.js';
import { summarize } from '../../core/practice/log.js';
import { describeCommand, describeScript, logOf } from '../../core/practice/session.js';
import { thresholdsOf, viewMoves } from '../../core/practice/view.js';
import { card, foldable, h } from '../../panel/dom.js';
import { bars, button, controls, copyButton, detail, note, segments } from '../../panel/pages/parts.js';
import { foeMoves, foeTraits } from '../foe-info.js';
import { buttonKey } from './party.js';

/** 照现在这样打，超过这么多回合就提醒可以算上其他玩家。 */
const MANY_TURNS = 30;
/** 有多大把握，用不同的说法和颜色。 */
const SURE = 0.995;
const LIKELY = 0.9;
const HOPELESS = 0.1;

const percent = (share) => `${Math.round(share * 100)}%`;
/** 试了几十次都一样，也不能说一定。 */
const chance = (share) => (share >= SURE ? '几乎一定' : share <= 1 - SURE ? '几乎不可能' : percent(share));

/* ---------- 提示 ---------- */

/**
 * @typedef {object} Hints 一步一步算出来的提示
 * @property {import('../../core/practice/hints.js').SkillHint[]} skills
 * @property {ReturnType<typeof import('../../core/practice/hints.js').previewAttack>} attack
 * @property {Awaited<ReturnType<typeof import('../../core/practice/plan.js').findPlan>>} [plan] 还没算好时没有
 */

/** 这回合解掉预兆最省的办法。 */
function planHint(ui, { commands, chance: likely }, { attack, omen: { turnsLeft } }) {
  if (attack.wins >= SURE) return h('p', { className: 'good' }, '直接攻击就能打倒，不用管它。');
  const tone = likely >= LIKELY ? 'good' : likely <= HOPELESS ? 'bad' : 'warn';
  const names = commands.map((command) => describeCommand(ui.setup, command));
  if (likely <= HOPELESS) {
    return h('p', { className: tone }, `现有的技能这回合多半解不掉。${turnsLeft > 1 ? `还有 ${turnsLeft} 回合，可以分几回合推进。` : '可以考虑防御、减伤，或者撤销回去早一点留技能。'}`);
  }
  if (commands.length === 0) return h('p', { className: tone }, `直接攻击就行，解掉的机会：${chance(likely)}。`);
  return [
    h('ol', { className: 'plan' }, [...names, '攻击'].map((name) => h('li', {}, name))),
    h('p', { className: tone }, `解掉的机会：${chance(likely)}`),
    controls(button('先用这些技能', 'plan-use', () => ui.run(...commands), { title: '只用技能，攻击还是自己按' })),
  ];
}

/** 还没有预兆时，说明接下来可能来什么。 */
function comingHint(ui, { state }, [foe]) {
  const [spec] = ui.setup.foes;
  const possible = viewMoves(spec, ui.setup.statuses, state.foes[0]).filter(({ isPossible }) => isPossible);
  const next = thresholdsOf(spec).find(({ percent }) => percent < foe.percent);
  const lines = [foe.ctMax !== null && possible.length > 0 && `CT 满了可能出：${possible.map(({ name }) => name).join('、')}`, next && `接下来 ${next.text}`].filter(Boolean);
  return lines.length > 0 && [h('h3', {}, '接下来'), h('ul', { className: 'plain' }, lines.map((line) => h('li', {}, line)))];
}

function attackHint({ cancel, dealt, wins, units }, { front, foes }) {
  const risks = units.map(({ index, lost, down }) => ({ name: front.find((unit) => unit?.index === index).name, lost, down }));
  const turns = dealt > 0 ? Math.ceil(foes[0].hp / dealt) : 0;
  return [
    h('h3', {}, '现在就攻击的话'),
    h(
      'ul',
      { className: 'plain' },
      [
        cancel !== null && wins < SURE && h('li', { className: cancel >= LIKELY ? 'good' : cancel < 0.5 ? 'bad' : 'warn' }, `解掉预兆：${chance(cancel)}`),
        h('li', {}, `大约打出 ${formatLarge(dealt)}`, wins === 0 && turns > 1 && h('span', { className: 'muted' }, `，照这样还要 ${formatLarge(turns)} 回合`)),
        wins > 0 && h('li', { className: 'good' }, `打赢：${chance(wins)}`),
        turns > MANY_TURNS && h('li', { className: 'muted' }, '多人一起打的 Boss，可以在编队页的「开局设定」里写其他玩家每回合打掉多少。'),
      ].filter(Boolean),
    ),
    risks.length > 0 &&
      h(
        'table',
        { className: 'risks' },
        h('thead', {}, h('tr', {}, ['队员', '平均掉多少 HP', '倒下'].map((title) => h('th', { scope: 'col' }, title)))),
        h('tbody', {}, risks.map(({ name, lost, down }) => h('tr', { className: down >= 0.5 ? 'bad' : down > 0 ? 'warn' : '' }, h('th', { scope: 'row' }, name), h('td', {}, percent(lost)), h('td', {}, down > 0 ? chance(down) : '不会')))),
      ),
  ];
}

/** 能推进预兆的操作，点一下就用。 */
function skillHints(ui, skills) {
  if (skills.length === 0) return [];
  const rows = [...skills].sort((a, b) => b.cancels - a.cancels || b.share - a.share);
  return [
    h('h3', {}, '能直接推进预兆的'),
    h(
      'ul',
      { className: 'helpers' },
      rows.map(({ command, text, cancels }) =>
        h('li', {}, button(describeCommand(ui.setup, command), `hint:${JSON.stringify(command)}`, () => ui.use(command)), h('span', {}, text), cancels > 0 && h('b', {}, cancels >= SURE ? '用了就解掉' : `${percent(cancels)} 解掉`)),
      ),
    ),
  ];
}

/** @param {Hints|undefined} hints */
function hintsPage(ui, session, view, hints) {
  if (view.phase !== 'command') return detail('这一局已经结束。');
  const [{ omen }] = view.foes;
  const isOpen = omen && omen.isCancellable && !omen.isCancelled;
  return [
    isOpen && [h('h3', {}, `解掉「${omen.name}」`), hints?.plan ? planHint(ui, hints.plan, { attack: hints.attack, omen }) : detail('正在找最省的办法……')],
    hints && attackHint(hints.attack, view),
    hints && skillHints(ui, hints.skills),
    comingHint(ui, session, view.foes),
    detail('提示是拿现在的战况试几十遍得出来的平均结果，真正按下去时运气不一定一样。'),
  ];
}

/* ---------- 记录 ---------- */

const logEntry = ({ actor, title, isFoe, kind, lines }) =>
  h('li', { dataset: { kind: isFoe ? 'foe' : kind } }, h('p', {}, actor && h('strong', {}, actor), ' ', title), lines.map(({ who, text }) => h('p', { className: 'line' }, who && h('span', { className: 'muted' }, `${who}：`), text)));

/** 一回合一段，新的在上面；只有最近两回合是展开的。 */
function logPage(ui, { steps }, { turn: now }) {
  const turns = new Map();
  for (const step of steps) turns.set(step.turn, [...(turns.get(step.turn) ?? []), step]);
  return [...turns].reverse().map(([turn, own]) => {
    const key = `turn-${turn}`;
    const isOpen = ui.openSections.has(key) !== turn >= now - 1;
    const sections = { openSections: new Set(isOpen ? [key] : []), onToggle: () => ui.toggleSection(key) };
    const isPast = turn < now || own.length > 1;
    return foldable(
      sections,
      key,
      `第 ${turn} 回合`,
      isOpen && [isPast && controls(button('回到这回合开始', `back:${turn}`, () => ui.backTo(turn))), h('ol', { className: 'log' }, own.flatMap((step) => logOf(ui.setup, step)).map(logEntry))],
    );
  });
}

/* ---------- Boss 资料 ---------- */

function foePage(ui, { state }) {
  const [spec] = ui.setup.foes;
  const [body] = state.foes;
  const callButton = (move) => state.phase === 'command' && button('下回合出这个', `call:${move.index}`, () => ui.run({ type: 'call', foe: 0, move: move.index }));
  return [foeTraits(spec, ui.setup.statuses), h('h3', {}, '特殊技和预兆'), detail('想练某一招，点「下回合出这个」。'), foeMoves(spec, ui.setup.statuses, body, callButton)];
}

/* ---------- 总结 ---------- */

/** 照同样的顺序换运气再打几次的结果。 */
function replayReport({ times, won, lost, fallen, omens }) {
  return [
    h('p', {}, [`打了 ${times} 次`, won > 0 && `胜利 ${percent(won)}`, lost > 0 && `全灭 ${percent(lost)}`, `平均倒下 ${Math.round(fallen * 10) / 10} 人`].filter(Boolean).join('，'), '。'),
    omens.length > 0 &&
      h(
        'table',
        { className: 'risks' },
        h('thead', {}, h('tr', {}, ['预兆', '出现', '解掉'].map((title) => h('th', { scope: 'col' }, title)))),
        h(
          'tbody',
          {},
          omens.map(({ turn, name, times: seen, cancelled }) => h('tr', { className: cancelled === seen ? 'good' : cancelled === 0 ? 'bad' : 'warn' }, h('th', { scope: 'row' }, `第 ${turn} 回合 ${name}`), h('td', {}, percent(seen / times)), h('td', {}, percent(cancelled / seen)))),
        ),
      ),
  ];
}

function summaryPage(ui, { steps, state, setup }) {
  const { total, rows, omens } = summarize(setup, state);
  const script = describeScript(setup, steps);
  return [
    h('h3', {}, `到第 ${state.turn} 回合，一共造成 ${formatLarge(total)} 伤害`),
    rows.length > 0 && bars(rows.map(({ name, total: value, parts }) => ({ label: name, value, note: parts.map(({ label, share }) => `${label} ${percent(share)}`).join('、') })), formatLarge),
    omens.length > 0 && [
      h('h3', {}, '出现过的预兆'),
      h('ul', { className: 'plain' }, omens.map(({ turn, name, isCancelled }) => h('li', { className: isCancelled ? 'good' : 'bad' }, `第 ${turn} 回合 ${name}：${isCancelled ? '解掉了' : '没解掉'}`))),
    ],
    h('h3', {}, '操作顺序'),
    script ? [h('pre', { className: 'script' }, script), controls(copyButton('复制操作顺序', 'copy-script', () => script), button(ui.replays ? '再打 50 次' : '照这个顺序换运气打 50 次', 'replay', ui.replayAll))] : detail('还没有操作。'),
    ui.replays && replayReport(ui.replays),
    note('「换运气打」会重新掷会不会命中、连不连击这些，看看这套顺序稳不稳。'),
  ];
}

/* ---------- 合起来 ---------- */

const TABS = [['hints', '提示'], ['log', '记录'], ['foe', 'Boss 资料'], ['summary', '总结']];

/** @param {Hints|undefined} hints 还没算好的部分之后再显示 */
export function side(ui, session, view, hints) {
  const pages = {
    hints: () => hintsPage(ui, session, view, hints),
    log: () => logPage(ui, session, view),
    foe: () => foePage(ui, session),
    summary: () => summaryPage(ui, session),
  };
  return card('side-card', h('div', { className: 'tabs' }, segments('看什么', 'side-tab', TABS, ui.tab, ui.openTab)), pages[ui.tab]());
}

/** 技能按钮上的小标记：用了能推进多少。同一个技能能选几种效果时，写最好的那一种。 */
export function markButtons(ui, skills) {
  const best = new Map();
  for (const hint of skills) {
    const key = buttonKey(hint.command);
    if (!best.has(key) || best.get(key).share < hint.share) best.set(key, hint);
  }
  for (const [key, { cancels, short }] of best) ui.buttons.get(key)?.append(h('span', { className: `gain ${cancels >= 0.5 ? 'sure' : ''}` }, cancels >= 0.5 ? '能解' : short));
}
