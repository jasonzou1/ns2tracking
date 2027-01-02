/**
 * 本地缓存库：从服务器下载的和从缓存导入的放在一起，另外记着服务器上没有哪些，下次不用再问。
 * 先后、重试、什么时候停在 core/cache/fetch-all.js。
 */
import { imageTypeOf, pathOf, withoutSkin } from '../core/cache/image-key.js';
import { downloadMotion, downloadPicture } from './server.js';

const NOT_FOUND = 404;
/** 服务器上没有的，过这么久再问一次，游戏更新以后可能有了。 */
const RECHECK_MS = 30 * 24 * 60 * 60 * 1000;
/** 动画的脚本里一定有这个词。断网要先登录的地方，给的是一个网页。 */
const SCRIPT_MARK = 'createjs';
/** 动作图大多是 png，个别是 jpg，地址里写错一个就没有。 */
const OTHER_TYPE = { png: 'jpg', jpg: 'png' };
const isSheet = (key) => /^(?:atlas|sheet)\//.test(key);

/** 一张图可能在哪里，最可能的在前面。 @param {string} key */
function pathsOf(key) {
  const path = pathOf(key);
  return isSheet(key) ? [path, path.replace(/\w+$/, (type) => OTHER_TYPE[type])] : [path];
}

/** @type {Record<import('../core/cache/fetch-all.js').Type, (bytes: ArrayBuffer) => any>} 内容不对时是 null */
const READ = {
  motion(bytes) {
    const source = new TextDecoder().decode(bytes);
    return source.includes(SCRIPT_MARK) ? source : null;
  },
  picture(bytes) {
    const type = imageTypeOf(new Uint8Array(bytes));
    return type ? new Blob([bytes], { type }) : null;
  },
};

/**
 * @param {object} parts
 * @param {{has: (key: string) => boolean, put: (key: string, blob: Blob) => Promise<void>}} parts.images 图片库
 * @param {Awaited<ReturnType<typeof import('./motions.js').openMotions>>} parts.motions
 * @param {import('./database.js').Table} parts.absent
 * @returns {Promise<import('../core/cache/fetch-all.js').Depot>}
 */
export async function openDepot({ images, motions, absent: table }) {
  const [asked] = await Promise.all([table.entries(), motions.loadSheets()]);
  const idOf = (type, name) => `${type} ${name}`;
  const absent = new Set(asked.filter(([, at]) => Date.now() - at < RECHECK_MS).map(([id]) => id));

  return {
    has: (type, name) => (type === 'motion' ? motions.names.has(name) : images.has(withoutSkin(name))),
    lacks: (type, name) => absent.has(idOf(type, name)),
    sheetsOf: motions.sheetsOf,
    readSheets: motions.readSheets,
    async get(type, name, signal) {
      const asks = type === 'motion' ? [() => downloadMotion(name, signal)] : pathsOf(name).map((path) => () => downloadPicture(path, signal));
      let answer = { status: NOT_FOUND, bytes: null };
      for (const ask of asks) {
        answer = await ask();
        if (answer.status !== NOT_FOUND) break;
      }
      const { status, bytes } = answer;
      return { status, content: bytes && READ[type](bytes), size: bytes?.byteLength ?? 0 };
    },
    async keep(type, name, content) {
      if (type === 'picture') return images.put(withoutSkin(name), content);
      // 版本写 0：以后从缓存里导入的都比它新，会换掉它。
      await motions.keep([{ motion: { name, version: 0 }, source: content }]);
      return undefined;
    },
    async miss(type, name) {
      absent.add(idOf(type, name));
      await table.put([[idOf(type, name), Date.now()]]);
    },
  };
}
