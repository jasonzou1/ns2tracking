/**
 * 游戏的文件服务器：放图片和动画的地方，和发战斗数据的不是同一个。整个插件只有这里会联网，
 * 清单的安全策略也只放行这一个地址。两种用法，都要玩家自己打开：
 *
 * - 看到哪张要哪张：就是普通的 <img>，看得到，但是浏览器不让读里面的内容，所以存不进图片库。
 * - 下载到本地缓存库：要先在浏览器的弹窗里允许，才读得到内容。
 *
 * 只要地址里写明的那一个文件，不带账号，也不假装是游戏发的。
 */
import { pathOf } from '../core/cache/image-key.js';

const HOST = 'https://prd-game-a-granbluefantasy.akamaized.net';
const PICTURES = `${HOST}/assets/img/sp`;
const SCRIPTS = `${HOST}/assets/js/cjs`;
/** 浏览器弹窗里问的就是这一个。 */
const PERMISSION = { origins: [`${HOST}/*`] };
/** 没有的图往往好几张一起发现，等一下再重新显示。 */
const SETTLE_MS = 200;

/* ---------- 下载 ---------- */

/** 允许过下载没有；玩家在浏览器的设置里改了，会再说一次。 @param {(isAllowed: boolean) => void} tell */
export function watchPermission(tell) {
  const check = () => chrome.permissions.contains(PERMISSION).then(tell);
  chrome.permissions.onAdded.addListener(check);
  chrome.permissions.onRemoved.addListener(check);
  check();
}
/** 请浏览器问玩家，只能在点了按钮的时候叫。已经允许过的不会再问。 @returns {Promise<boolean>} */
export const askPermission = () => chrome.permissions.request(PERMISSION);

/**
 * 不留在浏览器自己的缓存里：那里地方有限，会把游戏的挤掉。
 * @param {string} address @param {AbortSignal} signal
 * @returns {Promise<{status: number, bytes: ArrayBuffer|null, size: number}>} size 是传过来多大，脚本传的时候是压缩过的。连不上时抛出错误
 */
async function download(address, signal) {
  const response = await fetch(address, { signal, cache: 'no-store', credentials: 'omit', redirect: 'error' });
  const bytes = response.ok ? await response.arrayBuffer() : null;
  return { status: response.status, bytes, size: Number(response.headers.get('content-length')) || (bytes?.byteLength ?? 0) };
}
/** @param {string} path 在图片文件夹里的位置 @param {AbortSignal} signal */
export const downloadPicture = (path, signal) => download(`${PICTURES}/${path}`, signal);
/** @param {string} name 动画的名字 @param {AbortSignal} signal */
export const downloadMotion = (name, signal) => download(`${SCRIPTS}/${name}.js`, signal);

/* ---------- 看到哪张要哪张 ---------- */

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
    return path ? `${PICTURES}/${path}` : null;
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
