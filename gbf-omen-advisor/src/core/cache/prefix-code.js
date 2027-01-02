/** 前缀码：常用的符号用短的码。码长定了，码也就定了。 */
import { Bits } from './bits.js';

const LONGEST = 15;

/**
 * @typedef {object} PrefixCode
 * @property {Uint16Array} counts  每种码长有几个符号
 * @property {Uint16Array} symbols 先按码长、再按编号排
 * @property {number} only         只有一个符号时就是它，不占位；否则是 -1
 */

/** 只有一个符号，不用读就知道是它。 @returns {PrefixCode} */
export const onlyOne = (symbol) => ({ counts: new Uint16Array(LONGEST + 1), symbols: new Uint16Array(0), only: symbol });

/** @param {ArrayLike<number>} lengths 每个符号的码长，0 是没用到 @returns {PrefixCode} */
export function prefixCode(lengths) {
  const counts = new Uint16Array(LONGEST + 1);
  for (let i = 0; i < lengths.length; i += 1) counts[lengths[i]] += 1;
  counts[0] = 0;
  const places = new Uint16Array(LONGEST + 2);
  for (let length = 1; length <= LONGEST; length += 1) places[length + 1] = places[length] + counts[length];
  const symbols = new Uint16Array(places[LONGEST + 1]);
  for (let i = 0; i < lengths.length; i += 1) {
    if (lengths[i] === 0) continue;
    symbols[places[lengths[i]]] = i;
    places[lengths[i]] += 1;
  }
  return { counts, symbols, only: -1 };
}

/** @param {Bits} bits @param {PrefixCode} code */
export function readSymbol(bits, { counts, symbols, only }) {
  if (only >= 0) return only;
  // `code` 是读到的码，`first` 是这个长度的第一个码，`passed` 是更短的码一共有几个。
  let [code, first, passed] = [0, 0, 0];
  for (let length = 1; length <= LONGEST; length += 1) {
    code |= bits.read(1);
    const count = counts[length];
    if (code - first < count) return symbols[passed + code - first];
    passed += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error('没有这个码');
}
