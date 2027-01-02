/**
 * 扩展后台：收到游戏数据 → 更新资料、学习 → 算出建议，存起来给面板显示。
 * 全程不联网，数据只留在本机的 `chrome.storage` 里。
 */
import { buildView } from '../core/advisor.js';
import { restorable } from '../core/backup.js';
import { reduceBattle } from '../core/battle-state.js';
import { createEvidence, observe } from '../core/damage/observe.js';
import { createLearned, learn } from '../core/learner.js';
import { recordOmens } from '../core/omen-book.js';
import { listParties } from '../core/pages/current.js';
import { completePages, editPages, emptyPages, readPage } from '../core/pages/index.js';
import { addNotices, countUnseen, findNotices } from '../core/pages/notices.js';
import { charactersIn, findParty, rememberCharacters } from '../core/party.js';
import { recordBattle } from '../core/record/battles.js';
import { rememberStatusNames } from '../core/status-names.js';
import { upgradeKnowledge } from '../core/upgrade.js';
import { appendLog, isLogged } from './event-log.js';

/** 从战斗里学到的，直接在原地修改。 */
const createKnowledge = () => ({ learned: createLearned(), book: {}, statusNames: {}, roster: {}, evidence: createEvidence() });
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
  const stored = await chrome.storage.local.get(null);
  const saved = upgradeKnowledge(stored);
  for (const key of Object.keys(saved)) if (saved[key] !== stored[key]) unsaved.add(key);
  data = { ...createKnowledge(), ...structuredClone(SETTINGS), ...saved, ...completePages(saved), ...(await chrome.storage.session.get(SESSION_DEFAULTS)) };
  showBadge();
}

function put(changes) {
  Object.assign(data, changes);
  for (const key of Object.keys(changes)) unsaved.add(key);
}

async function save() {
  if (unsaved.has('notices')) showBadge();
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
  const before = { ...data };
  put(readPage(data, event, now));
  if (isLogged(endpoint)) onLogged(event, now);
  else record(event, { before: data.state, after: data.state, outcome: null }, now);
  const notices = addNotices(data.notices, findNotices(event, before, data), now);
  if (notices !== data.notices) put({ notices });
}

/** 战斗和编队：除了资料，还要学习、重新算建议。 */
function onLogged(event, now) {
  isViewStale = true;
  data.log = appendLog(data.log, event, now);
  if (event.endpoint === 'deck') onParty(now);
  else onAction(event, now);
  put(Object.fromEntries(Object.keys(createKnowledge()).map((key) => [key, data[key]])));
}

/** 刚读到的那支队伍排在最前面。编队页上没有技能，先记下有这些角色。 */
function onParty(now) {
  const [party] = data.parties;
  if (party) rememberCharacters(data.roster, [...party.members, ...party.bench].map(({ id, name, element = '' }) => ({ id, name, element })), now);
}

function onAction(event, now) {
  rememberStatusNames(data.statusNames, event.response);
  const result = reduceBattle(data.state, event, data.statusNames);
  record(event, { before: data.state, after: result.state, outcome: result.outcome }, now);
  if (event.endpoint === 'start' && result.state) rememberCharacters(data.roster, charactersIn(result.state), now);
  if (result.outcome) {
    learn(data.learned, result.outcome, now);
    observe(data.evidence, result.outcome, findParty(listParties(data), result.outcome.before), now);
  }
  if (result.state) recordOmens(data.book, result, now);
  data.state = result.state;
}

/** 写进战斗记录。 */
function record(event, change, now) {
  const battles = recordBattle(data.battles, event, change, data.room?.choices ?? {}, now);
  if (battles !== data.battles) put({ battles });
}

/** 插件图标上的数字：还有几条提醒没看。 */
function showBadge() {
  const count = countUnseen(data.notices);
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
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
  /** 换成备份里的。伤害计算页、练习场和图片的设置由它们自己管，这里只是代为保存。 */
  restore({ data: backup }) {
    const blank = { ...createKnowledge(), ...SETTINGS, ...emptyPages(), calculator: {}, practice: {}, pictures: {} };
    const saved = upgradeKnowledge(restorable(backup, blank));
    put({ ...saved, ...completePages({ ...data, ...saved }) });
    isViewStale = true;
  },
  /** 只清从战斗里学到的、读到的队伍和遇到过的敌人，玩家自己设的、各种记录都保留。 */
  forgetLearned() {
    const { parties, current, encounters } = emptyPages();
    put({ ...createKnowledge(), parties, current, encounters });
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

/** 「计算」页的设置由它自己存，这边预测伤害时也要用。 */
chrome.storage.local.onChanged.addListener(({ calculator }) => {
  if (data && calculator) data.calculator = calculator.newValue;
});

/** 打开浏览器时图标上的数字是空的，重新写上。 */
chrome.runtime.onStartup.addListener(load);

let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message) => {
  if (!Object.hasOwn(HANDLERS, message?.type)) return;
  // 逐条处理，保证前一次行动的结果已经写入。
  queue = queue.then(() => handle(message)).catch(console.error);
});
