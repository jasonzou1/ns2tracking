/**
 * 游戏页面里的只读监听器。
 *
 * 只做两件事：游戏自己的 AJAX 请求成功之后，把服务器返回的原文抄一份交给扩展；
 * 多人战里服务器主动推给页面的消息（队友的动静），也抄一份。
 * 不发请求，不改请求和返回值，不碰页面元素，也不替玩家点任何东西。
 */
(() => {
  const CHANNEL = 'gbf-omen-advisor:game';
  const PUSH_CHANNEL = 'gbf-omen-advisor:push';
  const JQUERY_POLL_MS = 200;
  const PUSH_POLL_MS = 1000;

  const tell = (channel, detail) => window.dispatchEvent(new CustomEvent(channel, { detail: JSON.stringify(detail) }));

  /* ---------- 游戏自己的请求 ---------- */

  /** 战斗接口。大部分以 `.json` 结尾，奥义开关（special_skill_setting）没有。 */
  const BATTLE_API = /\/rest\/(?:multi)?raid\/([a-z_]+)(?:\.json)?(?:\?|$)/;
  const BATTLE = new Set([
    'start',
    'normal_attack_result',
    'ability_result',
    'summon_result',
    'fatal_chain_result',
    'group_gauge_action_result',
    'temporary_item_result',
    'event_temporary_item_result',
    'arcarum_temporary_item_result',
    'user_recovery',
    'guard_setting',
    'special_skill_setting',
    'get_select_if',
    'get_hiddenweapon',
    'assist_check',
  ]);

  /** 其余要读的页面：名字 → 地址。不在这里的一概不看。 */
  const PAGES = Object.entries({
    // 战斗前后
    result: /\/result(?:multi)?\/content\/(?:index|skip_raid)\/\d/,
    resultDetail: /\/result(?:multi)?\/content\/detail\/\d/,
    lobby: /\/lobby\/content\/room_member/,
    supporter: /\/quest\/content\/supporter\w*\//,
    questCheck: /\/quest\/check_multi_start/,
    questCost: /\/quest\/quest_data/,
    replicardCost: /\/rest\/replicard\/user_aap_recovery_info/,
    questStart: /\/quest\/create_quest/,
    raidJoin: /\/quest\/raid_deck_data_create/,
    questSkip: /\/rest\/quest\/questskip\/skip/,
    skipList: /\/rest\/quest\/skip_quest_list/,
    joinedRaids: /\/quest\/content\/newassist\/|\/rest\/quest\/assist_list\/0/,
    unclaimedRaids: /\/quest\/unclaimed_reward/,
    // 编队、角色、武器、神器
    deck: /\/party\/deck/,
    deckSetting: /\/party\/(?:save_)?calculate_setting/,
    job: /\/party\/job_equipped/,
    jobAuto: /\/job\/fullautosetting\/pc_full_auto_setting/,
    character: /\/(?:party|npc)\/npc\//,
    characterAuto: /\/npc\/full_auto_ability_setting/,
    characterBonus: /\/npczenith\/content\/index/,
    weapons: /\/weapon\/(?:(?:container_)?list|(?:recycling|decompose)\/list)\//,
    artifacts: /\/rest\/artifact\/list/,
    artifactMark: /\/rest\/artifact\/set_(?:locked|unnecessary)/,
    artifactUsage: /\/rest\/artifact\/npc_artifact_skill_usage_analytics\//,
    // 首页、道具、抽卡
    mypage: /\/user\/content\/index/,
    /** 只认自己的资料页：地址里的编号和自己的账号一样。 */
    profile: /\/profile\/content\/index\/(\d+)\?(?:.*&)?uid=\1(?:&|$)/,
    supportSummons: /\/profile\/(?!content\/)[^?]*summon/,
    displayItems: /\/item\/[a-z]+_display_select_item/,
    recoveryItems: /\/item\/recovery_and_evolution_list_by_filter_mode/,
    gachaList: /\/gacha\/list/,
    gachaRates: /\/gacha\/provision_ratio\/legend\/\d/,
    gachaCharacters: /\/gacha\/content\/release\/legend\/\d/,
    gachaResult: /\/gacha\/result\/[^?]*legend/,
    // 探险队
    expedition: /\/vyrnsampo\/content\/area_index/,
    expeditionArea: /\/vyrnsampo\/content\/area\//,
    expeditionCrew: /\/rest\/vyrnsampo\/crew_list/,
    expeditionGear: /\/rest\/vyrnsampo\/equip_cosmetic_list/,
    // 沙盒的肉鸽
    dungeon: /\/arcarum3\/(?:start_dungeon|dungeon\/)/,
    // 活动
    eventTop:
      /\/(?:treasureraid|biography|solotreasure)\d+\/top\/content\/newindex|\/teamraid\d+\/top\/content\/index|\/teamforce\/top\/content\/index|\/advent\/top\/content\/newindex|\/interlude\/top\/content\/index|\/frontier\/alchemy\/content\/index|\/terra\/content\/index|\/rest\/godslayer\/top\/quest_list/,
    eventMissions: /\/rest\/interlude\/mission\/mission_list/,
    eventBox: /\/(?:teamraid\d+|teamforce)\/gacha\/content\/index/,
    eventRanking: /\/teamraid\d+\/ranking\/content\/(?:user|totalguild)/,
  });

  function nameOf(url) {
    const battle = BATTLE_API.exec(url)?.[1];
    return BATTLE.has(battle) ? battle : PAGES.find(([, address]) => address.test(url))?.[0];
  }

  /**
   * 战斗里没见过的接口，例如点开参战者名单时的。后台只记下它的格式，不记内容，
   * 以后要用时才知道怎么读。聊天的不看；同一个接口看一次就够了。
   */
  const strangers = new Set();
  function strangerIn(url) {
    const name = BATTLE_API.exec(url)?.[1];
    if (!name || /chat|stamp|comment/.test(name) || strangers.has(name)) return undefined;
    strangers.add(name);
    return 'stranger';
  }

  /** 去掉网址和问号后面的部分，那里有账号。 */
  const pathOf = (url) => url.replace(/^[a-z]+:\/\/[^/]*/, '').split('?', 1)[0];

  function onAjaxSuccess(_event, xhr, settings, data) {
    // 这里抛错会打断游戏自己的流程，所以全部吞掉。
    try {
      const url = String(settings?.url ?? '');
      const endpoint = nameOf(url) ?? strangerIn(url);
      if (!endpoint) return;
      const request = typeof settings.data === 'string' ? settings.data : null;
      // 优先用原文：游戏的回调先执行，data 对象可能已经被它改过。
      const response = typeof xhr?.responseText === 'string' ? xhr.responseText : JSON.stringify(data);
      tell(CHANNEL, { endpoint, path: pathOf(url), request, response });
      if (endpoint === 'start') lookForPushes();
    } catch {
      // 忽略：宁可少一条数据，也不影响游戏。
    }
  }

  // 游戏用 requirejs 异步加载 jQuery，等它出现后挂一个事件监听即可。
  const timer = setInterval(() => {
    const $ = window.jQuery;
    if (typeof $?.fn?.ajaxSuccess !== 'function') return;
    clearInterval(timer);
    $(document).ajaxSuccess(onAjaxSuccess);
  }, JQUERY_POLL_MS);

  /* ---------- 服务器推给页面的 ---------- */

  /**
   * 队友的动静不在上面那些请求里：Boss 的 HP、贡献排名、谁进来了，都是服务器随时推过来的。
   * 游戏用 socket.io 收这些消息，每收到一条，它的连接就通知所有登记过的人。这里多登记一个，只听不说。
   * 下面几个名字是 socket.io 自己的：`managers` 是开着的连接，`nsps` 是连接上的频道，`packet` 是收到一条消息。
   */
  const isNewLink = (item) => typeof item?.on === 'function' && Boolean(item.nsps) && !heard.has(item);
  /** 已经在听的连接。断线重连用的还是同一个，不会重复登记。 */
  const heard = new WeakSet();

  /** 这样东西身上有哪些还没听的连接：它可能是 socket.io 本身、一个连接，或者连接上的频道。 */
  function linksIn(item) {
    try {
      return [item, item?.io, ...Object.values(item?.managers ?? {})].filter(isNewLink);
    } catch {
      // 有的东西看都不让看。
      return [];
    }
  }

  /** 直接挂在它上面的东西。只看现成的值，不触发现算的属性；页面元素、整块的声音和图片数据、很长的列表不翻。 */
  function partsOf(item) {
    try {
      const isSkipped = item === null || !['object', 'function'].includes(typeof item) || item === window || item instanceof Node || ArrayBuffer.isView(item) || item.length > 1000;
      return isSkipped ? [] : Object.values(Object.getOwnPropertyDescriptors(item)).map(({ value }) => value);
    } catch {
      return [];
    }
  }

  /** 翻几层、最多花多少毫秒。时间到了就停，不拖慢游戏。 */
  const DEPTH = 4;
  const PATIENCE_MS = 30;

  /** 从这些东西出发，一层层往里找。 */
  function searchFrom(places) {
    const until = performance.now() + PATIENCE_MS;
    const seen = new Set();
    let layer = places;
    for (let depth = 0; depth < DEPTH; depth++) {
      const inside = [];
      for (const item of layer) {
        if (performance.now() > until) return [];
        if (!seen.has(item)) for (const part of partsOf(item)) inside.push(part);
        seen.add(item);
      }
      const links = inside.flatMap(linksIn);
      if (links.length > 0) return links;
      layer = inside;
    }
    return [];
  }

  const modulesOf = () => window.requirejs?.s?.contexts?._?.defined ?? {};
  /** 平时只看最可能的地方；进了战斗还没找到时，第几次要往深处找。 */
  const THOROUGH = new Set([2, 5, 10]);
  let tries = 0;
  let isLooking = false;
  let isFound = false;

  /** 一条消息是 `[名字, 内容]`；2 和 5 是普通消息和带附件的消息，其余的是连接、心跳之类。 */
  function onPacket(packet) {
    try {
      if (![2, 5].includes(packet?.type) || !Array.isArray(packet.data)) return;
      const [name, body] = packet.data;
      tell(PUSH_CHANNEL, { name: String(name), body: JSON.stringify(body ?? null) });
    } catch {
      // 同上，不影响游戏。
    }
  }

  function listenTo(link) {
    heard.add(link);
    link.on('packet', onPacket);
  }

  /** 找没找到连接，写进诊断。没找到时写上名字像的模块，照着它才知道该去哪里找。 */
  function report() {
    const modules = Object.keys(modulesOf());
    const names = isFound ? [] : modules.filter((name) => /socket|node|push|multi|(?:^|\/)io$/i.test(name)).slice(0, 40);
    tell(PUSH_CHANNEL, { report: { isFound, client: typeof window.io, modules: modules.length, names } });
  }

  function findLinks() {
    tries += 1;
    try {
      const places = [window.io, ...Object.values(modulesOf())];
      const near = places.flatMap(linksIn);
      const links = new Set(near.length === 0 && THOROUGH.has(tries) ? searchFrom([...places, window.Game, window.stage]) : near);
      links.forEach(listenTo);
      const isFirst = !isFound && links.size > 0;
      isFound ||= isFirst;
      if (isFirst || (!isFound && tries === Math.max(...THOROUGH))) report();
    } catch {
      // 找不到就算了，只是少了队友的实时数据。
    }
  }

  /** 进了战斗才开始找。连接可能晚一点才建好，也可能换一个，所以一直隔一会儿看一眼。 */
  function lookForPushes() {
    tries = 0;
    if (isLooking) return;
    isLooking = true;
    setInterval(findLinks, PUSH_POLL_MS);
  }
})();
