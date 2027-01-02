/** 从前往后按位读，每个字节从低位开始。 */
export class Bits {
  #held = 0;
  #count = 0;

  /** @param {Uint8Array} bytes @param {number} [at] 从第几个字节开始 */
  constructor(bytes, at = 0) {
    this.bytes = bytes;
    /** 下一个还没读进来的字节。 */
    this.at = at;
  }

  /** @param {number} count 最多 24 位 */
  read(count) {
    while (this.#count < count) {
      if (this.at >= this.bytes.length) throw new Error('内容不完整');
      this.#held |= this.bytes[this.at] << this.#count;
      this.at += 1;
      this.#count += 8;
    }
    const value = this.#held & ((1 << count) - 1);
    this.#held >>>= count;
    this.#count -= count;
    return value;
  }

  /** 跳到下一个完整的字节。 */
  align() {
    this.#held = 0;
    this.#count = 0;
  }

  /** 取几个完整的字节，要先 `align`。 @param {number} length */
  take(length) {
    const from = this.at;
    if (from + length > this.bytes.length) throw new Error('内容不完整');
    this.at += length;
    return this.bytes.subarray(from, this.at);
  }
}
