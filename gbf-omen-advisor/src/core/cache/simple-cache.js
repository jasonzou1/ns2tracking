/**
 * 读 Chrome 的「一项一个文件」缓存（Mac、Linux、安卓上常见）。
 *
 * 每个 `<16 位十六进制>_0` 文件里依次是：文件头、键、内容、结尾记录、响应头、（键的校验值）、结尾记录。
 */
import { createReader, textOf, urlOf, viewOf } from './reader.js';

export const SIMPLE_FILE = /^[0-9a-f]{16}_0$/;

const HEADER_SIZE = 24;
const TRAILER_SIZE = 24;
const KEY_CHECKSUM_SIZE = 32;
const HEADER_MAGIC = 0xfcfb6d1ba7725c30n;
const TRAILER_MAGIC = 0xf4fa6f45970d41d8n;
const HAS_KEY_CHECKSUM = 2;

/** 内容从哪里到哪里；文件不完整时是 null。 */
async function bodyRange(reader, start) {
  const trailer = viewOf(await reader.read(reader.size - TRAILER_SIZE, TRAILER_SIZE));
  if (trailer.byteLength < TRAILER_SIZE || trailer.getBigUint64(0, true) !== TRAILER_MAGIC) return null;
  const checksum = trailer.getUint32(8, true) & HAS_KEY_CHECKSUM ? KEY_CHECKSUM_SIZE : 0;
  const responseSize = trailer.getUint32(16, true);
  const end = reader.size - TRAILER_SIZE - checksum - responseSize - TRAILER_SIZE;
  return end > start ? [start, end] : null;
}

/** @param {{path: string, blob: Blob}[]} files @returns {AsyncGenerator<import('./read-cache.js').CacheEntry>} */
export async function* readSimpleCache(files) {
  for (const { blob } of files) {
    const reader = createReader(blob);
    const header = viewOf(await reader.read(0, HEADER_SIZE));
    if (header.byteLength < HEADER_SIZE || header.getBigUint64(0, true) !== HEADER_MAGIC) continue;
    const keyLength = header.getUint32(12, true);
    const url = urlOf(textOf(await reader.read(HEADER_SIZE, keyLength)));
    yield {
      url,
      body: async () => {
        const range = await bodyRange(reader, HEADER_SIZE + keyLength);
        return range && blob.slice(...range);
      },
    };
  }
}
