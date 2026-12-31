/**
 * 高难 Boss 的防御值，键是策略库里的 id。防御值越高，同样的攻击力打出的伤害越低；训练木人是 10。
 * 游戏里不显示这个数，都是玩家实测的，没有数据的 Boss 就不写。来源见 README。
 */

/** @type {Record<string, {value: number, note?: string}>} */
export const BOSS_DEFENSE = {
  // 九柱神
  atum: { value: 15 },
  tefnut: { value: 15 },
  bennu: { value: 15 },
  ra: { value: 15 },
  horus: { value: 15 },
  osiris: { value: 15 },
  // 六龙
  wilnas: { value: 18 },
  wamdus: { value: 18 },
  galleon: { value: 18 },
  ewiyar: { value: 18 },
  'lu-woh': { value: 20 },
  fediel: { value: 10, note: 'HP 40% 以下是 12' },
  // 列万斯等
  belial: { value: 20, note: 'HP 5% 以下大约是 50' },
  beelzebub: { value: 25, note: '另一份资料是 20' },
  diaspora: { value: 20, note: '变形后是 30' },
  mugen: { value: 20, note: '变形后是 10，另外还有常驻的防御强化' },
  siegfried: { value: 20, note: '另外还有常驻的防御强化' },
  seofon: { value: 40 },
  'super-ultimate-bahamut': {
    value: 45,
    note: '两份资料对不上：一份实测 45（土属性的意志还在时是 10），另一份写的是 18 再加防御强化，这里用前者',
  },
  // 方阵 III
  'colossus-ira': { value: 12 },
  'leviathan-mare': { value: 12 },
  'yggdrasil-arbos': { value: 12 },
  'tiamat-aura': { value: 12 },
  'luminiera-credo': { value: 12 },
  'celeste-ater': { value: 12 },
};

/** 查不到的时候先按这个数算，大多数高难 Boss 在 15～25 之间。 */
export const DEFAULT_DEFENSE = 20;
