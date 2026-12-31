/**
 * 按块读文件，读过的块先留着。浏览器的缓存文件可能有几百 MB，不能整个读进内存。
 */
const CHUNK_SIZE = 1 << 18;
const MAX_CHUNKS = 64;

/**
 * @typedef {object} Reader
 * @property {number} size
 * @property {(start: number, length: number) => Promise<Uint8Array>} read 超出文件末尾的部分直接没有
 */

/** @param {Blob} blob @returns {Reader} */
export function createReader(blob) {
  /** 放在 Map 里的先后就是最近用过的先后。 */
  const chunks = new Map();
  function chunkAt(index) {
    const chunk = chunks.get(index) ?? blob.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE).arrayBuffer().then((buffer) => new Uint8Array(buffer));
    chunks.delete(index);
    chunks.set(index, chunk);
    if (chunks.size > MAX_CHUNKS) chunks.delete(chunks.keys().next().value);
    return chunk;
  }
  return {
    size: blob.size,
    async read(start, length) {
      const end = Math.min(blob.size, start + length);
      if (start < 0 || end <= start) return new Uint8Array(0);
      const bytes = new Uint8Array(end - start);
      for (let position = start; position < end; ) {
        const index = Math.floor(position / CHUNK_SIZE);
        const offset = position - index * CHUNK_SIZE;
        const part = (await chunkAt(index)).subarray(offset, offset + end - position);
        // 读到一半文件被浏览器改短了，后面的当作没有。
        if (part.length === 0) return bytes.slice(0, position - start);
        bytes.set(part, position - start);
        position += part.length;
      }
      return bytes;
    },
  };
}

/** 小端序的数字。 @param {Uint8Array} bytes */
export const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const textOf = (bytes) => new TextDecoder().decode(bytes);

/**
 * 缓存里的键是「分区信息 网站 网站 地址」，中间用空格隔开，地址总在最后；老格式只有开头几个字符加地址。
 */
export const urlOf = (cacheKey) => cacheKey.slice(cacheKey.lastIndexOf(' ') + 1).replace(/^.*?(?=[a-z]+:\/\/)/i, '');
