/**
 * 游戏页面里的只读监听器。
 *
 * 只做一件事：游戏自己的 AJAX 请求成功之后，把服务器返回的原文抄一份交给扩展。
 * 不发请求，不改请求和返回值，不碰页面元素，也不替玩家点任何东西。
 */
(() => {
  const CHANNEL = 'gbf-omen-advisor:battle';
  const JQUERY_POLL_MS = 200;

  /** 大部分接口以 `.json` 结尾，奥义开关（special_skill_setting）没有。 */
  const BATTLE_API = /\/rest\/(?:multi)?raid\/([a-z_]+)(?:\.json)?(?:\?|$)/;
  const RESULT_PAGE = /\/result(?:multi)?\/content\/index\//;
  const PARTY_PAGE = /\/party\/deck/;
  const WANTED = new Set([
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
  ]);

  function forward(endpoint, request, response) {
    const detail = JSON.stringify({ endpoint, request, response });
    window.dispatchEvent(new CustomEvent(CHANNEL, { detail }));
  }

  function onAjaxSuccess(_event, xhr, settings, data) {
    // 这里抛错会打断游戏自己的流程，所以全部吞掉。
    try {
      const url = String(settings?.url ?? '');
      if (RESULT_PAGE.test(url)) {
        forward('result', null, null);
        return;
      }
      const endpoint = PARTY_PAGE.test(url) ? 'deck' : BATTLE_API.exec(url)?.[1];
      if (endpoint !== 'deck' && !WANTED.has(endpoint)) return;

      const request = typeof settings.data === 'string' ? settings.data : null;
      // 优先用原文：游戏的回调先执行，data 对象可能已经被它改过。
      const response = typeof xhr?.responseText === 'string' ? xhr.responseText : JSON.stringify(data);
      forward(endpoint, request, response);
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
