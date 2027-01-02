/**
 * 游戏的图片服务器上有哪些战斗动画，谁用哪一个。
 *
 * 大多数照编号找就行（见 files.js），这里补上照编号找不到的：和别人共用的普攻特效、借别人的奥义、
 * 主角的职业和武器。表在 data/game/motions.js，由 tools/build-files.mjs 生成。
 */
import { BORROWED, JOBS, LEADERS, NUMBERED, SHARED } from '../../data/game/motions.js';
import { createFiles } from './files.js';

const NONE = '-';
/** 召唤的两段：先放召唤石自己的，再放打中敌人的。 */
const [CALL, HIT] = [/_attack$/, '_damage'];
/** 武器编号的第五个数字是种类。 */
const WEAPON_KINDS = ['sw', 'kn', 'sp', 'ax', 'wa', 'gu', 'me', 'bw', 'mc', 'kt'];
/** 主角的图：职业、武器、性别、配色。 */
const LEADER_IMAGE = /^(\d{6})_([a-z]{2})_([01])_(\d\d)/;
const LEADER_LOOK = /^([a-z][a-z\d]{2})_([a-z]{2})_([01])_(\d\d)/;

const linesOf = (table) => table.trim().split('\n').map((line) => line.split(' '));
const unique = (list) => [...new Set(list)];

/** @returns {Generator<{id: string, kind: string, rests: string[]}>} 一个编号的一种动画 */
function* numbered() {
  const kinds = new Set(['npc', 'nsp', 'phit', 'sp', 'ab_all', 'ab', 'summon', 'enemy', 'ehit', 'esp', 'raid_appear']);
  for (const [id, ...words] of linesOf(NUMBERED)) {
    let row = null;
    for (const word of words) {
      if (kinds.has(word)) {
        if (row) yield row;
        row = { id, kind: word, rests: [] };
      } else row.rests.push(word);
    }
    yield row;
  }
}

function build() {
  const shared = linesOf(SHARED).flat();
  const names = new Set(shared);
  /** 种类 → 有哪些编号 @type {Map<string, string[]>} */
  const ids = new Map();
  /** 编号 → 它的全部动画 @type {Map<string, string[]>} */
  const byId = new Map();
  const pushTo = (map, key, ...values) => (map.has(key) ? map.get(key).push(...values) : map.set(key, values));
  for (const { id, kind, rests } of numbered()) {
    const own = rests.map((rest) => (rest === NONE ? `${kind}_${id}` : `${kind}_${id}_${rest}`));
    // 召唤分两段，表里只写了前一段。
    if (kind === 'summon') own.push(...own.filter((name) => CALL.test(name)).map((name) => name.replace(CALL, HIT)));
    pushTo(ids, kind, id);
    pushTo(byId, id, ...own);
    for (const name of own) names.add(name);
  }
  const leaders = linesOf(LEADERS).flatMap(([head, ...looks]) => looks.map((look) => `${head}_${look}`));
  for (const name of leaders) names.add(name);
  const files = createFiles(names);
  const borrowed = new Map(linesOf(BORROWED).map(([key, ...rest]) => [key, rest.map((name) => (name === NONE || name === undefined ? '' : name))]));

  /** 主角：同一个职业、同一个性别的动画。拿的武器不一样，动作也不一样，所以先找拿这种武器的。 */
  function dressLeader(clues) {
    const { images, looks = [], hits = [], weapon = '' } = clues;
    const [, job, held, gender, color] = images.map((image) => LEADER_IMAGE.exec(image)).find(Boolean) ?? [];
    const seen = LEADER_LOOK.exec(looks[0] ?? '') ?? (Object.hasOwn(JOBS, job ?? '') ? ['', JOBS[job], held, gender, color] : null);
    if (!seen) return clues;
    const [, code, own, sex, paint] = seen;
    const kind = WEAPON_KINDS[Number(weapon[4])] ?? own;
    // 拿这种武器的动画表里不一定有，写在最前面，服务器上有没有要过才知道。
    const wanted = unique([`${code}_${kind}_${sex}_${paint}`, ...looks, `${code}_${own}_${sex}_${paint}`, ...leaders.filter((name) => name.startsWith(`${code}_`) && LEADER_LOOK.exec(name)[3] === sex)]);
    if (!weapon) return { ...clues, looks: wanted };
    const armed = { images: [`${weapon}_01`], looks: wanted, weapon };
    const [hit, charge] = borrowed.get(`${weapon}_${sex}`) ?? [];
    return {
      ...clues,
      looks: wanted,
      hits: unique([hit || (files.hit(armed)[0] ?? `phit_${kind}_0001`), ...hits]),
      charges: [charge || (files.charge(armed)[0] ?? `sp_${kind}_01210001`)],
    };
  }

  function dress(clues) {
    const { images, looks = [], hits = [] } = clues;
    // 有几套皮肤用的是另一套的动画。
    const [, , elsewhere] = images.map((image) => borrowed.get(`npc_${/\d+/.exec(image)}_01`)).find((row) => row?.[2]) ?? [];
    const look = files.character({ images, looks })[0] ?? elsewhere;
    const [hit, charge] = borrowed.get(look) ?? [];
    return { ...clues, looks: look ? unique([...looks, look]) : looks, hits: hit ? unique([...hits, hit]) : hits, charges: charge ? [charge] : [] };
  }

  return {
    /** 全部动画。 */
    names,
    files,
    /** @param {string} kind 动画的种类，例如 `npc` @returns {string[]} 编号，旧的在前 */
    idsOf: (kind) => ids.get(kind) ?? [],
    /** 一个编号的全部动画。 @param {string} id @returns {string[]} */
    motionsOf: (id) => byId.get(id) ?? [],
    /** 主角的动画。 */
    leaders,
    /** 几个人共用的普攻特效和奥义。 */
    shared,
    /** 一个角色有哪几张立绘，旧的在前：`3040036000_01`、`3040036000_02`…… @param {string} id */
    artsOf: (id) => unique(files.character({ images: [id] }).map((name) => /^npc_(\d+_\d\d)/.exec(name)?.[1]).filter(Boolean)).sort(),
    /**
     * 知道是谁之后，补上照编号找不到的文件。
     * @param {import('./files.js').Clues} clues 队员的
     * @returns {import('./files.js').Clues}
     */
    complete: (clues) => (clues.images.some((image) => LEADER_IMAGE.test(image)) ? dressLeader(clues) : dress(clues)),
  };
}

/** @typedef {ReturnType<typeof build>} Catalog */

let opened = null;
/** 表有两百多 KB，用到的时候才整理，整理一次一直用。 @returns {Catalog} */
export const openCatalog = () => (opened ??= build());
