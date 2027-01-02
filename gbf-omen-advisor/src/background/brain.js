/**
 * 后台的全部判断：收到游戏数据 → 更新资料、学习 → 算出建议。
 * 不碰浏览器的接口，存和取由 service-worker.js 负责，所以测试里可以整个跑起来。
 */
import { buildView } from '../core/advisor.js';
import { restorable } from '../core/backup.js';
import { reduceBattle } from '../core/battle-state.js';
import { createEvidence, observe } from '../core/damage/observe.js';
import { createLearned, learn } from '../core/learner.js';
import { bringUp, emptyFights, follow, frontOf, hearIn, isFrontResult, putAway, raidFor, raidHeardBy, raidIn } from '../core/live/fights.js';
import { emptyProbe, noteError, noteLink, noteMessage, noteStranger } from '../core/live/probe.js';
import { readPush } from '../core/live/push.js';
import { standingsOf } from '../core/live/standings.js';
import { recordOmens } from '../core/omen-book.js';
import { listParties } from '../core/pages/current.js';
import { completePages, editPages, emptyPages, readPage } from '../core/pages/index.js';
import { addNotices, findNotices, findTeamNotices } from '../core/pages/notices.js';
import { raidIdIn } from '../core/pages/quests.js';
import { followRaid } from '../core/pages/raids.js';
import { charactersIn, findParty, rememberCharacters } from '../core/party.js';
import { closeRecord, noteRanking, recordBattle } from '../core/record/battles.js';
import { rememberStatusNames } from '../core/status-names.js';
import { upgradeKnowledge } from '../core/upgrade.js';
import { appendLog, isLogged } from './event-log.js';

/** 从战斗里学到的，直接在原地修改。 */
const createKnowledge = () => ({ learned: createLearned(), book: {}, statusNames: {}, roster: {}, evidence: createEvidence() });
/** 玩家在战斗页上的设置。 */
const createSettings = () => ({ rules: {}, anyModes: {}, preferences: {}, priorities: {} });

/** 关掉浏览器就清空的：正在打的几场，和诊断记录。 */
export const emptySession = () => ({ ...emptyFights(), log: [] });
const SESSION_KEYS = new Set(Object.keys(emptySession()));

/** 推送的格式见过以后，次数隔这么久才存一次。人多的时候一秒能来十几条。 */
const SAVE_PROBE_EVERY = 60_000;

/** 数据来自网页，格式不对时当作没有。 */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
const parseRecord = (text) => {
  const value = parseJson(text);
  return typeof value === 'object' ? value : null;
};

/**
 * @typedef {object} Changes 改过、还没存的部分。只存这些，资料多了也不会越存越慢
 * @property {Record<string, any>} session 面板正等着看的
 * @property {Record<string, any>} log     诊断记录，比较大
 * @property {Record<string, any>} local   要一直留着的
 */

/**
 * @param {Record<string, any>} stored  一直留着的资料
 * @param {Record<string, any>} session 见 emptySession
 */
export function createBrain(stored, session) {
  const saved = upgradeKnowledge(stored);
  const data = { ...createKnowledge(), ...createSettings(), probe: emptyProbe(), ...saved, ...completePages(saved), ...session };
  const changed = new Set(Object.keys(saved).filter((key) => saved[key] !== stored[key]));
  let probeSavedAt = 0;

  function put(changes) {
    Object.assign(data, changes);
    for (const key of Object.keys(changes)) changed.add(key);
  }

  /* ---------- 重新算建议 ---------- */

  /** 哪几场要重新算。看道具、抽卡这些页面时都不用。 */
  const stale = new Set();
  /** 还没有在打哪一场时，也要算一次，面板才知道是在等。 */
  const FRONT = '';
  const touch = (raidId) => stale.add(raidId === raidIn(data) ? FRONT : raidId);
  const touchAll = () => [FRONT, ...Object.keys(data.parked)].forEach((raidId) => stale.add(raidId));

  /** 原始数据已经在诊断记录里，把错误显示出来，方便导出后定位。 */
  const errorView = (error) => ({ phase: 'error', message: String(error?.stack ?? error) });
  function viewOf(fight) {
    try {
      return buildView({ ...data, ...fight });
    } catch (error) {
      return errorView(error);
    }
  }

  function refreshViews() {
    for (const raidId of stale) {
      const fight = data.parked[raidId];
      if (raidId === FRONT) put({ view: viewOf({}) });
      else if (fight) put({ parked: { ...data.parked, [raidId]: { ...fight, view: viewOf(fight) } } });
    }
    stale.clear();
  }

  /* ---------- 自己的接口 ---------- */

  function onGame({ payload }, from, now) {
    const { endpoint, path, request, response } = parseRecord(payload) ?? {};
    if (typeof endpoint !== 'string') return;
    const event = { endpoint, path: String(path ?? ''), request: parseRecord(request), response: parseRecord(response) };
    if (endpoint === 'stranger') return saveProbe(noteStranger(data.probe, event, now), now);
    const raidId = raidFor(data, event, from.tab);
    if (raidId !== null) put(bringUp(data, raidId, from, now));
    const before = { ...data };
    put(readPage(data, event, now));
    if (isLogged(endpoint)) onLogged(event, from, now);
    else record(event, { before: data.state, after: data.state, outcome: null }, now);
    notify(findNotices(event, before, data), now);
  }

  /** 战斗和编队：除了资料，还要学习、重新算建议。 */
  function onLogged(event, from, now) {
    put({ log: appendLog(data.log, event, now) });
    stale.add(FRONT);
    if (event.endpoint === 'deck') onParty(now);
    else if (event.endpoint === 'result' && !isFrontResult(data, event, from.tab)) put(putAway(data, raidIdIn(event.path)));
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
    const before = data.state;
    const result = reduceBattle(before, event, data.statusNames);
    record(event, { before, after: result.state, outcome: result.outcome }, now);
    if (event.endpoint === 'start' && result.state) rememberCharacters(data.roster, charactersIn(result.state), now);
    if (result.outcome) {
      learn(data.learned, result.outcome, now);
      observe(data.evidence, result.outcome, findParty(listParties(data), result.outcome.before), now);
    }
    if (result.state) recordOmens(data.book, result, now);
    put({ state: result.state });
    followTeam(event, before, now);
  }

  /** 写进战斗记录。 */
  function record(event, change, now) {
    const battles = recordBattle(data.battles, event, change, data.room?.choices ?? {}, now);
    if (battles !== data.battles) put({ battles });
  }

  /** 自己的行动也算进这一场的动静里。 */
  function followTeam(event, before, now) {
    const raidId = data.state?.raidId;
    const honor = data.battles.find((battle) => battle.raidId === raidId)?.honor ?? 0;
    const live = follow(data.live, event, { before, after: data.state, honor }, data.statusNames, now);
    if (live !== data.live) {
      put({ live });
      recordPlace(raidId, live);
    }
    if (data.state) listRaid(data, now);
  }

  /** 自己排第几，写进战斗记录。 */
  function recordPlace(raidId, live) {
    const { mine } = standingsOf(live);
    if (!mine || live.listed === 0) return;
    const battles = noteRanking(data.battles, raidId, mine.points, { place: mine.place, of: live.listed, share: live.isTopOnly ? null : mine.share });
    if (battles !== data.battles) put({ battles });
  }

  /** 主页「参加中的副本」里的那一行也跟着变。 @param {import('../core/live/fights.js').Fight} fight */
  function listRaid(fight, now) {
    const raids = followRaid(data.raids, fight, now);
    if (raids !== data.raids) put({ raids });
  }

  /* ---------- 服务器推来的 ---------- */

  /** 推送的格式还没有全部见过，有一条读不懂时不能连累建议，也不能连累后面的。 */
  function onPush({ items }, { tab }) {
    for (const { at, payload } of items) {
      const { report, name, body } = parseRecord(payload) ?? {};
      try {
        if (report) saveProbe(noteLink(data.probe, report, at), at);
        else if (typeof name === 'string') onNews(name, parseJson(body), tab, at);
      } catch (error) {
        saveProbe(noteError(data.probe, error, at), at);
      }
    }
  }

  function onNews(name, body, tab, at) {
    saveProbe(noteMessage(data.probe, name, body, at), at);
    const push = readPush(body);
    const raidId = push && raidHeardBy(data, tab, at);
    if (!raidId) return;
    const isFront = raidId === raidIn(data);
    const before = isFront ? frontOf(data) : data.parked[raidId];
    const after = hearIn(before, push, data.statusNames, tab, at);
    if (isFront) put(Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key])));
    else put({ parked: { ...data.parked, [raidId]: after } });
    if (after.state !== before.state) touch(raidId);
    listRaid(after, at);

    const { battles } = data;
    if (after.state.ended && !before.state.ended) put({ battles: closeRecord(battles, raidId) });
    if (after.state.ended) recordPlace(raidId, after.live);
    notify([...findNotices({ endpoint: 'push' }, { ...data, battles }, data), ...findTeamNotices(before, after, { settings: data.notices, isFront })], at);
  }

  function saveProbe({ probe, isNews }, now) {
    data.probe = probe;
    if (!isNews && now - probeSavedAt < SAVE_PROBE_EVERY) return;
    probeSavedAt = now;
    changed.add('probe');
  }

  function notify(found, now) {
    const notices = addNotices(data.notices, found, now);
    if (notices !== data.notices) put({ notices });
  }

  /* ---------- 来自面板的 ---------- */

  /** 值为空表示取消设置。 */
  function setEntry(book, { key, value }) {
    const { [key]: _, ...rest } = data[book];
    put({ [book]: value ? { ...rest, [key]: value } : rest });
    touchAll();
  }

  /** 消息类型 → 处理函数。 */
  const handlers = {
    // 来自游戏页面
    game: onGame,
    push: onPush,
    // 来自面板
    setRule: (entry) => setEntry('rules', entry),
    setAnyMode: (entry) => setEntry('anyModes', entry),
    setPreference: (entry) => setEntry('preferences', entry),
    setPriority: (entry) => setEntry('priorities', entry),
    /** 面板上改了某一块页面资料，例如加一条神器规则。 */
    edit: (change, _, now) => put(editPages(data, change, now)),
    /** 不想再看另一个窗口的那一场了。 */
    putAway: ({ raidId }) => put(putAway(data, raidId)),
    /** 换成备份里的。伤害计算页、练习场和图片的设置由它们自己管，这里只是代为保存。 */
    restore({ data: backup }) {
      const blank = { ...createKnowledge(), ...createSettings(), ...emptyPages(), calculator: {}, practice: {}, pictures: {} };
      const restored = upgradeKnowledge(restorable(backup, blank));
      put({ ...restored, ...completePages({ ...data, ...restored }) });
      touchAll();
    },
    /** 只清从战斗里学到的、读到的队伍和遇到过的敌人，玩家自己设的、各种记录都保留。 */
    forgetLearned() {
      const { parties, current, encounters } = emptyPages();
      put({ ...createKnowledge(), parties, current, encounters });
      touchAll();
    },
  };

  return {
    data,
    /** @param {{type: string}} message @param {{tab: number|null, window: number|null}} from 哪个标签页发来的 */
    handle(message, from, now) {
      if (!Object.hasOwn(handlers, message.type)) return;
      try {
        handlers[message.type](message, from, now);
        refreshViews();
      } catch (error) {
        stale.clear();
        put({ view: errorView(error) });
      }
    },
    /** 取走改过的部分，拿去存。 @returns {Changes} */
    takeChanges() {
      const pick = (isWanted) => Object.fromEntries([...changed].filter(isWanted).map((key) => [key, data[key]]));
      const isLog = (key) => key === 'log';
      const changes = { session: pick((key) => SESSION_KEYS.has(key) && !isLog(key)), log: pick(isLog), local: pick((key) => !SESSION_KEYS.has(key)) };
      changed.clear();
      return changes;
    },
  };
}
