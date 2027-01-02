/**
 * 缺的图向游戏的图片服务器要。整个插件只有这里会联网：开关默认关着，清单的安全策略也只放行这一个地址。
 *
 * 就是普通的 <img>，看得到，但是浏览器不让读里面的内容，所以不会存进图片库，由浏览器照平常的规矩缓存。
 */
import { pathOf } from '../core/cache/image-key.js';

const ADDRESS = 'https://prd-game-a-granbluefantasy.akamaized.net/assets/img/sp';
/** 没有的图往往好几张一起发现，等一下再重新显示。 */
const SETTLE_MS = 200;

/** @param {() => void} onChange 开关动过，或者有的图要不到，要换一张 */
export async function openServer(onChange) {
  const { pictures } = await chrome.storage.local.get({ pictures: {} });
  let isOn = pictures.isOnDemand === true;
  /** 要过、没有的。 @type {Set<string>} */
  const missing = new Set();
  let timer = 0;

  chrome.storage.local.onChanged.addListener(({ pictures: changed }) => {
    if (!changed) return;
    isOn = changed.newValue?.isOnDemand === true;
    missing.clear();
    onChange();
  });
  // 断网的时候什么都要不到，连上以后重新试。
  addEventListener('online', () => missing.clear());

  /** 开关关着、不是服务器上的图、要过没有的，都是 null。 @param {string} key */
  const addressOf = (key) => {
    const path = isOn && !missing.has(key) && pathOf(key);
    return path ? `${ADDRESS}/${path}` : null;
  };

  return {
    get isOn() {
      return isOn;
    },
    missing,
    /** @param {boolean} value */
    turn: (value) => chrome.storage.local.set({ pictures: { isOnDemand: value } }),
    addressOf,
    /** 快要看到的时候才去要。开关关着时什么也不做。 @param {string} key @param {HTMLImageElement} image */
    show(key, image) {
      const address = addressOf(key);
      if (!address) return;
      image.onerror = () => {
        missing.add(key);
        clearTimeout(timer);
        timer = setTimeout(onChange, SETTLE_MS);
      };
      image.loading = 'lazy';
      image.src = address;
    },
  };
}
