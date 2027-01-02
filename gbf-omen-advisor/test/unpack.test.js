/** 压缩的一边用 Node 自带的 zlib，也就是官方的压缩程序，解开的一边是扩展自己的。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { CONTEXTS, readWords, unBrotli } from '../src/core/cache/brotli.js';
import { unpackText } from '../src/core/cache/unpack.js';
import { unZstd } from '../src/core/cache/zstd.js';
import { createRandom } from '../src/core/damage/simulate.js';
import { PACKED_WORDS } from '../src/data/brotli-words.js';
import { npcFile } from './motion-files.js';

const { constants } = zlib;
const dictionary = readWords(new Uint8Array(zlib.inflateSync(Buffer.from(PACKED_WORDS, 'base64'))));
const random = createRandom(7);
const noise = (length, most) => Buffer.from(Array.from({ length }, () => Math.floor(random() * most)));

const samples = {
  空的: Buffer.alloc(0),
  一个字节: Buffer.from('a'),
  动画脚本: Buffer.from(npcFile('npc_3040000000_01')),
  说明书: readFileSync(new URL('../README.md', import.meta.url)),
  各种文字: Buffer.from('Информация для Москва العربية हिन्दी 中文 日本語 The Quick brown fox, THE QUICK BROWN FOX; <div class="text">. '.repeat(30)),
  全是零: Buffer.alloc(200_000),
  没有规律: noise(70_000, 256),
  偏小的数: noise(70_000, 9),
};
const same = (back, data, name) => assert.ok(Buffer.from(back).equals(data), name);

describe('解开 Brotli', () => {
  it('看上下文的三张表和规格里的校验值一样', { skip: !zlib.crc32 }, () => {
    assert.deepEqual([CONTEXTS[2][0], CONTEXTS[2][1], CONTEXTS[3][1]].map((table) => zlib.crc32(table)), [0x8e91efb7, 0xd01a32f4, 0x0dd7a0d6]);
  });

  for (const [name, data] of Object.entries(samples)) {
    it(`${name}：各种压缩程度都和原来一样`, () => {
      for (const quality of [0, 1, 4, 6, 11]) {
        for (const window of [10, 17, 22, 24]) {
          for (const mode of [constants.BROTLI_MODE_TEXT, constants.BROTLI_MODE_FONT]) {
            const params = { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_LGWIN]: window, [constants.BROTLI_PARAM_MODE]: mode };
            same(unBrotli(zlib.brotliCompressSync(data, { params }), dictionary), data, `${quality} ${window} ${mode}`);
          }
        }
      }
    });
  }
});

describe('解开 Zstandard', () => {
  it('一份事先压好的', () => {
    const packed = Buffer.from('KLUv/SBgRQIAkgMNEbA9f0uOd4SMyZmVtPBMPhwPxF8B15IMfsnANq7wM6jXb52U+iv2V6LOUda3BWsPC4snBAYASRVAVV7OBljc1RTAGsoT', 'base64');
    assert.equal(Buffer.from(unZstd(packed)).toString(), '!function(a,b,c){}(lib=lib||{},images=images||{},createjs=createjs||{});var lib,images,createjs;');
  });

  it('各种压缩程度都和原来一样', { skip: !zlib.zstdCompressSync }, () => {
    for (const [name, data] of Object.entries(samples)) {
      for (const level of [-5, 1, 3, 7, 13, 19, 22]) {
        const packed = zlib.zstdCompressSync(data, { params: { [constants.ZSTD_c_compressionLevel]: level, [constants.ZSTD_c_checksumFlag]: level & 1 } });
        same(unZstd(packed), data, `${name} ${level}`);
      }
    }
  });

  it('几段接在一起，中间夹着附注', { skip: !zlib.zstdCompressSync }, () => {
    const note = Buffer.from('532a4d1803000000aabbcc', 'hex');
    const packed = Buffer.concat([zlib.zstdCompressSync('前半'), note, zlib.zstdCompressSync('后半')]);
    assert.equal(Buffer.from(unZstd(packed)).toString(), '前半后半');
  });
});

describe('解不开的', () => {
  const text = npcFile('npc_3040000000_01').repeat(3);
  const unpack = (bytes) => unpackText(new Blob([bytes]));

  it('残缺的、改坏的：要么报错，要么很快结束', () => {
    const packed = [
      { bytes: zlib.brotliCompressSync(text), open: (bytes) => unBrotli(bytes, dictionary) },
      ...(zlib.zstdCompressSync ? [{ bytes: zlib.zstdCompressSync(text), open: unZstd }] : []),
    ];
    for (const { bytes, open } of packed) {
      assert.throws(() => open(bytes.subarray(0, bytes.length >> 1)));
      for (let i = 0; i < 300; i += 1) {
        const copy = Uint8Array.from(bytes);
        copy[Math.floor(random() * copy.length)] ^= 1 << Math.floor(random() * 8);
        try {
          open(copy);
        } catch (error) {
          assert.ok(!(error instanceof TypeError), error.stack);
        }
      }
    }
  });

  it('很小一份解开后却大得离谱的，三种都不要', async () => {
    const huge = Buffer.alloc(40 * 1024 * 1024);
    const fast = { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } };
    for (const bytes of [zlib.gzipSync(huge), zlib.brotliCompressSync(huge, fast), ...(zlib.zstdCompressSync ? [zlib.zstdCompressSync(huge)] : [])]) await assert.rejects(unpack(bytes), /解开后太大/);
  });
});
