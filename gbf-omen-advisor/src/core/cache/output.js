/**
 * 解压时写出来的内容。事先不知道有多长，不够就放大；别的网站的缓存也可能混进来，所以有个上限。
 */

/** 游戏的动画脚本最多几 MB。 */
export const MOST_BYTES = 32 * 1024 * 1024;
const FIRST_BYTES = 64 * 1024;

export class Output {
  constructor() {
    this.bytes = new Uint8Array(FIRST_BYTES);
    this.length = 0;
  }

  #make(room) {
    const needed = this.length + room;
    if (needed <= this.bytes.length) return;
    if (needed > MOST_BYTES) throw new Error('解开后太大');
    const bigger = new Uint8Array(Math.min(MOST_BYTES, Math.max(needed, this.bytes.length * 2)));
    bigger.set(this.bytes.subarray(0, this.length));
    this.bytes = bigger;
  }

  /** @param {number} byte */
  push(byte) {
    if (this.length === this.bytes.length) this.#make(1);
    this.bytes[this.length] = byte;
    this.length += 1;
  }

  /** @param {ArrayLike<number>} bytes */
  append(bytes) {
    this.#make(bytes.length);
    this.bytes.set(bytes, this.length);
    this.length += bytes.length;
  }

  /** @param {number} byte @param {number} times */
  fill(byte, times) {
    this.#make(times);
    this.bytes.fill(byte, this.length, this.length + times);
    this.length += times;
  }

  /** 把前面写过的再写一遍。距离比长度短时，刚写的也会接着用。 @param {number} distance 从几个字节前开始 @param {number} length */
  repeat(distance, length) {
    if (distance < 1 || distance > this.length) throw new Error('指到了开头以前');
    this.#make(length);
    const { bytes } = this;
    const from = this.length - distance;
    if (distance >= length) bytes.copyWithin(this.length, from, from + length);
    else for (let i = 0; i < length; i += 1) bytes[this.length + i] = bytes[from + i];
    this.length += length;
  }

  /** 到目前为止写出来的。 */
  get written() {
    return this.bytes.subarray(0, this.length);
  }
}
