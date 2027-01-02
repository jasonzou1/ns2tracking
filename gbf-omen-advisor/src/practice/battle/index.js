/**
 * 战斗页：一步一步操作，看引擎算出来的结果。战况都在 session 里，这里只管显示和操作的先后。
 */
import { refusal } from '../../core/practice/battle/index.js';
import { previewAttack, previewSkills } from '../../core/practice/hints.js';
import { findPlan } from '../../core/practice/plan.js';
import { openSession, replay, summarizeReplays } from '../../core/practice/session.js';
import { viewBattle } from '../../core/practice/view.js';
import { h, replaceContent } from '../../panel/dom.js';
import { button, controls, detail, segments } from '../../panel/pages/parts.js';
import { createOffer } from '../offer.js';
import { contentLines } from '../parts.js';
import { hideTip } from '../tooltip.js';
import { actions, bench, buttonKey, party } from './party.js';
import { PACES, play } from './playback.js';
import { openScreen } from './screen.js';
import { markButtons, side } from './side.js';
import { stage } from './stage.js';

const REPLAYS = 50;
/** 这几次一组，中间让页面喘口气。 */
const REPLAY_BATCH = 5;
const SPEEDS = [['slow', '慢'], ['fast', '快'], ['none', '不播放']];

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const breathe = () => new Promise((resolve) => setTimeout(resolve));

/** @param {{leave: () => void}} actions 回到编队页 */
export function openBattle(app, { leave }) {
  const field = h('div', { className: 'field' });
  const aside = h('aside', { className: 'side', ariaLabel: '提示和记录' });
  const screen = openScreen(app);
  const offer = createOffer(app);
  const root = h('main', { className: 'battle' }, field, aside);
  /** @type {ReturnType<typeof openSession>|null} */
  let session = null;
  /** 正在播放的画面；`isBlocking` 时画面还是操作之前的，先跳过才能继续操作。 */
  let playing = null;
  /** 播放的时候图片多了、编队换了，等放完再重新显示。 */
  let isStale = false;
  /** 每一步的提示，见 side.js 的 Hints。算好了就记着，撤销回来不用再算。 */
  const hints = new WeakMap();
  let parts;

  const ui = {
    get setup() {
      return session.setup;
    },
    tab: 'hints',
    openSections: new Set(),
    /** 操作 → 按钮，提示算好之后在按钮上加标记。 @type {Map<string, HTMLElement>} */
    buttons: new Map(),
    /** 正在选给谁用。 @type {{command: object, name: string, targets: number[]}|null} */
    picking: null,
    replays: null,

    run: (...commands) => perform(commands),
    /** 先选效果、再选给谁用，都不用选的直接用。 */
    request({ command, name, targets, choices = [] }) {
      if (choices.length > 0) return choose(name, choices);
      if (!targets || targets.length === 0) return ui.run(command);
      if (targets.length === 1) return ui.run({ ...command, to: targets[0] });
      ui.picking = { command, name, targets };
      render();
      return field.querySelector('.pick')?.focus({ focusVisible: false });
    },
    /** 提示里列的操作：和点那个按钮一样，只是效果已经选好了。 */
    use(command) {
      const view = viewBattle(session.setup, session.state);
      const all = [...view.front.flatMap((unit) => unit?.skills ?? []), ...view.summons, { command: { type: 'fatalChain' }, name: 'FC', targets: null }];
      const action = all.find((item) => buttonKey(item.command) === buttonKey(command));
      ui.request(command.choice === undefined ? action : action.choices[command.choice]);
    },
    pick: (index) => ui.run({ ...ui.picking.command, to: index }),
    cancelPick() {
      ui.picking = null;
      render();
    },
    undo: () => change(() => session.undo()),
    backTo: (turn) => change(() => session.backTo(turn)),
    restart: start,
    leave,
    openTab(tab) {
      ui.tab = tab;
      renderSide();
    },
    toggleSection(key) {
      if (!ui.openSections.delete(key)) ui.openSections.add(key);
      renderSide();
    },
    async replayAll() {
      const own = session;
      const commands = own.steps.flatMap(({ command }) => command ?? []);
      const outcomes = [];
      while (outcomes.length < REPLAYS) {
        for (let i = 0; i < REPLAY_BATCH; i += 1) outcomes.push(replay(own.setup, commands, newSeed()));
        await breathe();
        if (session !== own) return;
      }
      ui.replays = summarizeReplays(own.setup, outcomes);
      if (ui.tab === 'summary') renderSide();
    },
  };

  /* ---------- 操作 ---------- */

  function start() {
    ui.openSections.clear();
    change(() => (session = openSession(app.setup(), newSeed())));
    offer.render(session.setup);
  }

  /** 撤销、重来这些，直接换到那时候的样子，不播放。 */
  function change(work) {
    playing?.abort();
    work();
    Object.assign(ui, { picking: null, replays: null });
    render();
    computeHints();
  }

  /** 依次执行。轮到时已经不能用的跳过，例如前一个技能把 Boss 打倒了。 @param {object[]} commands */
  async function perform(commands) {
    playing?.abort();
    const before = parts;
    const frames = commands.flatMap((command) => (refusal(session.setup, session.state, command) ? [] : session.act(command).frames));
    Object.assign(ui, { picking: null, replays: null });
    if (frames.length === 0) return change(() => {});
    const control = (playing = new AbortController());
    const options = { pace: PACES[app.settings.speed], signal: control.signal };
    // 攻击会一直进行到下一回合，先在原来的画面上放完；别的操作马上就能接着按下一个。
    control.isBlocking = commands.at(-1).type === 'attack' && options.pace !== null;
    if (control.isBlocking) await play(before, screen, frames, options);
    if (playing !== control) return;
    render();
    if (!control.isBlocking) await play(parts, screen, frames, options);
    if (playing !== control) return;
    playing = null;
    if (isStale) render();
    computeHints();
  }

  /** 播放攻击的时候，点哪里、按哪个键都是跳过。 */
  root.addEventListener(
    'click',
    (event) => {
      if (!playing?.isBlocking) return;
      event.stopPropagation();
      event.preventDefault();
      playing.abort();
    },
    true,
  );
  document.addEventListener('keydown', ({ key }) => key === 'Escape' && ui.picking && ui.cancelPick());

  /** 一个技能能选几种效果时，先选一种。 */
  function choose(name, choices) {
    const dialog = h(
      'dialog',
      { className: 'choices', ariaLabel: name, onclose: () => dialog.remove() },
      h('h2', {}, `${name}：选一种`),
      choices.map((choice, i) => h('button', { type: 'button', onclick: () => (dialog.close(), ui.request(choice)), dataset: { focusKey: `choice:${i}` } }, h('strong', {}, choice.name), contentLines(choice))),
      controls(button('取消', 'choice-cancel', () => dialog.close())),
    );
    root.append(dialog);
    dialog.showModal();
  }

  /* ---------- 提示 ---------- */

  /** 让画面先显示出来，再一样一样算；算的时候又按了别的就不用了。 */
  async function computeHints() {
    const { state, setup } = session;
    const step = session.steps.at(-1);
    if (hints.has(step)) return;
    const pause = async () => {
      await breathe();
      return session.state === state;
    };
    const show = (more) => {
      hints.set(step, { ...hints.get(step), ...more });
      if (ui.tab === 'hints') renderSide();
    };
    if (!(await pause())) return;
    const skills = previewSkills(setup, state);
    if (!(await pause())) return;
    show({ skills, attack: previewAttack(setup, state) });
    markButtons(ui, skills);
    const plan = await findPlan(setup, state, pause);
    if (plan) show({ plan });
    // 算到一半又操作了别的，撤销回来要接着算。
    else if (session.state !== state) hints.delete(step);
  }

  /* ---------- 显示 ---------- */

  const toolbar = ({ turn }) =>
    h(
      'div',
      { className: 'toolbar' },
      h('strong', { className: 'turn' }, `第 ${turn} 回合`),
      button('撤销', 'undo', ui.undo, { disabled: session.steps.length === 1 }),
      button('重新开始', 'restart', start, { title: '用现在的编队从头再来，运气也重新掷' }),
      button('回编队', 'leave', leave),
      h('span', { className: 'speed' }, '播放', segments('播放多快', 'speed', SPEEDS, app.settings.speed, (speed) => ((app.settings.speed = speed), app.save(), render()))),
    );

  function render() {
    isStale = false;
    hideTip();
    ui.buttons.clear();
    const view = viewBattle(session.setup, session.state);
    parts = { caption: h('p', { className: 'caption' }), units: new Map(), foes: new Map() };
    replaceContent(field, toolbar(view), offer.root, stage(app, ui, view, parts, screen.element), actions(ui, view), party(app, ui, view, parts), bench(app, ui, view));
    screen.update(session.setup, view);
    const known = hints.get(session.steps.at(-1));
    if (known) markButtons(ui, known.skills);
    renderSide(view);
  }

  function renderSide(view = viewBattle(session.setup, session.state)) {
    replaceContent(aside, side(ui, session, view, hints.get(session.steps.at(-1))));
  }

  return {
    root,
    start,
    refresh() {
      if (session) {
        offer.render(session.setup);
        isStale = true;
        return playing ? undefined : render();
      }
      return field.replaceChildren(detail('还没开始。'), controls(button('用现在的编队开始', 'start', start, { className: 'strong' }), button('先去排编队', 'leave', leave)));
    },
  };
}
