/**
 * 中转站：把 page-hook 抄到的战斗数据交给扩展后台。
 * 只有从页面到扩展这一个方向，没有任何东西会传回游戏页面。
 */
(() => {
  const CHANNEL = 'gbf-omen-advisor:battle';

  window.addEventListener(CHANNEL, (event) => {
    // 扩展被重新加载后，旧页面里的脚本会失去连接，刷新游戏页面即可恢复。
    if (typeof event.detail !== 'string' || !chrome.runtime?.id) return;
    chrome.runtime.sendMessage({ type: 'battle', payload: event.detail }).catch(() => {});
  });
})();
