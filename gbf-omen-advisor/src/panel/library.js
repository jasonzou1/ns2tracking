/**
 * 打开资料库。文件有几 MB，第一次用到的时候才读，读一次大家共用。
 */
import { createLibrary } from '../core/library/library.js';
import { createSource } from '../core/library/source.js';

let opened = null;

/** @returns {Promise<{library: ReturnType<typeof createLibrary>, source: ReturnType<typeof createSource>}>} */
export function openLibrary() {
  opened ??= Promise.all([import('../data/wiki/characters.js'), import('../data/wiki/weapons.js'), import('../data/wiki/summons.js')]).then(([{ CHARACTERS }, { WEAPONS }, { SUMMONS }]) => {
    const library = createLibrary({ characters: CHARACTERS, weapons: WEAPONS, summons: SUMMONS });
    return { library, source: createSource(library) };
  });
  return opened;
}
