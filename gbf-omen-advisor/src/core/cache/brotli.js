/**
 * 解开 Brotli。浏览器自带的 `DecompressionStream` 不认得它，可是很多网站用它压缩脚本。
 * 按 RFC 7932 写，注释里的章节号都是它的。
 */
import { Bits } from './bits.js';
import { Output } from './output.js';
import { onlyOne, prefixCode, readSymbol } from './prefix-code.js';

const broken = () => new Error('不是正确的 Brotli');

// ---- 词表（第 8 节） ----

const WORDS_LENGTH = 122784;
/** 各种长度的词有 2 的几次方个。 */
const WORD_BITS = [0, 0, 0, 0, 10, 10, 11, 11, 10, 10, 10, 10, 10, 9, 9, 8, 7, 7, 8, 7, 7, 6, 6, 5, 5];
/** 各种长度的词从哪里开始。 */
const WORD_STARTS = WORD_BITS.reduce((starts, bits, length) => [...starts, starts.at(-1) + (bits && length << bits)], [0]);

/** @typedef {{prefix: Uint8Array, kind: number, suffix: Uint8Array}} Form 词的一种变形 */
/** @typedef {{words: Uint8Array, forms: Form[]}} Words */

/** 词表后面接着 121 种变形：前缀、0、种类、后缀、0。 @param {Uint8Array} bytes @returns {Words} */
export function readWords(bytes) {
  const forms = [];
  for (let at = WORDS_LENGTH; at < bytes.length; ) {
    const middle = bytes.indexOf(0, at);
    const end = bytes.indexOf(0, middle + 2);
    forms.push({ prefix: bytes.subarray(at, middle), kind: bytes[middle + 1], suffix: bytes.subarray(middle + 2, end) });
    at = end + 1;
  }
  return { words: bytes.subarray(0, WORDS_LENGTH), forms };
}

/** 把一个字换成大写，返回它占几个字节。别的文字也照同样的规则变，不一定是真的大写。 */
function raise(word, at) {
  const byte = word[at];
  if (byte < 0xc0) {
    if (byte >= 0x61 && byte <= 0x7a) word[at] ^= 32;
    return 1;
  }
  if (byte < 0xe0) {
    if (at + 1 < word.length) word[at + 1] ^= 32;
    return 2;
  }
  if (at + 2 < word.length) word[at + 2] ^= 5;
  return 3;
}

/** 变形的种类：0 不变，1 首字母大写，2 全部大写，3–11 去掉开头 1–9 个，12–20 去掉末尾 1–9 个。 */
function reshape(word, kind) {
  if (kind >= 12) return word.subarray(0, Math.max(0, word.length - (kind - 11)));
  if (kind >= 3) return word.subarray(kind - 2);
  if (kind === 0) return word;
  const raised = word.slice();
  for (let at = 0; at < raised.length; ) at = kind === 1 ? (raise(raised, at), raised.length) : at + raise(raised, at);
  return raised;
}

/** @param {Words} dictionary @param {number} length @param {number} id 第几个，包括变形 */
function wordOf({ words, forms }, length, id) {
  const bits = WORD_BITS[length] ?? 0;
  const form = forms[id >> bits];
  if (!bits || !form) throw broken();
  const from = WORD_STARTS[length] + (id & ((1 << bits) - 1)) * length;
  return [form.prefix, reshape(words.subarray(from, from + length), form.kind), form.suffix];
}

// ---- 前缀码（第 3 节） ----

/** 码长本身也用前缀码写，这些是它们的码长出现的顺序。 */
const LENGTH_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const COPY_LENGTH = 16;
const FIRST_COPIED = 8;
/** 三个、四个符号时各自的码长。 */
const SIMPLE_LENGTHS = [[1, 1], [1, 2, 2], [2, 2, 2, 2], [1, 2, 3, 3]];

function readSimpleCode(bits, size) {
  const width = 32 - Math.clz32(size - 1);
  const symbols = Array.from({ length: bits.read(2) + 1 }, () => bits.read(width));
  if (symbols.some((symbol, i) => symbol >= size || symbols.indexOf(symbol) < i)) throw broken();
  if (symbols.length === 1) return onlyOne(symbols[0]);
  const shape = SIMPLE_LENGTHS[symbols.length - 2 + (symbols.length === 4 ? bits.read(1) : 0)];
  const lengths = new Uint8Array(size);
  symbols.forEach((symbol, i) => (lengths[symbol] = shape[i]));
  return prefixCode(lengths);
}

/** 码长的码长，用固定的码写。 */
function readLengthOfLength(bits) {
  const start = bits.read(2);
  if (start < 3) return [0, 4, 3][start];
  if (bits.read(1) === 0) return 2;
  return bits.read(1) === 0 ? 1 : 5;
}

function readLengthCode(bits, skipped) {
  const lengths = new Uint8Array(LENGTH_ORDER.length);
  let space = 32;
  for (let i = skipped; i < LENGTH_ORDER.length && space > 0; i += 1) {
    const length = readLengthOfLength(bits);
    lengths[LENGTH_ORDER[i]] = length;
    if (length > 0) space -= 32 >> length;
  }
  const used = lengths.filter(Boolean).length;
  if (used === 1) return onlyOne(lengths.findIndex(Boolean));
  if (space !== 0) throw broken();
  return prefixCode(lengths);
}

function readComplexCode(bits, size, skipped) {
  const code = readLengthCode(bits, skipped);
  const lengths = new Uint8Array(size);
  let [space, previous] = [1 << 15, FIRST_COPIED];
  /** 连着好几个重复时，次数接着上一个算。 */
  let [repeating, times] = [0, 0];
  for (let i = 0; i < size && space > 0; ) {
    const symbol = readSymbol(bits, code);
    if (symbol < COPY_LENGTH) {
      lengths[i] = symbol;
      i += 1;
      repeating = 0;
      if (symbol > 0) {
        previous = symbol;
        space -= (1 << 15) >> symbol;
      }
      continue;
    }
    const isCopy = symbol === COPY_LENGTH;
    const width = isCopy ? 2 : 3;
    const before = repeating === symbol ? times : 0;
    times = (before > 0 ? (before - 2) << width : 0) + 3 + bits.read(width);
    repeating = symbol;
    const more = times - before;
    if (i + more > size) throw broken();
    if (isCopy) {
      lengths.fill(previous, i, i + more);
      space -= more * ((1 << 15) >> previous);
    }
    i += more;
  }
  if (space !== 0) throw broken();
  return prefixCode(lengths);
}

/** @param {Bits} bits @param {number} size 有几个符号 */
function readCode(bits, size) {
  const kind = bits.read(2);
  return kind === 1 ? readSimpleCode(bits, size) : readComplexCode(bits, size, kind);
}
const readCodes = (bits, size, count) => Array.from({ length: count }, () => readCode(bits, size));

// ---- 分段和上下文（第 6、7 节） ----

/** 1 到 256，越小越短。 */
function readCount(bits) {
  if (bits.read(1) === 0) return 1;
  const width = bits.read(3);
  return (1 << width) + 1 + bits.read(width);
}

/** 起点和要另外读的位数，编成一张表：后一个起点是前一个加上它能表示的个数。 */
const rangesOf = (first, widths) => {
  let from = first;
  return widths.map((width) => {
    const range = { from, width };
    from += 2 ** width;
    return range;
  });
};
const readRange = (bits, { from, width }) => from + bits.read(width);

const BLOCK_LENGTHS = rangesOf(1, [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13, 24]);

/** 一类东西（字、命令、距离）分成一段一段，每段用哪一种码。 */
class Blocks {
  constructor(bits) {
    this.bits = bits;
    this.types = readCount(bits);
    this.type = 0;
    this.before = 1;
    this.left = Infinity;
    if (this.types < 2) return;
    this.typeCode = readCode(bits, this.types + 2);
    this.lengthCode = readCode(bits, BLOCK_LENGTHS.length);
    this.#measure();
  }

  #measure() {
    this.left = readRange(this.bits, BLOCK_LENGTHS[readSymbol(this.bits, this.lengthCode)]);
  }

  /** 接下来这一个是哪一种。 */
  next() {
    if (this.left === 0) {
      const symbol = readSymbol(this.bits, this.typeCode);
      const type = symbol === 0 ? this.before : symbol === 1 ? (this.type + 1) % this.types : symbol - 2;
      this.before = this.type;
      this.type = type;
      this.#measure();
    }
    this.left -= 1;
    return this.type;
  }
}

/** 里面是最近用过的第几个，换成真正的编号。 */
function unmoveToFront(map) {
  const recent = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0; i < map.length; i += 1) {
    const [value] = recent.splice(map[i], 1);
    recent.unshift(value);
    map[i] = value;
  }
}

/** 每一种上下文用第几个码。 */
function readContextMap(bits, size) {
  const count = readCount(bits);
  const map = new Uint8Array(size);
  if (count < 2) return { count, map };
  const runs = bits.read(1) && bits.read(4) + 1;
  const code = readCode(bits, count + runs);
  for (let i = 0; i < size; ) {
    const symbol = readSymbol(bits, code);
    if (symbol > runs) map[i] = symbol - runs;
    i += symbol > 0 && symbol <= runs ? (1 << symbol) + bits.read(symbol) : 1;
    if (i > size) throw broken();
  }
  if (bits.read(1)) unmoveToFront(map);
  return { count, map };
}

const tableOf = (rule) => Uint8Array.from({ length: 256 }, (_, byte) => rule(byte));
/** 前一个字是什么，值是 4 的倍数，末两位留给再前一个字。 */
const PUNCTUATION = Object.entries({ 4: '\t\n\r', 8: ' ', 16: '"\'', 20: '%', 24: '(<[{', 28: ')>]}', 32: ',:;', 36: '.', 40: '=' });
const textClass = (byte) => {
  const char = String.fromCharCode(byte);
  if (byte >= 0xc0) return 2 + (byte & 1);
  if (byte >= 0x80) return byte & 1;
  if (/[a-z]/i.test(char)) return (/[a-z]/.test(char) ? 56 : 48) + (/[aeiou]/i.test(char) ? 0 : 4);
  if (/\d/.test(char)) return 44;
  const known = PUNCTUATION.find(([, chars]) => chars.includes(char));
  return known ? Number(known[0]) : byte > 0x20 && byte < 0x7f ? 12 : 0;
};
const textKind = (byte) => {
  if (byte >= 0xe0) return 2;
  if (byte <= 0x20 || byte >= 0x7f) return 0;
  const char = String.fromCharCode(byte);
  return /[a-z]/.test(char) ? 3 : /[A-Z\d]/.test(char) ? 2 : 1;
};
const signedSize = (byte) => [1, 16, 64, 128, 192, 240, 255].filter((limit) => byte >= limit).length;
const NOTHING = new Uint8Array(256);
/** 四种看上下文的方法：前一个字节查第一张表，再前一个查第二张，合起来。 */
export const CONTEXTS = [
  [tableOf((byte) => byte & 0x3f), NOTHING],
  [tableOf((byte) => byte >> 2), NOTHING],
  [tableOf(textClass), tableOf(textKind)],
  [tableOf((byte) => signedSize(byte) << 3), tableOf(signedSize)],
];

// ---- 命令和距离（第 4、5 节） ----

const INSERTS = rangesOf(0, [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24]);
const COPIES = rangesOf(2, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24]);
const COMMANDS = 704;
/** 每 64 个命令一格，这一格的「写几个字」「抄几个字」从第几种开始。 */
const INSERT_FIRST = [0, 0, 0, 0, 8, 8, 0, 16, 8, 16, 16];
const COPY_FIRST = [0, 8, 0, 8, 0, 8, 16, 0, 16, 8, 16];
/** 编号比这小的命令用上一次的距离，不另外写。 */
const SAME_DISTANCE = 128;

/** 最近用过的四个距离，最新的在前。 */
const FIRST_DISTANCES = [4, 11, 15, 16];
const NEARBY = [-1, 1, -2, 2, -3, 3];
const SPECIAL = 16;

function readDistance(bits, symbol, recent, { postfix, direct }) {
  if (symbol < 4) return recent[symbol];
  if (symbol < 10) return recent[0] + NEARBY[symbol - 4];
  if (symbol < SPECIAL) return recent[1] + NEARBY[symbol - 10];
  const code = symbol - SPECIAL - direct;
  if (code < 0) return symbol - SPECIAL + 1;
  const width = 1 + (code >> (postfix + 1));
  const high = code >> postfix;
  const offset = (2 + (high & 1)) * 2 ** width - 4 + bits.read(width);
  return offset * 2 ** postfix + (code & ((1 << postfix) - 1)) + direct + 1;
}

// ---- 整个文件（第 9、10 节） ----

/** 最多能指到多远以前，写成 2 的几次方。 */
function readWindow(bits) {
  if (bits.read(1) === 0) return 16;
  const high = bits.read(3);
  if (high > 0) return 17 + high;
  const low = bits.read(3);
  if (low === 1) throw broken();
  return low === 0 ? 17 : 8 + low;
}

function skipNotes(bits) {
  if (bits.read(1)) throw broken();
  const width = bits.read(2);
  const length = width > 0 ? bits.read(width * 8) + 1 : 0;
  bits.align();
  bits.take(length);
}

/** 读一块。 @param {Bits} bits @param {Output} out @param {{recent: number[], reach: number, dictionary: Words}} state @param {number} length */
function readBlock(bits, out, state, length) {
  const { recent, reach, dictionary } = state;
  const end = out.length + length;
  const [literals, commands, distances] = [new Blocks(bits), new Blocks(bits), new Blocks(bits)];
  const postfix = bits.read(2);
  const direct = bits.read(4) << postfix;
  const modes = Array.from({ length: literals.types }, () => CONTEXTS[bits.read(2)]);
  const literalMap = readContextMap(bits, 64 * literals.types);
  const distanceMap = readContextMap(bits, 4 * distances.types);
  const literalCodes = readCodes(bits, 256, literalMap.count);
  const commandCodes = readCodes(bits, COMMANDS, commands.types);
  const distanceCodes = readCodes(bits, SPECIAL + direct + (48 << postfix), distanceMap.count);

  while (out.length < end) {
    const command = readSymbol(bits, commandCodes[commands.next()]);
    const cell = command >> 6;
    const insert = readRange(bits, INSERTS[INSERT_FIRST[cell] + ((command >> 3) & 7)]);
    const copy = readRange(bits, COPIES[COPY_FIRST[cell] + (command & 7)]);
    if (out.length + insert > end) throw broken();
    for (let i = 0; i < insert; i += 1) {
      const type = literals.next();
      const [last, earlier] = modes[type];
      const context = last[out.bytes[out.length - 1] ?? 0] | earlier[out.bytes[out.length - 2] ?? 0];
      out.push(readSymbol(bits, literalCodes[literalMap.map[64 * type + context]]));
    }
    if (out.length === end) break;

    let symbol = 0;
    if (command >= SAME_DISTANCE) {
      const type = distances.next();
      symbol = readSymbol(bits, distanceCodes[distanceMap.map[4 * type + Math.min(copy, 5) - 2]]);
    }
    const distance = readDistance(bits, symbol, recent, { postfix, direct });
    const farthest = Math.min(reach, out.length);
    if (distance > farthest) {
      for (const part of wordOf(dictionary, copy, distance - farthest - 1)) out.append(part);
    } else {
      out.repeat(distance, copy);
      if (symbol > 0) {
        recent.unshift(distance);
        recent.pop();
      }
    }
    if (out.length > end) throw broken();
  }
}

/** @param {Uint8Array} packed @param {Words} dictionary @returns {Uint8Array} */
export function unBrotli(packed, dictionary) {
  const bits = new Bits(packed);
  const out = new Output();
  const state = { recent: [...FIRST_DISTANCES], reach: 2 ** readWindow(bits) - 16, dictionary };
  for (let isLast = false; !isLast; ) {
    isLast = bits.read(1) === 1;
    if (isLast && bits.read(1)) break;
    const digits = [4, 5, 6, 0][bits.read(2)];
    if (digits === 0) {
      skipNotes(bits);
      continue;
    }
    const length = bits.read(digits * 4) + 1;
    if (!isLast && bits.read(1)) {
      bits.align();
      out.append(bits.take(length));
      continue;
    }
    readBlock(bits, out, state, length);
  }
  return out.written;
}
