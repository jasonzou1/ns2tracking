/**
 * 面板最上面的提醒条，和提示音。
 */
import { formatAgo } from '../core/clock.js';
import { completePages } from '../core/pages/index.js';
import { viewExpedition } from '../core/pages/expedition.js';
import { h, replaceContent } from './dom.js';
import { button } from './pages/parts.js';

const MAX_SHOWN = 3;
const CHECK_MS = 10_000;
/** 两个窗口都开着面板时只响一声：谁先拿到这把锁谁响。 */
const RINGING = 'gbf-chime';
const RINGING_MS = 1000;

let audio = null;
const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function chime(volume) {
  if (volume <= 0) return;
  audio ??= new AudioContext();
  // 浏览器不让出声时会一直等下去，那就算了，免得过很久才突然响。
  await Promise.race([audio.resume(), rest(500)]);
  if (audio.state !== 'running') return;
  await navigator.locks.request(RINGING, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    ring(volume);
    await rest(RINGING_MS);
  });
}

/** 「叮咚」两声，现场合成，不用声音文件。 */
function ring(volume) {
  for (const [i, frequency] of [880, 1320].entries()) {
    const start = audio.currentTime + i * 0.16;
    const [tone, gain] = [audio.createOscillator(), audio.createGain()];
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(volume * 0.4, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.45);
  }
}

/** @param {HTMLElement} root @param {(message: object) => void} send */
export async function openNoticeBar(root, send) {
  const edit = (action, payload) => send({ type: 'edit', store: 'notices', action, payload });
  let { notices, expedition } = completePages(await chrome.storage.local.get(['notices', 'expedition']));

  function draw() {
    const unseen = notices.list.filter(({ isSeen }) => !isSeen);
    root.hidden = unseen.length === 0;
    if (unseen.length === 0) return root.replaceChildren();
    const lines = unseen.slice(0, MAX_SHOWN).map(({ text, at }) => h('li', {}, h('span', {}, text), h('span', { className: 'muted' }, formatAgo(at, Date.now()))));
    const rest = unseen.length - lines.length;
    replaceContent(root, h('ul', {}, lines, rest > 0 && h('li', { className: 'muted' }, `还有 ${rest} 条`)), button('知道了', 'notices-seen', () => edit('seen')));
  }

  /** 后台平时在休眠，探险队到没到时间由面板来看。 */
  function checkExpedition() {
    const run = viewExpedition(expedition, Date.now())?.run;
    if (run?.isFinished && run.announced !== true) {
      edit('expeditionBack', { name: run.name, endsAt: run.endsAt });
      expedition = { ...expedition, run: { ...expedition.run, announced: true } };
    }
  }

  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes.expedition) expedition = completePages({ expedition: changes.expedition.newValue }).expedition;
    if (!changes.notices) return;
    const known = new Set(notices.list.map(({ id }) => id));
    notices = changes.notices.newValue;
    if (notices.list.some(({ id, isSeen }) => !isSeen && !known.has(id))) chime(notices.volume);
    draw();
  });
  setInterval(() => {
    checkExpedition();
    draw();
  }, CHECK_MS);
  checkExpedition();
  draw();
}
