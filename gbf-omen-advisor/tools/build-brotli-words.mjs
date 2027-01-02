/**
 * 从 RFC 7932 的原文里取出 Brotli 的词表（附录 A）和词的变形（附录 B），写成 src/data/brotli-words.js。
 *
 *   node tools/build-brotli-words.mjs <rfc7932.txt>
 *
 * 原文在 https://www.rfc-editor.org/rfc/rfc7932.txt 。取出来的内容用原文给的校验值核对。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const TARGET = new URL('../src/data/brotli-words.js', import.meta.url);
const LINE = 120;

const HEADER = `/**
 * Brotli 的词表和词的变形，由 tools/build-brotli-words.mjs 从 RFC 7932 的附录 A、B 生成，不要手改。
 * 用 deflate 压缩过，写成 base64。用法见 core/cache/brotli.js。
 *
 * Copyright (c) 2016 IETF Trust and the persons identified as authors of the code. All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
 * following conditions are met:
 *
 * - Redistributions of source code must retain the above copyright notice, this list of conditions and the following
 *   disclaimer.
 * - Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
 *   disclaimer in the documentation and/or other materials provided with the distribution.
 * - Neither the name of Internet Society, IETF or IETF Trust, nor the names of specific contributors, may be used to
 *   endorse or promote products derived from this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
 * INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
 * WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
`;

const text = readFileSync(process.argv[2], 'utf8');
/** 附录在正文里的那一段；目录里也有同样的标题，所以找最后一次。 */
const between = (from, to) => text.slice(text.lastIndexOf(`\n${from}`), text.lastIndexOf(`\n${to}`));

const check = (name, bytes, length, sum) => {
  if (bytes.length !== length || crc32(bytes) !== sum) throw new Error(`${name}和原文的校验值不一样：${bytes.length} 字节，${crc32(bytes).toString(16)}`);
  return bytes;
};

const words = Buffer.from([...between('Appendix A.', 'Appendix B.').matchAll(/^ {6}((?:[0-9a-f]{2})+)$/gm)].map(([, hex]) => hex).join(''), 'hex');

/** 原文的编号：0 不变，1 首字母大写，2 全部大写，3–11 去掉开头几个，12–20 去掉末尾几个。 */
const KINDS = ['Identity', 'FermentFirst', 'FermentAll', ...Array.from({ length: 9 }, (_, i) => `OmitFirst${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `OmitLast${i + 1}`)];
const unescape = (string) => Buffer.from(string.replace(/\\x([0-9a-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\(.)/g, (_, char) => ({ n: '\n', t: '\t' })[char] ?? char), 'latin1');
const ZERO = Buffer.of(0);
const forms = Buffer.concat(
  [...between('Appendix B.', 'Appendix C.').matchAll(/^ +\d+ +"((?:\\.|[^"\\])*)" +(\w+) +"((?:\\.|[^"\\])*)"$/gm)].flatMap(([, prefix, kind, suffix]) => [unescape(prefix), ZERO, Buffer.of(KINDS.indexOf(kind)), unescape(suffix), ZERO]),
);

const packed = deflateSync(Buffer.concat([check('词表', words, 122784, 0x5136cb04), check('词的变形', forms, 648, 0x3d965f81)]), { level: 9 }).toString('base64');
const lines = packed.match(new RegExp(`.{1,${LINE}}`, 'g'));
writeFileSync(TARGET, `${HEADER}export const PACKED_WORDS =\n${lines.map((line) => `  '${line}'`).join(' +\n')};\n`);
console.log(`写好了 ${TARGET.pathname}，${packed.length} 个字`);
