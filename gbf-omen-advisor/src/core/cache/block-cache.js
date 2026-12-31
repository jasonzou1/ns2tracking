/**
 * 读 Chrome 的「块文件」缓存（Windows 上常见）。
 *
 * `index` 是一张哈希表，每格指向 `data_1` 里的一条记录，哈希相同的记录串成一串；
 * 小块数据放在 `data_1`～`data_3`，大的单独存成 `f_00001a` 这样的文件。
 */
import { createReader, textOf, urlOf, viewOf } from './reader.js';

export const BLOCK_FILE = /^(?:index|data_\d+|f_[0-9a-f]{6,})$/;

const INDEX_MAGIC = 0xc103cac3;
const TABLE_LENGTH_OFFSET = 28;
const DEFAULT_TABLE_LENGTH = 0x10000;
const ADDRESS_SIZE = 4;

const BLOCK_HEADER_SIZE = 8192;
/** 地址里的文件种类 → 一块有多大；0 是单独的文件。 */
const BLOCK_SIZES = { 1: 36, 2: 256, 3: 1024, 4: 4096 };

const ENTRY_SIZE = 256;
const ENTRY = { next: 4, state: 20, keyLength: 32, longKey: 36, sizes: 40, addresses: 56, key: 96 };
const IS_NORMAL = 0;
/** 键太长时会占用后面几块，再长就另外存。 */
const MAX_INLINE_KEY = 4 * ENTRY_SIZE - ENTRY.key - 1;
/** 每条记录有几份数据，第 1 份是内容，第 0 份是响应头。 */
const BODY = 1;

/** 缓存地址：最高位表示有没有值，其余是种类、块数、文件号和起始块。 */
function locate(address) {
  if (!(address & 0x80000000)) return null;
  const kind = (address >>> 28) & 7;
  if (kind === 0) return { name: `f_${(address & 0x0fffffff).toString(16).padStart(6, '0')}`, start: 0 };
  const size = BLOCK_SIZES[kind];
  return size ? { name: `data_${(address >>> 16) & 0xff}`, start: BLOCK_HEADER_SIZE + (address & 0xffff) * size } : null;
}

/** @param {{path: string, blob: Blob}[]} files 同一个文件夹里的 @returns {AsyncGenerator<import('./read-cache.js').CacheEntry>} */
export async function* readBlockCache(files) {
  const blobs = new Map(files.map(({ path, blob }) => [path.split('/').at(-1), blob]));
  const readers = new Map();
  const readerOf = (name) => {
    if (!readers.has(name) && blobs.has(name)) readers.set(name, createReader(blobs.get(name)));
    return readers.get(name);
  };
  const read = async (address, length) => {
    const place = locate(address);
    return (await readerOf(place?.name)?.read(place.start, length)) ?? new Uint8Array(0);
  };

  const index = blobs.has('index') && new Uint8Array(await blobs.get('index').arrayBuffer());
  if (!index || index.length < TABLE_LENGTH_OFFSET + 4 || viewOf(index).getUint32(0, true) !== INDEX_MAGIC) return;
  const tableLength = viewOf(index).getUint32(TABLE_LENGTH_OFFSET, true) || DEFAULT_TABLE_LENGTH;
  const table = viewOf(index.subarray(Math.max(0, index.length - tableLength * ADDRESS_SIZE)));

  const visited = new Set();
  for (let cell = 0; cell + ADDRESS_SIZE <= table.byteLength; cell += ADDRESS_SIZE) {
    for (let address = table.getUint32(cell, true); address && !visited.has(address); ) {
      visited.add(address);
      const bytes = await read(address, ENTRY_SIZE);
      if (bytes.length < ENTRY_SIZE) break;
      const entry = viewOf(bytes);
      const keyLength = entry.getInt32(ENTRY.keyLength, true);
      if (entry.getInt32(ENTRY.state, true) === IS_NORMAL && keyLength > 0) {
        const place = locate(address);
        const key = keyLength <= MAX_INLINE_KEY ? await readerOf(place.name).read(place.start + ENTRY.key, keyLength) : await read(entry.getUint32(ENTRY.longKey, true), keyLength);
        const size = entry.getInt32(ENTRY.sizes + BODY * 4, true);
        const body = locate(entry.getUint32(ENTRY.addresses + BODY * 4, true));
        yield {
          url: urlOf(textOf(key)),
          body: async () => (size > 0 && body && blobs.has(body.name) ? blobs.get(body.name).slice(body.start, body.start + size) : null),
        };
      }
      address = entry.getUint32(ENTRY.next, true);
    }
  }
}
