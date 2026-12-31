/**
 * 扩展后台：收到游戏数据 → 更新资料、学习 → 算出建议，存起来给面板显示。
 * 全程不联网，数据只留在本机的 `chrome.storage` 里。
 */
import { buildView } from '../core/advisor.js';
import { reduceBattle } from '../core/battle-state.js';
import { createEvidence, observe } from '../core/damage/observe.js';
import { createLearned, learn } from '../core/learner.js';
import { recordOmens } from '../core/omen-book.js';
import { completePages, editPages, readPage } from '../core/pages/index.js';
import { charactersIn, findParty, readParty, rememberCharacters, rememberParty } from '../core/party.js';
import { rememberStatusNames } from '../core/status-names.js';
import { appendLog, isLogged } from './event-log.js';

/** 从战斗和编队页学到的，直接在原地修改。 */
const createKnowledge = () => ({ learned: createLearned(), book: {}, statusNames: {}, parties: [], roster: {}, evidence: createEvidence() });
/** 玩家在战斗页上的设置。 */
const SETTINGS = { rules: {}, anyModes: {}, preferences: {}, priorities: {} };
/** 关掉浏览器就清空：当前这场战斗。 */
const SESSION_DEFAULTS = { state: null, log: [] };

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

/** 后台随时可能被浏览器休眠，醒来后从存储里恢复。 */
let data = null;
/** 改过、还没存的部分。只写这些，资料多了也不会越写越慢。 */
const unsaved = new Set();
/** 战斗页要不要重新算。看道具、抽卡这些页面时不用。 */
let isViewStale = false;

async function load() {
  if (data) return;
  const saved = await chrome.storage.local.get(null);
  data = { ...createKnowledge(), ...structuredClone(SETTINGS), ...saved, ...completePages(saved), ...(await chrome.storage.session.get(SESSION_DEFAULTS)) };
}

function put(changes) {
  Object.assign(data, changes);
  for (const key of Object.keys(changes)) unsaved.add(key);
}

async function save() {
  const changes = Object.fromEntries([...unsaved].map((key) => [key, data[key]]));
  unsaved.clear();
  if (Object.keys(changes).length > 0) await chrome.storage.local.set(changes);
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

function onGame({ payload }) {
  const { endpoint, path, request, response } = parseJson(payload) ?? {};
  if (typeof endpoint !== 'string') return;
  const event = { endpoint, path: String(path ?? ''), request: parseJson(request), response: parseJson(response) };
  const now = Date.now();
  put(readPage(data, event, now));
  if (!isLogged(endpoint)) return;
  isViewStale = true;
  data.log = appendLog(data.log, event, now);
  if (endpoint === 'deck') onParty(readParty(event.response, now), now);
  else onAction(event, now);
  put(Object.fromEntries(Object.keys(createKnowledge()).map((key) => [key, data[key]])));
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
function setEntry(book, { key, value }) {
  const { [key]: _, ...rest } = data[book];
  put({ [book]: value ? { ...rest, [key]: value } : rest });
  isViewStale = true;
}

/** 消息类型 → 处理函数。除了 game 都来自面板。 */
const HANDLERS = {
  game: onGame,
  setRule: (entry) => setEntry('rules', entry),
  setAnyMode: (entry) => setEntry('anyModes', entry),
  setPreference: (entry) => setEntry('preferences', entry),
  setPriority: (entry) => setEntry('priorities', entry),
  /** 面板上改了某一块页面资料，例如加一条神器规则。 */
  edit: (change) => put(editPages(data, change, Date.now())),
  /** 只清从战斗里学到的，玩家自己设的保留。 */
  forgetLearned() {
    put(createKnowledge());
    isViewStale = true;
  },
};

async function handle(message) {
  await load();
  try {
    HANDLERS[message.type](message);
    if (isViewStale) await chrome.storage.session.set({ state: data.state, view: buildView(data) });
  } catch (error) {
    // 原始数据已经在诊断记录里，把错误显示出来，方便导出后定位。
    await chrome.storage.session.set({ view: { phase: 'error', message: String(error?.stack ?? error) } });
  }
  // 诊断记录和学习数据比较大，等面板更新之后再存，不拖慢显示。
  if (isViewStale) await chrome.storage.session.set({ log: data.log });
  isViewStale = false;
  await save();
}

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message) => {
  if (!Object.hasOwn(HANDLERS, message?.type)) return;
  // 逐条处理，保证前一次行动的结果已经写入。
  queue = queue.then(() => handle(message)).catch(console.error);
});
