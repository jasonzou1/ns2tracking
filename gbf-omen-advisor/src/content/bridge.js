/**
 * 中转站：把 page-hook 抄到的数据交给扩展后台。
 * 只有从页面到扩展这一个方向，没有任何东西会传回游戏页面。
 */
(() => {
  const CHANNEL = 'gbf-omen-advisor:game';
  const PUSH_CHANNEL = 'gbf-omen-advisor:push';
  /** 人多的时候一秒能推来十几条，攒一小会儿再一起交。 */
  const GATHER_MS = 700;

  const send = (message) => chrome.runtime.sendMessage(message).catch(() => {});
  // 扩展被重新加载后，旧页面里的脚本会失去连接，刷新游戏页面即可恢复。
  const isUsable = ({ detail }) => typeof detail === 'string' && Boolean(chrome.runtime?.id);

  let gathered = [];
  let timer = null;

  function handOver() {
    clearTimeout(timer);
    timer = null;
    if (gathered.length === 0 || !chrome.runtime?.id) return;
    send({ type: 'push', items: gathered });
    gathered = [];
  }

  window.addEventListener(CHANNEL, (event) => {
    if (!isUsable(event)) return;
    // 先来的先交，后台才分得清谁先谁后。
    handOver();
    send({ type: 'game', payload: event.detail });
  });

  window.addEventListener(PUSH_CHANNEL, (event) => {
    if (!isUsable(event)) return;
    gathered.push({ at: Date.now(), payload: event.detail });
    timer ??= setTimeout(handOver, GATHER_MS);
  });
})();
