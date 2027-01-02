/**
 * 打开资料库。文件有几 MB，第一次用到的时候才读，读一次大家共用。
 */
import { withGameIds } from '../core/library/game-ids.js';
import { createLibrary } from '../core/library/library.js';
import { createSource } from '../core/library/source.js';

let opened = null;

/** @returns {Promise<{library: ReturnType<typeof createLibrary>, source: ReturnType<typeof createSource>}>} */
export function openLibrary() {
  opened ??= Promise.all([import('../data/wiki/characters.js'), import('../data/wiki/weapons.js'), import('../data/wiki/summons.js'), import('../data/game/ids.js')]).then(
    ([{ CHARACTERS }, { WEAPONS }, { SUMMONS }, { GAME_IDS }]) => {
      const library = createLibrary(withGameIds({ characters: CHARACTERS, weapons: WEAPONS, summons: SUMMONS }, GAME_IDS));
      return { library, source: createSource(library) };
    },
  );
  return opened;
}
