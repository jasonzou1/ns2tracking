/**
 * 缓存里存的是传过来时的样子，脚本多半压缩过，要先解开。
 */
import { readWords, unBrotli } from './brotli.js';
import { Output } from './output.js';
import { unZstd } from './zstd.js';

/** 开头几个字节 → 怎么压缩的。Brotli 没有记号，看不出是什么时就当作它。 */
const GZIP = [0x1f, 0x8b];
const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const startsWith = (bytes, mark) => mark.every((byte, i) => bytes[i] === byte);

/** 没压缩的脚本开头一定是看得懂的字，有的前面还有一个文件开头的记号。 */
const isPlain = (bytes) => startsWith(bytes, [0xef, 0xbb, 0xbf]) || bytes.every((byte) => (byte >= 0x20 && byte < 0x7f) || [0x09, 0x0a, 0x0d].includes(byte));

const HEAD = 16;

/** 用浏览器自带的方法解开。 @param {Blob} content @param {CompressionFormat} format */
async function inflate(content, format) {
  const out = new Output();
  const reader = content.stream().pipeThrough(new DecompressionStream(format)).getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) out.append(part.value);
  return out.written;
}

/** Brotli 的词表，第一次用到时才读。 @type {Promise<import('./brotli.js').Words>|null} */
let words = null;
async function loadWords() {
  const { PACKED_WORDS } = await import('../../data/brotli-words.js');
  const packed = Uint8Array.from(atob(PACKED_WORDS), (char) => char.charCodeAt(0));
  return readWords(await inflate(new Blob([packed]), 'deflate'));
}

/** @param {Blob} content */
async function unpack(content) {
  const head = new Uint8Array(await content.slice(0, HEAD).arrayBuffer());
  if (startsWith(head, GZIP)) return inflate(content, 'gzip');
  const bytes = new Uint8Array(await content.arrayBuffer());
  if (isPlain(head)) return bytes;
  return startsWith(head, ZSTD) ? unZstd(bytes) : unBrotli(bytes, await (words ??= loadWords()));
}

/** @param {Blob} content @returns {Promise<string>} 内容坏了抛出错误 */
export const unpackText = async (content) => new TextDecoder().decode(await unpack(content));
