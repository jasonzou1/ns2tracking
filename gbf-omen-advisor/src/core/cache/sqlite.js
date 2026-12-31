/**
 * 只读的 SQLite 小读取器：把一张表从头读到尾，够用来看缓存数据库。
 *
 * 文件由等大的页组成。表是一棵 B 树，叶子页上一格一条记录，放不下的部分接到溢出页里。
 * 数据库正在使用时，新写的页先放在旁边的 `-wal` 文件里，要优先采用。
 */
import { createReader, textOf, viewOf } from './reader.js';

const FILE_MAGIC = 'SQLite format 3\0';
const FILE_HEADER_SIZE = 100;
const SCHEMA_PAGE = 1;
const INTERIOR_TABLE = 0x05;
const LEAF_TABLE = 0x0d;

const WAL_MAGIC = 0x377f0682;
const WAL_HEADER_SIZE = 32;
const WAL_FRAME_HEADER_SIZE = 24;

/** 变长整数，每字节 7 位，最多 9 字节。返回 [值, 下一个位置]。 */
function varint(bytes, start) {
  let value = 0;
  for (let i = 0; i < 8; i += 1) {
    const byte = bytes[start + i];
    value = value * 128 + (byte & 0x7f);
    if (byte < 0x80) return [value, start + i + 1];
  }
  return [value * 256 + bytes[start + 8], start + 9];
}

const INTEGER_SIZES = [0, 1, 2, 3, 4, 6, 8];

/** 记录里一格的内容，`type` 说明是什么、有多长。整数超过 6 字节的这里用不到，只保证长度对。 */
function readValue(bytes, start, type) {
  if (type === 0) return [null, start];
  if (type === 8 || type === 9) return [type - 8, start];
  if (type >= 12) {
    const end = start + ((type - (type % 2 === 0 ? 12 : 13)) >> 1);
    const content = bytes.subarray(start, end);
    return [type % 2 === 0 ? content : textOf(content), end];
  }
  const size = type === 7 ? 8 : INTEGER_SIZES[type];
  const isNegative = bytes[start] >= 0x80;
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + bytes[start + i];
  return [isNegative ? value - 256 ** size : value, start + size];
}

/** 记录 = 各格的类型 + 各格的内容。`limit` 是只取前几格。 */
function readRecord(bytes, limit = Infinity) {
  const [headerSize, first] = varint(bytes, 0);
  const values = [];
  let content = headerSize;
  for (let at = first; at < headerSize && values.length < limit; ) {
    const [type, next] = varint(bytes, at);
    const [value, end] = readValue(bytes, content, type);
    values.push(value);
    at = next;
    content = end;
  }
  return values;
}

/** `-wal` 里已经提交的页：页号 → 在文件里的位置。 */
async function readLog(reader, pageSize) {
  const pages = new Map();
  const header = viewOf(await reader.read(0, WAL_HEADER_SIZE));
  if (header.byteLength < WAL_HEADER_SIZE || (header.getUint32(0) & ~1) !== WAL_MAGIC || header.getUint32(8) !== pageSize) return pages;
  const salt = header.getBigUint64(16);
  const pending = new Map();
  for (let start = WAL_HEADER_SIZE; start + WAL_FRAME_HEADER_SIZE + pageSize <= reader.size; start += WAL_FRAME_HEADER_SIZE + pageSize) {
    const frame = viewOf(await reader.read(start, WAL_FRAME_HEADER_SIZE));
    // 盐值对不上的是上一轮留下的旧内容，后面都不用看了。
    if (frame.getBigUint64(8) !== salt) break;
    pending.set(frame.getUint32(0), start + WAL_FRAME_HEADER_SIZE);
    if (frame.getUint32(4) === 0) continue;
    for (const [page, position] of pending) pages.set(page, position);
    pending.clear();
  }
  return pages;
}

/**
 * @param {Blob} file
 * @param {Blob} [log] 旁边的 `-wal` 文件
 * @returns {Promise<{rows: (table: string, limit?: number) => AsyncGenerator<{id: number, values: any[], rest: () => Promise<any[]>}>}|null>}
 *   不是 SQLite 文件时返回 null。`values` 是能直接读到的前几格；大块内容要调用 `rest` 才会去读，得到整条记录
 */
export async function openDatabase(file, log) {
  const reader = createReader(file);
  const header = await reader.read(0, FILE_HEADER_SIZE);
  if (header.length < FILE_HEADER_SIZE || textOf(header.subarray(0, 16)) !== FILE_MAGIC) return null;
  const rawSize = viewOf(header).getUint16(16);
  const pageSize = rawSize === 1 ? 65536 : rawSize;
  const usable = pageSize - header[20];
  const logReader = log && createReader(log);
  const logged = logReader ? await readLog(logReader, pageSize) : new Map();
  /** 一条记录不会比文件还大，更大的说明这里损坏了。 */
  const largest = file.size + (log?.size ?? 0);

  const pageAt = (number) => (logged.has(number) ? logReader.read(logged.get(number), pageSize) : reader.read((number - 1) * pageSize, pageSize));

  /** 记录直接放在页里的部分有多长。 */
  function localSize(size) {
    const most = usable - 35;
    if (size <= most) return size;
    const least = Math.floor(((usable - 12) * 32) / 255) - 23;
    const some = least + ((size - least) % (usable - 4));
    return some <= most ? some : least;
  }

  /** 把溢出页里的部分接上。 */
  async function readWhole(size, local, overflow) {
    const whole = new Uint8Array(size);
    whole.set(local);
    let filled = local.length;
    for (let number = overflow; number !== 0 && filled < size; ) {
      const page = await pageAt(number);
      if (page.length < usable) break;
      whole.set(page.subarray(4, Math.min(usable, 4 + size - filled)), filled);
      filled += usable - 4;
      number = viewOf(page).getUint32(0);
    }
    return whole;
  }

  /** 从 number 这一页开始，把它下面的记录都走一遍。`visited` 防止文件损坏时绕圈子。 */
  async function* walk(number, limit, visited = new Set()) {
    if (visited.has(number)) return;
    visited.add(number);
    const page = await pageAt(number);
    const start = number === SCHEMA_PAGE ? FILE_HEADER_SIZE : 0;
    if (page.length < usable) return;
    const view = viewOf(page);
    const kind = page[start];
    const cells = view.getUint16(start + 3);
    if (kind === INTERIOR_TABLE) {
      for (let i = 0; i < cells; i += 1) yield* walk(view.getUint32(view.getUint16(start + 12 + i * 2)), limit, visited);
      yield* walk(view.getUint32(start + 8), limit, visited);
    } else if (kind === LEAF_TABLE) {
      for (let i = 0; i < cells; i += 1) {
        const [size, afterSize] = varint(page, view.getUint16(start + 8 + i * 2));
        const [id, at] = varint(page, afterSize);
        if (size > largest) continue;
        const length = localSize(size);
        const local = page.subarray(at, at + length);
        const rest = async () => readRecord(length < size ? await readWhole(size, local, view.getUint32(at + length)) : local);
        yield { id, values: readRecord(local, limit), rest };
      }
    }
  }

  return {
    async *rows(table, limit) {
      for await (const { values: [type, name, , root] } of walk(SCHEMA_PAGE, 4)) {
        if (type === 'table' && name === table) yield* walk(root, limit);
      }
    },
  };
}
