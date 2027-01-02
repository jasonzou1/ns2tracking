/**
 * 解开 Zstandard。浏览器自带的 `DecompressionStream` 不认得它，可是有的网站用它压缩脚本。
 * 按 RFC 8878 写，注释里的章节号都是它的。末尾的校验值不核对，内容坏了读脚本时会发现。
 */
import { Bits } from './bits.js';
import { Output } from './output.js';

const MAGIC = 0xfd2fb528;
/** 可以跳过的附注，末尾四位随意。 */
const NOTE = 0x184d2a50;
const broken = () => new Error('不是正确的 Zstandard');

const littleEndian = (bytes, at, length) => {
  if (at + length > bytes.length) throw broken();
  let value = 0;
  for (let i = length - 1; i >= 0; i -= 1) value = value * 256 + bytes[at + i];
  return value;
};
const logOf = (value) => 31 - Math.clz32(value);

/** 从后往前按位读。末尾有一个 1 表示从哪里开始；读过了头的都当作 0。 */
class BackwardBits {
  /** @param {Uint8Array} bytes */
  constructor(bytes) {
    const last = bytes.at(-1);
    if (!last) throw broken();
    this.bytes = bytes;
    /** 还剩几位没读，读过了头是负数。 */
    this.left = (bytes.length - 1) * 8 + logOf(last);
  }

  /** 看接下来的几位，不算读过。 @param {number} count 最多 16 位 */
  peek(count) {
    const from = this.left - count;
    const at = from >> 3;
    // 开头以前的字节是 undefined，按位运算时就是 0。
    return ((this.bytes[at] | (this.bytes[at + 1] << 8) | (this.bytes[at + 2] << 16)) >> (from & 7)) & ((1 << count) - 1);
  }

  /** @param {number} count 最多 32 位 */
  read(count) {
    if (count > 16) return this.read(count - 16) * 65536 + this.read(16);
    const value = this.peek(count);
    this.left -= count;
    return value;
  }
}

// ---- FSE（第 4.1 节） ----

/**
 * @typedef {object} StateTable 每个状态是哪个符号，下一个状态是 `base` 加上再读的 `widths` 位
 * @property {number} log
 * @property {Uint8Array} symbols
 * @property {Uint8Array} widths
 * @property {Uint16Array} bases
 */

/** @param {number[]} shares 每个符号占几份，-1 是不到一份 @param {number} log 一共 2 的几次方份 @returns {StateTable} */
function stateTable(shares, log) {
  const size = 1 << log;
  const symbols = new Uint8Array(size);
  let last = size - 1;
  shares.forEach((share, symbol) => {
    if (share !== -1) return;
    symbols[last] = symbol;
    last -= 1;
  });
  const step = (size >> 1) + (size >> 3) + 3;
  let at = 0;
  shares.forEach((share, symbol) => {
    for (let i = 0; i < share; i += 1) {
      symbols[at] = symbol;
      do at = (at + step) & (size - 1);
      while (at > last);
    }
  });
  const next = shares.map(Math.abs);
  const widths = new Uint8Array(size);
  const bases = new Uint16Array(size);
  symbols.forEach((symbol, state) => {
    const order = next[symbol];
    next[symbol] += 1;
    widths[state] = log - logOf(order);
    bases[state] = (order << widths[state]) - size;
  });
  return { log, symbols, widths, bases };
}

/** 只有一个符号的表，不用读。 @returns {StateTable} */
const sameState = (symbol) => ({ log: 0, symbols: Uint8Array.of(symbol), widths: Uint8Array.of(0), bases: Uint16Array.of(0) });

/** 读一张表的说明。 @param {Uint8Array} bytes @param {{most: number, log: number}} limit */
function readStateTable(bytes, { most, log: mostLog }) {
  const bits = new Bits(bytes);
  const log = bits.read(4) + 5;
  if (log > mostLog) throw broken();
  const shares = [];
  for (let left = 1 << log; left > 0; ) {
    // 值的范围是 0 到 left + 1。小的值少用一位。
    const width = logOf(left + 1);
    const spare = (2 << width) - 2 - left;
    let value = bits.read(width);
    if (value >= spare && bits.read(1)) value += (1 << width) - spare;
    shares.push(value - 1);
    left -= Math.abs(value - 1);
    if (value === 1) {
      let zeros;
      do {
        zeros = bits.read(2);
        for (let i = 0; i < zeros; i += 1) shares.push(0);
      } while (zeros === 3);
    }
    if (left < 0 || shares.length > most) throw broken();
  }
  return { table: stateTable(shares, log), used: bits.at };
}

/** 顺着一张表走。 */
class State {
  /** @param {StateTable} table @param {BackwardBits} bits */
  constructor(table, bits) {
    this.table = table;
    this.bits = bits;
    this.at = bits.read(table.log);
  }
  get symbol() {
    return this.table.symbols[this.at];
  }
  move() {
    this.at = this.table.bases[this.at] + this.bits.read(this.table.widths[this.at]);
  }
}

// ---- 哈夫曼（第 4.2 节） ----

const LONGEST_CODE = 11;
const WEIGHTS = { most: 256, log: 6 };

/** 用两个状态轮流读，读过了头就结束，这时另一个状态里还有最后一个。 */
function readPackedWeights(bytes) {
  const { table, used } = readStateTable(bytes, WEIGHTS);
  const bits = new BackwardBits(bytes.subarray(used));
  let [turn, other] = [new State(table, bits), new State(table, bits)];
  const weights = [];
  for (;;) {
    weights.push(turn.symbol);
    turn.move();
    if (bits.left < 0) return [...weights, other.symbol];
    if (weights.length > 255) throw broken();
    [turn, other] = [other, turn];
  }
}

/** @typedef {{width: number, symbols: Uint8Array, lengths: Uint8Array}} CodeTable 看接下来的 `width` 位，查是哪个符号、实际占几位 */

/** @param {Uint8Array} bytes @returns {{table: CodeTable, used: number}} */
function readCodeTable(bytes) {
  const [first] = bytes;
  const isPacked = first < 128;
  const used = 1 + (isPacked ? first : Math.ceil((first - 127) / 2));
  if (used > bytes.length) throw broken();
  const body = bytes.subarray(1, used);
  const weights = isPacked ? readPackedWeights(body) : Array.from({ length: first - 127 }, (_, i) => (i % 2 ? body[i >> 1] & 15 : body[i >> 1] >> 4));
  const total = weights.reduce((sum, weight) => sum + (weight && 2 ** (weight - 1)), 0);
  if (total === 0 || total >= 1 << LONGEST_CODE) throw broken();
  // 最后一个符号的没写，是补满到 2 的几次方的那一份。
  const width = logOf(total) + 1;
  const rest = (1 << width) - total;
  if (rest & (rest - 1)) throw broken();
  weights.push(logOf(rest) + 1);
  const symbols = new Uint8Array(1 << width);
  const lengths = new Uint8Array(1 << width);
  let at = 0;
  for (let weight = 1; weight <= width; weight += 1) {
    weights.forEach((own, symbol) => {
      if (own !== weight) return;
      const end = at + (1 << (weight - 1));
      symbols.fill(symbol, at, end);
      lengths.fill(width + 1 - weight, at, end);
      at = end;
    });
  }
  return { table: { width, symbols, lengths }, used };
}

/** @param {Uint8Array} stream @param {CodeTable} table @param {Uint8Array} target */
function readCoded(stream, { width, symbols, lengths }, target) {
  const bits = new BackwardBits(stream);
  for (let i = 0; i < target.length; i += 1) {
    const code = bits.peek(width);
    target[i] = symbols[code];
    bits.left -= lengths[code];
  }
  if (bits.left !== 0) throw broken();
}

// ---- 一块里的字（第 3.1.1.3.1 节） ----

const MOST_IN_BLOCK = 128 * 1024;

/** 字的说明有几种写法：占几个字节，长度各占几位，分成几股。 */
const PLAIN_HEADS = [{ head: 1, skip: 3, size: 5 }, { head: 2, skip: 4, size: 12 }, { head: 1, skip: 3, size: 5 }, { head: 3, skip: 4, size: 20 }];
const CODED_HEADS = [{ head: 3, size: 10, streams: 1 }, { head: 3, size: 10, streams: 4 }, { head: 4, size: 14, streams: 4 }, { head: 5, size: 18, streams: 4 }];

/** @param {Uint8Array} block @param {{codes: CodeTable|null}} state @returns {{literals: Uint8Array, used: number}} */
function readLiterals(block, state) {
  const kind = block[0] & 3;
  const form = (block[0] >> 2) & 3;
  if (kind < 2) {
    const { head, skip, size } = PLAIN_HEADS[form];
    const length = (littleEndian(block, 0, head) >> skip) & ((1 << size) - 1);
    if (length > MOST_IN_BLOCK) throw broken();
    const used = head + (kind === 0 ? length : 1);
    if (used > block.length) throw broken();
    return { literals: kind === 0 ? block.subarray(head, used) : new Uint8Array(length).fill(block[head]), used };
  }

  const { head, size, streams } = CODED_HEADS[form];
  const sizes = Math.floor(littleEndian(block, 0, head) / 16);
  const length = sizes % 2 ** size;
  const used = head + Math.floor(sizes / 2 ** size);
  if (length > MOST_IN_BLOCK || used > block.length) throw broken();
  let body = block.subarray(head, used);
  if (kind === 2) {
    const codes = readCodeTable(body);
    state.codes = codes.table;
    body = body.subarray(codes.used);
  }
  if (!state.codes) throw broken();
  const literals = new Uint8Array(length);
  if (streams === 1) {
    readCoded(body, state.codes, literals);
    return { literals, used };
  }
  const share = Math.ceil(length / 4);
  let from = 6;
  for (let i = 0; i < 4; i += 1) {
    const end = i < 3 ? from + littleEndian(body, i * 2, 2) : body.length;
    if (end > body.length) throw broken();
    readCoded(body.subarray(from, end), state.codes, literals.subarray(i * share, i < 3 ? (i + 1) * share : length));
    from = end;
  }
  return { literals, used };
}

// ---- 一块里的命令（第 3.1.1.3.2 节） ----

/** 起点和要另外读的位数：后一个起点是前一个加上它能表示的个数。 */
const rangesOf = (first, widths) => {
  let from = first;
  return widths.map((width) => {
    const range = { from, width };
    from += 2 ** width;
    return range;
  });
};
const zeros = (length) => new Array(length).fill(0);
const ones = (length) => new Array(length).fill(1);
const rare = (length) => new Array(length).fill(-1);
/** 先写几个字、从多远以前抄、抄几个。 */
const LITERAL_LENGTHS = rangesOf(0, [...zeros(16), 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
const MATCH_LENGTHS = rangesOf(3, [...zeros(32), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
/** 三种编号各自最多有几个、表最大多大，和没另外写时用的表。 */
const KINDS = {
  literal: { most: LITERAL_LENGTHS.length, log: 9, usual: stateTable([4, 3, ...new Array(11).fill(2), 1, 1, 1, ...new Array(9).fill(2), 3, 2, ...ones(5), ...rare(4)], 6) },
  offset: { most: 32, log: 8, usual: stateTable([...ones(6), 2, 2, 2, ...ones(15), ...rare(5)], 5) },
  match: { most: MATCH_LENGTHS.length, log: 9, usual: stateTable([1, 4, 3, ...new Array(6).fill(2), ...ones(37), ...rare(7)], 6) },
};
/** 最近用过的三个距离。 */
const FIRST_OFFSETS = [1, 4, 8];

/** @param {Uint8Array} block @param {number} at @param {{tables: Record<string, StateTable>}} state @returns {{count: number, body: Uint8Array}} */
function readCommandHead(block, at, state) {
  const [first, second, third] = block.subarray(at, at + 3);
  if (first === undefined) throw broken();
  const [count, size] = first < 128 ? [first, 1] : first < 255 ? [((first - 128) << 8) + second, 2] : [second + (third << 8) + 0x7f00, 3];
  let from = at + size;
  if (count === 0) return { count, body: block.subarray(from) };
  const modes = block[from];
  from += 1;
  const readTable = (kind, mode) => {
    const { usual, most } = KINDS[kind];
    if (mode === 0) state.tables[kind] = usual;
    if (mode === 1) {
      if (!(block[from] < most)) throw broken();
      state.tables[kind] = sameState(block[from]);
      from += 1;
    }
    if (mode === 2) {
      const { table, used } = readStateTable(block.subarray(from), KINDS[kind]);
      state.tables[kind] = table;
      from += used;
    }
    if (!state.tables[kind]) throw broken();
  };
  readTable('literal', modes >> 6);
  readTable('offset', (modes >> 4) & 3);
  readTable('match', (modes >> 2) & 3);
  return { count, body: block.subarray(from) };
}

/** 编号 1 到 3 是最近用过的距离；前面没有先写字时往后挪一个。 @param {number} value @param {number[]} recent @param {boolean} isShifted */
function offsetOf(value, recent, isShifted) {
  if (value > 3) {
    recent.unshift(value - 3);
    recent.pop();
    return recent[0];
  }
  const place = value - 1 + (isShifted ? 1 : 0);
  const offset = place === 3 ? recent[0] - 1 : recent[place];
  if (place > 0) {
    recent.splice(Math.min(place, 2), 1);
    recent.unshift(offset);
  }
  return offset;
}

/** @param {Uint8Array} block @param {Output} out @param {{codes: CodeTable|null, tables: Record<string, StateTable>, recent: number[]}} state */
function readBlock(block, out, state) {
  const { literals, used } = readLiterals(block, state);
  const { count, body } = readCommandHead(block, used, state);
  let written = 0;
  if (count > 0) {
    const bits = new BackwardBits(body);
    const literal = new State(state.tables.literal, bits);
    const offset = new State(state.tables.offset, bits);
    const match = new State(state.tables.match, bits);
    for (let i = 0; i < count; i += 1) {
      const far = 2 ** offset.symbol + bits.read(offset.symbol);
      const { from: matchFrom, width: matchWidth } = MATCH_LENGTHS[match.symbol];
      const copy = matchFrom + bits.read(matchWidth);
      const { from: literalFrom, width: literalWidth } = LITERAL_LENGTHS[literal.symbol];
      const insert = literalFrom + bits.read(literalWidth);
      if (written + insert > literals.length) throw broken();
      out.append(literals.subarray(written, written + insert));
      written += insert;
      out.repeat(offsetOf(far, state.recent, insert === 0), copy);
      if (i === count - 1) break;
      literal.move();
      match.move();
      offset.move();
    }
    if (bits.left !== 0) throw broken();
  }
  out.append(literals.subarray(written));
}

// ---- 整个文件（第 3.1.1 节） ----

/** @param {Uint8Array} bytes @param {number} at 开头记号之后 @param {Output} out @returns {number} 读到哪里 */
function readFrame(bytes, at, out) {
  const flags = littleEndian(bytes, at, 1);
  const isWhole = (flags & 0x20) > 0;
  const dictionarySize = [0, 1, 2, 4][flags & 3];
  const from = at + (isWhole ? 1 : 2);
  if (littleEndian(bytes, from, dictionarySize) !== 0) throw new Error('要用专门的词典才能解开');
  let next = from + dictionarySize + [isWhole ? 1 : 0, 2, 4, 8][flags >> 6];
  const state = { codes: null, tables: {}, recent: [...FIRST_OFFSETS] };
  for (let isLast = false; !isLast; ) {
    const head = littleEndian(bytes, next, 3);
    next += 3;
    isLast = (head & 1) === 1;
    const kind = (head >> 1) & 3;
    const size = head >> 3;
    const stored = kind === 1 ? 1 : size;
    if (kind === 3 || size > MOST_IN_BLOCK || next + stored > bytes.length) throw broken();
    const block = bytes.subarray(next, next + stored);
    if (kind === 0) out.append(block);
    if (kind === 1) out.fill(block[0], size);
    if (kind === 2) readBlock(block, out, state);
    next += stored;
  }
  return next + (flags & 4 ? 4 : 0);
}

/** @param {Uint8Array} packed @returns {Uint8Array} */
export function unZstd(packed) {
  const out = new Output();
  for (let at = 0; at < packed.length; ) {
    const magic = littleEndian(packed, at, 4);
    if (magic === MAGIC) at = readFrame(packed, at + 4, out);
    else if (magic >= NOTE && magic < NOTE + 16) at += 8 + littleEndian(packed, at + 4, 4);
    else throw broken();
  }
  return out.written;
}
