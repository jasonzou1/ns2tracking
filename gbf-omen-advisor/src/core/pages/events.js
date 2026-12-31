/**
 * 活动：每种活动的任务做到哪了、战货够抽几箱。
 * 打开活动首页时读一次，之后每打完一场，结算页会带上变了的任务。
 */
import { find, findAll, hasClass, parseTemplate, textOf } from './html.js';
import { dig, isOn, listOf, nameOf, pageOf, quotaIn, toNumber } from './read.js';

/**
 * @typedef {{text: string, reward: string, count: number, limit: number, isDaily: boolean}} Mission
 *
 * @typedef {object} EventState
 * @property {number} at
 * @property {boolean} isOpen 首页上还有这个活动的横幅
 * @property {Mission[]} missions
 * 其余的数字每种活动不一样，见各自的 `read`
 */

/* ---------- 任务 ---------- */

/** 常见的一种：分几个等级，每级有自己的说明和奖励。 */
function leveledMission({ level, level_details: details, progress, max_progress: max, is_all_complete: isComplete, is_daily_mission: isDaily }, daily = isDaily) {
  const detail = Array.isArray(details) ? (details.find((item) => Number(item.level) === Number(level)) ?? details[level]) : details?.[level];
  const limit = toNumber(max) ?? 0;
  return { text: nameOf(detail?.description), reward: nameOf(detail?.reward_name), count: isOn(isComplete) ? limit : (toNumber(progress) ?? 0), limit, isDaily: isOn(daily) };
}

const plainMission = ({ description, reward_name: reward, progress }, isDaily = true) => ({
  text: nameOf(description),
  reward: nameOf(reward),
  count: toNumber(progress?.current) ?? 0,
  limit: toNumber(progress?.max) ?? 0,
  isDaily,
});

/** 写在弹窗模板里的每日任务。做完的不写进度，用 `full` 当作上限。 */
function dailyMissionsIn(page, full) {
  const popup = parseTemplate(find(page, '#tpl-pop-check-daily-mission'));
  return findAll(popup, '.prt-mission-info').map((element) => {
    const isComplete = Boolean(find(element, '.prt-mission-complete'));
    const quota = isComplete ? { count: full, limit: full } : (quotaIn(textOf(find(element, '.prt-mission-progress'))) ?? { count: 0, limit: full });
    return { text: textOf(find(element, '.prt-mission-description')), reward: '', ...quota, isDaily: true };
  });
}

/** 结算页带来的进度，按说明文字对上号。 */
function advance(missions, popup) {
  if (!popup || listOf(popup).length === 0) return missions;
  // 只有一条时直接是那一条，不是列表。
  const progress = popup.progress?.description === undefined ? listOf(popup.progress) : [popup.progress];
  const changes = progress.map((item) => ({ text: nameOf(item.description), count: toNumber(item.numerator), limit: toNumber(item.denominator) }));
  const achieved = listOf(popup.achieve_mission).map((item) => nameOf(item.description));
  return missions.map((mission) => {
    if (achieved.includes(mission.text)) return { ...mission, count: mission.limit };
    const change = changes.find(({ text }) => text === mission.text);
    return change ? { ...mission, count: change.count ?? mission.count, limit: change.limit ?? mission.limit } : mission;
  });
}

/* ---------- 战货箱 ---------- */

/** 每一箱要多少战货：前几箱便宜，后面都一样。`[数量, 箱数]` */
const BOX_COSTS = {
  teamraid: { first: [[1600, 1], [2400, 3], [2000, 56], [10_000, 20]], rest: 15_000 },
  treasureraid: { first: [[1200, 1], [1580, 1], [1980, 1], [2112, 17]], rest: 2104 },
  teamforce: { first: [[1600, 1], [2400, 3], [2000, 16], [10_000, 20]], rest: 15_000 },
};

/** 已经抽到第 `drawn` 箱，手上的战货一共能抽到第几箱。 */
export function boxesFor(type, tokens, drawn) {
  const { first, rest } = BOX_COSTS[type];
  const costs = first.flatMap(([cost, count]) => Array(count).fill(cost));
  let [boxes, left] = [drawn, tokens];
  while (boxes < costs.length && left >= costs[boxes]) {
    left -= costs[boxes];
    boxes += 1;
  }
  return boxes < costs.length ? boxes : boxes + Math.floor(left / rest);
}

/** 战货页写着正在抽第几箱；没写就是还没开始抽。 */
function boxIn(page, pointSelector) {
  const info = page && find(page, '.prt-gacha-infomation');
  if (!info) return { drawn: 0 };
  return { drawn: toNumber(info.attributes['data-box-num']) ?? 0, tokens: toNumber(textOf(find(info, pointSelector))) ?? 0 };
}

/* ---------- 各种活动 ---------- */

/** 四象的讨伐章，按页面上的顺序。 */
const SEALS = ['朱雀', '玄武', '白虎', '青龙', '瑞神'];
/** 结算页里讨伐章的种类。 */
const SEAL_KINDS = ['platinum', 'copper', 'gold', 'silver', 'diamond'];
const RANKS = { 1: 'C 级任务', 2: 'B 级任务', 3: 'A 级任务', 4: 'S 级任务' };

const articlesOf = (option) => Object.fromEntries(listOf(dig(option, 'status', 'article_item')).map((item) => [`${item.item_kind}_${item.id}`, { name: nameOf(item.name), count: toNumber(item.possessed) ?? 0 }]));

/** 剧情活动和剧情复刻一样：每日任务做 5 次，加上几种交换道具。 */
const storyEvent = { read: ({ page, option }) => ({ missions: dailyMissionsIn(page, 5), articles: articlesOf(option) }) };

/**
 * 名字、活动首页的地址、怎么读。
 * @type {Record<string, {label: string, address: RegExp, read: (page: object) => object, afterBattle?: (state: object, result: object) => object}>}
 */
const EVENTS = {
  teamraid: {
    label: '古战场',
    address: /\/teamraid\d+\/top\//,
    read({ page, option, miss }) {
      const info = findAll(find(page, '.prt-progress-info') ?? page, 'em').map(textOf);
      if (info.length < 4) miss('古战场的战货和贡献');
      return {
        missions: listOf(option.mission_beginner_list).map((mission) => leveledMission(mission)),
        tokens: toNumber(info[0]) ?? 0,
        lottery: quotaIn(info[1]) ?? { count: 0, limit: 0 },
        honor: toNumber(info[3]) ?? 0,
        /** 已经领过「特殊奖励」的话，贡献不能再换战货。 */
        isHonorClaimed: Boolean(find(page, '.cnt-enemy-reward-result')),
      };
    },
    afterBattle(state, result) {
      const chest = listOf(dig(result, 'character_message', 'lottery_reward_info')).find(({ item_image: image }) => String(image).includes('30711'));
      const honor = listOf(dig(result, 'event', 'data')).find(({ item_image: image }) => image === 'service');
      return {
        ...state,
        missions: advance(state.missions, dig(result, 'popup_data', 'teamraid_mission_beginner')),
        lottery: { ...state.lottery, count: state.lottery.count + (toNumber(chest?.number) ?? 0) },
        honor: state.honor + (toNumber(honor?.get_num) ?? 0) + (toNumber(honor?.get_bonus_num) ?? 0),
      };
    },
  },
  treasureraid: {
    label: '月末战货',
    address: /\/treasureraid\d+\/top\//,
    read: ({ page, option }) => ({ missions: listOf(option.event_mission_list).map((mission) => leveledMission(mission)), ...boxIn(page, '.txt-gacha-point') }),
    afterBattle: (state, result) => ({ ...state, missions: advance(state.missions, dig(result, 'popup_data', 'treasureraid_mission')) }),
  },
  teamforce: {
    label: '公会战',
    address: /\/teamforce\/top\//,
    read: ({ page, option }) => ({ missions: listOf(option.mission_list).map((mission) => leveledMission(mission, false)), strongLeft: toNumber(textOf(find(page, '.prt-strong-quest-remain'))) ?? 0 }),
    afterBattle: (state, result) => ({ ...state, missions: advance(state.missions, dig(result, 'popup_data', 'teamforce_mission')) }),
  },
  advent: {
    label: '四象降临',
    address: /\/advent\/top\//,
    read({ page }) {
      const tab = find(page, '.prt-boss-tab');
      const seals = tab ? findAll(tab, '.btn-boss-tab').slice(0, SEALS.length).map((element) => toNumber(textOf(element)) ?? 0) : [];
      return { missions: dailyMissionsIn(page, 3), points: toNumber(textOf(find(page, '.prt-point')).split('/')[0]) ?? 0, seals };
    },
    afterBattle(state, result) {
      if (listOf(result.advent_info).length === 0) return state;
      const gained = listOf(dig(result, 'rewards', 'reward_list')).flatMap(listOf);
      const seals = state.seals.map((count, i) => count + gained.filter(({ type }) => type === `item/event/defeat/${SEAL_KINDS[i]}`).reduce((sum, item) => sum + (toNumber(item.count) ?? 0), 0));
      return { ...advanceDaily(state, result), points: state.points + (toNumber(result.advent_info.final_point) ?? 0), seals };
    },
  },
  interlude: {
    label: '转世外传',
    address: /\/interlude\/top\//,
    read({ option, known, miss }) {
      const progress = option.current_progress;
      if (!progress) miss('转世外传的进度');
      const daily = listOf(option.daily_popup).map((mission) => plainMission(mission));
      const ranks = Object.entries(RANKS).map(([rank, text]) => ({ ...plainMission({ progress: dig(progress, 'missions_cleared', rank) }, false), text }));
      // 每日任务做完之后首页就不再写了，留着上次的。
      return { missions: [...(daily.length > 0 ? daily : (known?.missions.filter(({ isDaily }) => isDaily) ?? [])), ...ranks], tokens: toNumber(progress?.sephira_token_balance) ?? 0 };
    },
    afterBattle(state, result) {
      const changes = listOf(dig(result, 'replicard', 'event_mission_result', 'mission_list')).map((mission) => plainMission(mission));
      const missions = state.missions.map((mission) => ({ ...mission, ...pickProgress(changes.find(({ text }) => mission.isDaily && text === mission.text)) }));
      return { ...state, missions, tokens: state.tokens + (toNumber(dig(result, 'interlude_info', 'token')) ?? 0) };
    },
  },
  biography: { label: '剧情活动', address: /\/biography\d+\/top\//, ...storyEvent, afterBattle: afterStoryBattle },
  solotreasure: { label: '剧情复刻', address: /\/solotreasure\d+\/top\//, ...storyEvent, afterBattle: afterStoryBattle },
  alchemist: {
    label: '炼金',
    address: /\/frontier\/alchemy\//,
    read: ({ option }) => ({ missions: listOf(option.event_mission_list).map((mission) => leveledMission(mission)), tokens: toNumber(dig(option, 'event_item', 'item_num')) ?? 0 }),
    afterBattle: (state, result) => ({ ...state, tokens: toNumber(listOf(dig(result, 'alchemist', 'lottery_reward_info'))[0]?.possession_num) ?? state.tokens }),
  },
  godslayer: {
    label: '神灭战',
    address: /\/godslayer\/top\//,
    read: ({ response }) => ({
      missions: listOf(response.boss_quest_mission).map(({ quest_name: name, item_message: reward, is_clear: clears, is_daily_mission: isDaily }) => {
        const done = listOf(clears);
        return { text: nameOf(name), reward: nameOf(reward), count: done.filter(isOn).length, limit: done.length, isDaily: isOn(isDaily) };
      }),
      level: toNumber(dig(response, 'memorial_info', 'memorial_level')) ?? 0,
    }),
  },
  terra: {
    label: '十天众战记',
    address: /\/terra\//,
    read: ({ option }) => ({
      missions: [...listOf(option.daily_mission_list).map((mission) => leveledMission(mission, true)), ...listOf(option.mission_list).map((mission) => leveledMission(mission, false))],
      steps: toNumber(dig(option, 'map_info', 'current_walk_point')) ?? 0,
      loop: toNumber(dig(option, 'map_info', 'current_loop_num')) ?? 0,
      toGoal: toNumber(dig(option, 'map_info', 'remain_square_num_to_goal')) ?? 0,
    }),
    afterBattle(state, result) {
      const popup = dig(result, 'popup_data', 'terra');
      return { ...state, missions: advance(state.missions, popup?.mission), steps: toNumber(dig(popup, 'walk_point', 'walk_point_after')) ?? state.steps };
    },
  },
};

const pickProgress = (mission) => (mission ? { count: mission.count, limit: mission.limit } : {});

/** 结算页写着每日任务的说明和做了几次。 */
function advanceDaily(state, result) {
  const daily = dig(result, 'popup_data', 'daily_mission');
  if (!daily) return state;
  const change = { count: toNumber(daily.num) ?? 0, limit: toNumber(daily.max_num) ?? 0 };
  return { ...state, missions: state.missions.map((mission) => (mission.text === nameOf(daily.comment) ? { ...mission, ...change } : mission)) };
}

function afterStoryBattle(state, result) {
  const gained = listOf(dig(result, 'rewards', 'reward_list')).flatMap((list) => Object.entries(list ?? {}));
  const articles = { ...state.articles };
  for (const [key, item] of gained) {
    if (articles[key]) articles[key] = { ...articles[key], count: articles[key].count + (toNumber(item.count) ?? 0) };
  }
  return { ...advanceDaily(state, result), articles };
}

const typeAt = (path) => Object.keys(EVENTS).find((type) => EVENTS[type].address.test(path));
const change = (state, type, entry) => ({ ...state, [type]: { ...state[type], ...entry } });

export const events = {
  /** 活动的种类 → 读到的内容。 @type {Record<string, EventState>} */
  initial: {},
  on: {
    eventTop(state, { path, response }, { now, miss }) {
      const type = typeAt(path);
      const option = response?.option;
      // 神灭战的数据直接在最外层。没有内容的，是活动已经结束或者只跳转到别的页面。
      if (!type || (!option && type !== 'godslayer')) return state;
      const page = pageOf(response) ?? { tag: '', attributes: {}, children: [] };
      const { missions, ...numbers } = EVENTS[type].read({ page, option: option ?? {}, response, known: state[type], miss });
      if (missions.length === 0) miss(`${EVENTS[type].label}的任务`);
      return change(state, type, { at: now, isOpen: true, missions: missions.filter(({ text }) => text), ...numbers });
    },
    eventMissions(state, { response }) {
      const { interlude } = state;
      if (!interlude) return state;
      const daily = listOf(response?.list).filter(({ mission_rank: rank }) => !rank).map((mission) => plainMission(mission));
      const isKnown = ({ text }) => interlude.missions.some((mission) => mission.isDaily && mission.text === text);
      const missions = interlude.missions.map((mission) => ({ ...mission, ...(mission.isDaily && pickProgress(daily.find(({ text }) => text === mission.text))) }));
      return change(state, 'interlude', { missions: [...daily.filter((mission) => !isKnown(mission)), ...missions] });
    },
    eventBox(state, { path, response }) {
      const type = path.includes('/teamforce/') ? 'teamforce' : 'teamraid';
      if (!state[type]) return state;
      return change(state, type, boxIn(pageOf(response), '.txt-current-point'));
    },
    /** 首页的横幅说明哪些活动还开着。 */
    mypage(state, { response }) {
      const page = pageOf(response);
      const banners = page ? findAll(page, '.btn-global-banner').map(({ attributes }) => attributes['data-href'] ?? '') : [];
      const open = banners.filter((href) => href.startsWith('event')).map((href) => href.split('/')[1]?.replace(/\d+$/, ''));
      if (banners.length === 0) return state;
      return Object.fromEntries(Object.entries(state).map(([type, event]) => [type, { ...event, isOpen: open.includes(type) }]));
    },
    result(state, { response }) {
      const result = dig(response, 'option', 'result_data');
      if (!result) return state;
      const next = Object.entries(state).map(([type, event]) => [type, event.isOpen ? (EVENTS[type].afterBattle?.(event, result) ?? event) : event]);
      return Object.fromEntries(next);
    },
  },
  actions: {
    setHonorGoal: (state, value) => (state.teamraid ? change(state, 'teamraid', { honorGoal: toNumber(value) }) : state),
    hide: (state, type) => (state[type] ? change(state, type, { isOpen: false }) : state),
  },
};

/* ---------- 显示 ---------- */

/** 每 100 万贡献能换 60 个战货。 */
const tokensWithHonor = ({ tokens, honor, isHonorClaimed }) => tokens + (isHonorClaimed ? 0 : Math.floor((honor / 1_000_000) * 60));
const TERRA_LOOP = 1200;

/** 每种活动除了任务还要看的数字。 */
const NUMBERS = {
  teamraid: (event) => [
    { label: '战货够抽到', value: `第 ${boxesFor('teamraid', tokensWithHonor(event), event.drawn ?? 0)} 箱` },
    { label: '果报的古箱', quota: event.lottery },
    { label: '贡献', value: event.honor },
    event.honorGoal > 0 && { label: '离目标还差', value: Math.max(0, event.honorGoal - event.honor) },
  ],
  treasureraid: (event) => [{ label: '战货够抽到', value: `第 ${boxesFor('treasureraid', event.tokens ?? 0, event.drawn ?? 0)} 箱` }],
  teamforce: (event) => [
    { label: '战货够抽到', value: `第 ${boxesFor('teamforce', event.tokens ?? 0, event.drawn ?? 0)} 箱` },
    { label: '强敌今天还能打', value: event.strongLeft },
  ],
  advent: (event) => [{ label: '点数', value: event.points }, ...event.seals.map((count, i) => ({ label: `${SEALS[i]}讨伐章`, value: count }))],
  interlude: (event) => [{ label: '代币', value: event.tokens }],
  biography: storyNumbers,
  solotreasure: storyNumbers,
  alchemist: (event) => [{ label: '代币', value: event.tokens }],
  godslayer: (event) => [{ label: '纪念等级', value: event.level }],
  terra({ steps, loop, toGoal }) {
    const beyond = steps - toGoal;
    return [{ label: '步数够走到', value: `第 ${loop + (beyond >= 0 ? 1 + Math.floor(beyond / TERRA_LOOP) : 0)} 圈` }];
  },
};
function storyNumbers({ articles }) {
  return Object.entries(articles).map(([key, { name, count }]) => ({ label: name || `道具 ${key}`, value: count }));
}

/** 开着的活动，最近看过的在前。没做完的任务排前面。 */
export function viewEvents(state) {
  return Object.entries(state)
    .filter(([, { isOpen }]) => isOpen)
    .sort(([, a], [, b]) => b.at - a.at)
    .map(([type, event]) => {
      const missions = event.missions.map((mission) => ({ ...mission, isDone: mission.limit > 0 && mission.count >= mission.limit }));
      return { type, label: EVENTS[type].label, at: event.at, numbers: NUMBERS[type](event).filter(Boolean), missions: missions.sort((a, b) => Number(a.isDone) - Number(b.isDone)), honorGoal: event.honorGoal ?? null };
    });
}
