/**
 * 游戏页面里的只读监听器。
 *
 * 只做一件事：游戏自己的 AJAX 请求成功之后，把服务器返回的原文抄一份交给扩展。
 * 不发请求，不改请求和返回值，不碰页面元素，也不替玩家点任何东西。
 */
(() => {
  const CHANNEL = 'gbf-omen-advisor:game';
  const JQUERY_POLL_MS = 200;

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

  /** 去掉网址和问号后面的部分，那里有账号。 */
  const pathOf = (url) => url.replace(/^[a-z]+:\/\/[^/]*/, '').split('?', 1)[0];

  function onAjaxSuccess(_event, xhr, settings, data) {
    // 这里抛错会打断游戏自己的流程，所以全部吞掉。
    try {
      const url = String(settings?.url ?? '');
      const endpoint = nameOf(url);
      if (!endpoint) return;
      const request = typeof settings.data === 'string' ? settings.data : null;
      // 优先用原文：游戏的回调先执行，data 对象可能已经被它改过。
      const response = typeof xhr?.responseText === 'string' ? xhr.responseText : JSON.stringify(data);
      const detail = JSON.stringify({ endpoint, path: pathOf(url), request, response });
      window.dispatchEvent(new CustomEvent(CHANNEL, { detail }));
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
})();
