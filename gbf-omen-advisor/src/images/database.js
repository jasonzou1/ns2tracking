/**
 * 存在本机的大件：图片、战斗动画和资料包。加起来可能有几 GB，放不进 chrome.storage，所以用 IndexedDB。
 */
const VERSION = 1;
/** 库 → 里面的表。后来加的另开一个库，以前的不用跟着改。 */
const DATABASES = { 'gbf-practice': ['images', 'packs'], 'gbf-motions': ['motions'], 'gbf-library': ['sheets', 'absent'] };

const settled = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

function tableOf(db, name) {
  const write = async (work) => {
    const transaction = db.transaction(name, 'readwrite');
    work(transaction.objectStore(name));
    await finished(transaction);
  };
  const read = (ask) => settled(ask(db.transaction(name).objectStore(name)));
  return {
    keys: () => read((table) => table.getAllKeys()),
    values: () => read((table) => table.getAll()),
    /** 全部，键和值一对一对的。 @returns {Promise<[string, any][]>} */
    async entries() {
      const table = db.transaction(name).objectStore(name);
      const [keys, values] = await Promise.all([settled(table.getAllKeys()), settled(table.getAll())]);
      return keys.map((key, i) => [key, values[i]]);
    },
    /** 没有时是 undefined。 @param {string} key */
    get: (key) => read((table) => table.get(key)),
    /** @param {[string, any][]} entries */
    put: (entries) => write((table) => entries.forEach(([key, value]) => table.put(value, key))),
    /** @param {string} key */
    remove: (key) => write((table) => table.delete(key)),
    clear: () => write((table) => table.clear()),
  };
}

async function openTables([name, tables]) {
  const request = indexedDB.open(name, VERSION);
  request.onupgradeneeded = () => tables.forEach((table) => request.result.createObjectStore(table));
  const db = await settled(request);
  return tables.map((table) => [table, tableOf(db, table)]);
}

let opened = null;

/** @typedef {ReturnType<typeof tableOf>} Table */

/** @returns {Promise<Record<'images'|'packs'|'motions'|'sheets'|'absent', Table>>} */
export function openDatabase() {
  opened ??= Promise.all(Object.entries(DATABASES).map(openTables)).then((tables) => Object.fromEntries(tables.flat()));
  return opened;
}
