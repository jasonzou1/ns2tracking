/**
 * 下载时说给玩家听的话：有多大、下到哪里了、还要多久、为什么停下来。
 */
import { formatCount } from '../labels.js';

const [KB, MB, GB] = [1024, 1024 ** 2, 1024 ** 3];
/** 刚开始的速度不准，先不说还要多久。 */
const SETTLED_MS = 5_000;
const [MINUTE, HOUR] = [60_000, 3_600_000];
const SERVER_ERROR = 500;

/** @param {number} bytes */
export function formatSize(bytes) {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.ceil(bytes / KB)} KB`;
}

function formatWait(ms) {
  if (ms < MINUTE) return '不到一分钟';
  const minutes = Math.round(ms / MINUTE);
  if (ms < HOUR) return `${minutes} 分钟`;
  return `${Math.floor(minutes / 60)} 小时${minutes % 60 > 0 ? ` ${minutes % 60} 分` : ''}`;
}

/**
 * @param {import('./fetch-all.js').Progress} progress
 * @param {{label: string, elapsed: number, expected: number}} about elapsed 是下了多久（毫秒），expected 是估计一共有多大
 */
export function describeDownload({ total, done, bytes, isWaiting }, { label, elapsed, expected }) {
  if (isWaiting) return '连不上服务器，等一下会自己再试……';
  const head = `正在下载${label}：${formatCount(done)} / ${formatCount(total)} 样`;
  if (bytes === 0) return `${head}……`;
  const left = ((expected * (1 - done / total)) / bytes) * elapsed;
  return `${head}，${formatSize(bytes)}${elapsed > SETTLED_MS ? `，大约还要 ${formatWait(left)}` : ''}`;
}

/** 为什么停下来、接下来怎么办。 @type {Record<import('./fetch-all.js').Reason, (detail: string) => string>} */
const REASONS = {
  finished: () => '下载完了。',
  stopped: () => '停下来了，再点一次会接着下。',
  refused: (detail) =>
    Number(detail) >= SERVER_ERROR ? `服务器出错（${detail}），试了几次都不行。过一阵再点一次，会接着下。` : `服务器不让继续下载（${detail}），已经停下来，没有再试。过几个小时再看；一直这样的话，就不要再下了。`,
  offline: () => '连不上服务器，试了几次都不行。看看网络，再点一次会接着下。',
  broken: () => '服务器给的不是图片和动画，可能是要先登录的网络，已经停下来。好了以后再点一次，会接着下。',
  full: () => '硬盘空间不够，存不下了。空出一些地方，再点一次会接着下。',
  unsaved: (detail) => `存不进这台电脑：${detail}。把浏览器完全关掉再打开，再点一次会接着下。还是不行的话，把这一行字发给我。`,
};

/** @param {import('./fetch-all.js').Result|null} result null 是别的页正在下载 */
export function describeEnd(result) {
  if (!result) return '另一个练习场的页面正在下载，等它下完，或者把它关掉再来。';
  const { reason, detail, files, bytes, absent, failed } = result;
  const saved = files > 0 ? `新存了 ${formatCount(files)} 个文件，${formatSize(bytes)}。` : '';
  const isQuiet = reason === 'finished' && files === 0;
  return [
    isQuiet ? '都问过了，没有新的。' : REASONS[reason](detail),
    saved,
    reason === 'finished' && absent > 0 && `有 ${formatCount(absent)} 个服务器上没有，以后不会再问。`,
    reason === 'finished' && failed > 0 && `有 ${formatCount(failed)} 个没下成，再点一次会补上。`,
  ]
    .filter(Boolean)
    .join('');
}
