/**
 * 读 Chrome 的 SQLite 缓存（较新的版本开始使用）。
 *
 * 数据分在 `sqldb0`、`sqldb1`……几个库里。`resources` 表一行是一项，`blobs` 表按先后存着各段内容。
 */
import { urlOf } from './reader.js';
import { openDatabase } from './sqlite.js';

export const SQL_FILE = /^sqldb\d+(?:-wal)?$/;

/** 两张表各取前几格就够了，后面的是大块内容。 */
const RESOURCE = { columns: 9, doomed: 5, key: 8 };
const PIECE = { columns: 4, resource: 1, start: 2, content: 5 };

/** @param {{path: string, blob: Blob}[]} files 同一个文件夹里的 @returns {AsyncGenerator<import('./read-cache.js').CacheEntry>} */
export async function* readSqlCache(files) {
  const blobs = new Map(files.map(({ path, blob }) => [path.split('/').at(-1), blob]));
  for (const [name, blob] of blobs) {
    if (name.endsWith('-wal')) continue;
    const database = await openDatabase(blob, blobs.get(`${name}-wal`));
    if (!database) continue;

    // 每一项的内容可能分成几段，先记下各段在哪，用到时再读。
    const pieces = new Map();
    for await (const { values, rest } of database.rows('blobs', PIECE.columns)) {
      const id = values[PIECE.resource];
      if (!pieces.has(id)) pieces.set(id, []);
      pieces.get(id).push({ start: values[PIECE.start], rest });
    }
    for await (const { id, values } of database.rows('resources', RESOURCE.columns)) {
      if (values[RESOURCE.doomed] || typeof values[RESOURCE.key] !== 'string') continue;
      yield {
        url: urlOf(values[RESOURCE.key]),
        body: async () => {
          const parts = (pieces.get(id) ?? []).sort((a, b) => a.start - b.start);
          const contents = await Promise.all(parts.map(async ({ rest }) => (await rest())[PIECE.content]));
          return contents.length > 0 ? new Blob(contents) : null;
        },
      };
    }
  }
}
