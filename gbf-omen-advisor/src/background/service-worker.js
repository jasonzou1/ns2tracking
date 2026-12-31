/**
 * 扩展后台：收到战斗数据 → 更新状态 → 学习 → 算出建议，存起来给面板显示。
 * 全程不联网，数据只留在本机的 `chrome.storage` 里。
 */
import { buildView } from '../core/advisor.js';
import { reduceBattle } from '../core/battle-state.js';
import { createEvidence, observe } from '../core/damage/observe.js';
import { createLearned, learn } from '../core/learner.js';
import { recordOmens } from '../core/omen-book.js';
import { charactersIn, findParty, readParty, rememberCharacters, rememberParty } from '../core/party.js';
import { rememberStatusNames } from '../core/status-names.js';
import { appendLog } from './event-log.js';

/** 长期保存：学到的数据、玩家的设置、状态字典，以及伤害计算要用的队伍、角色和反推倍率的线索。 */
const LOCAL_DEFAULTS = {
  learned: createLearned(),
  book: {},
  rules: {},
  anyModes: {},
  preferences: {},
  priorities: {},
  statusNames: {},
  parties: [],
  roster: {},
  evidence: createEvidence(),
};
/** 关掉浏览器就清空：当前这场战斗。 */
const SESSION_DEFAULTS = { state: null, log: [] };

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

/** 后台随时可能被浏览器休眠，醒来后从存储里恢复。 */
let data = null;
async function load() {
  data ??= { ...(await chrome.storage.local.get(LOCAL_DEFAULTS)), ...(await chrome.storage.session.get(SESSION_DEFAULTS)) };
}

/** 诊断记录和学习数据比较大，等面板更新之后再存，不拖慢显示。 */
async function saveRest() {
  const { state, log, ...settings } = data;
  await chrome.storage.session.set({ log });
  await chrome.storage.local.set(settings);
}

/** 数据来自网页，格式不对时当作没有。 */
function parseJson(text) {
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function onBattle({ payload }) {
  const { endpoint, request, response } = parseJson(payload) ?? {};
  if (typeof endpoint !== 'string') return;
  const event = { endpoint, request: parseJson(request), response: parseJson(response) };
  const now = Date.now();
  data.log = appendLog(data.log, event, now);
  if (endpoint === 'deck') onParty(readParty(event.response, now), now);
  else onAction(event, now);
}

function onParty(party, now) {
  if (!party) return;
  data.parties = rememberParty(data.parties, party);
  rememberCharacters(data.roster, [...party.members, ...party.bench], now);
}

function onAction(event, now) {
  rememberStatusNames(data.statusNames, event.response);
  const result = reduceBattle(data.state, event, data.statusNames);
  if (event.endpoint === 'start' && result.state) rememberCharacters(data.roster, charactersIn(result.state), now);
  if (result.outcome) {
    learn(data.learned, result.outcome, now);
    observe(data.evidence, result.outcome, findParty(data.parties, result.outcome.before), now);
  }
  if (result.state) recordOmens(data.book, result, now);
  data.state = result.state;
}

/** 值为空表示取消设置。 */
function setEntry(book, key, value) {
  if (value) book[key] = value;
  else delete book[key];
}

/** 消息类型 → 处理函数。除了 battle 都来自面板。 */
const HANDLERS = {
  battle: onBattle,
  setRule: ({ key, value }) => setEntry(data.rules, key, value),
  setAnyMode: ({ key, value }) => setEntry(data.anyModes, key, value),
  setPreference: ({ key, value }) => setEntry(data.preferences, key, value),
  setPriority: ({ key, value }) => setEntry(data.priorities, key, value),
  /** 只清从游戏里读到的，玩家自己设的保留。 */
  forgetLearned: () =>
    Object.assign(data, { learned: createLearned(), book: {}, statusNames: {}, parties: [], roster: {}, evidence: createEvidence() }),
};

async function handle(message) {
  await load();
  try {
    HANDLERS[message.type](message);
    await chrome.storage.session.set({ state: data.state, view: buildView(data) });
  } catch (error) {
    // 原始数据已经在诊断记录里，把错误显示出来，方便导出后定位。
    await chrome.storage.session.set({ view: { phase: 'error', message: String(error?.stack ?? error) } });
  }
  await saveRest();
}

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message) => {
  if (!Object.hasOwn(HANDLERS, message?.type)) return;
  // 逐条处理，保证前一次行动的结果已经写入。
  queue = queue.then(() => handle(message)).catch(console.error);
});
