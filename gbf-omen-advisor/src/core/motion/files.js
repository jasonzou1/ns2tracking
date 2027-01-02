/**
 * 谁用哪个动画文件。
 *
 * 文件名是「种类_编号_其余」：`npc_3040036000_02` 是人物，编号后面是第几张立绘；`nsp_3040036000_02_s2`
 * 是这个人的奥义，`_s2`、`_s3` 是盖满画面的，没写的只画在敌人身上。主角的人物动画按职业起名，
 * 从立绘看不出来，要看实战数据里写着哪个；主角的奥义跟着主手武器走。
 */
const FILE = /^(ab_all|raid_appear|[a-z]+)_(\d{7,10})(?:_(\w+))?$/;
/** 编号、第几张立绘；再后面的（例如皮肤、二选一的样子）动画文件里没有。 */
const PICTURE = /^(?:skin\/)?(\d{7,10})(?:_(\d\d?)(?!\d))?/;
/** 编号后面的部分：第几张立绘（或者古兰、姬塔），再后面是哪个版本。 */
const REST = /^(\d\d?(?!\d))?_?(.*)$/;
const LEADER_MOTION = /^[a-z][a-z\d]{2}_[a-z]{2}_([01])_/;

/** 同一招有几个版本时先用哪个。 */
const FULL_SCREEN = ['s2', 's3'];
const CHARGES = [...FULL_SCREEN, ''];
/** 连着打很多下时，每一下另有一个文件，平时不用。 */
const SINGLE_HIT = /(?:^|_)hit\d+$/;

/**
 * @typedef {object} Clues 知道些什么
 * @property {string[]} images    立绘的编号，最可能的在前面
 * @property {string[]} [looks]   已经知道是哪个文件的：人物，最合适的在前面。实战里见过，或者 catalog.js 的表里写着
 * @property {string[]} [hits]    普攻特效
 * @property {string[]} [charges] 奥义
 * @property {string} [weapon]    主角的主手武器
 */

const numbered = (number) => String(number + 1).padStart(2, '0');

/** 盖满画面的，要从左上角开始画，不跟着谁走。以前的召唤石只有编号，画在敌人身上。 @param {string} name */
export const isFullScreen = (name) => /^(?:ab_all|summon_\d+|raid_appear|burst)_/.test(name) || /^n?sp_\d+_\w+?_s[23](?:_|$)/.test(name);

/** 主角是古兰（0）还是姬塔（1），不是主角就没有。 @param {Clues} clues */
export const genderOf = ({ looks = [] }) => looks.map((name) => LEADER_MOTION.exec(name)?.[1]).find(Boolean);

/** @param {Iterable<string>} names 有哪些动画：本机的，或者服务器上的 */
export function createFiles(names) {
  const all = new Set(names);
  /** 「种类_编号」→ 编号后面的部分 @type {Map<string, string[]>} */
  const book = new Map();
  for (const name of all) {
    const [, kind, id, rest = ''] = FILE.exec(name) ?? [];
    if (!kind) continue;
    const key = `${kind}_${id}`;
    if (!book.has(key)) book.set(key, []);
    book.get(key).push(rest);
  }
  const known = (...wanted) => wanted.filter((name) => all.has(name));
  const unique = (list) => [...new Set(list)];

  /** 离想要的那张立绘有多远：一样的最好；没有就用前面最近的（没写第几张的是第一张），再没有才用后面的。 */
  const farFrom = (art, own) => {
    if (art === '') return 0;
    const [wanted, given] = [Number(art), own === '' ? 1 : Number(own)];
    return given <= wanted ? wanted - given : 100 + given - wanted;
  };
  /**
   * 这些编号的某一种文件。立绘一样的在前面，其次是版本，再其次是更新的立绘。
   * @param {string} kind @param {string[]} images @param {string[]} [styles] 先用哪些版本
   */
  function find(kind, images, styles = ['']) {
    return unique(
      images.flatMap((image) => {
        const [, id, art = ''] = PICTURE.exec(image) ?? [];
        const rank = (rest) => {
          const [, own = '', style] = REST.exec(rest);
          const at = styles.indexOf(style);
          return [farFrom(art, own), at < 0 ? styles.length : at];
        };
        return [...(book.get(`${kind}_${id}`) ?? [])]
          .map((rest) => ({ rest, order: rank(rest) }))
          .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || (a.rest < b.rest ? 1 : -1))
          .map(({ rest }) => [kind, id, rest].filter(Boolean).join('_'));
      }),
    );
  }
  /** 只要第几招的。 */
  const findNumber = (kind, images, number) => find(kind, images).filter((name) => FILE.exec(name)[3]?.startsWith(numbered(number)) && !SINGLE_HIT.test(name));

  return {
    get isEmpty() {
      return all.size === 0;
    },
    /** 下面每一种都可能有好几个，能用的第一个就是。 @param {Clues} clues */
    character: ({ images, looks = [] }) => unique([...known(...looks), ...find('npc', images)]),
    /** @param {Clues} clues */
    boss: ({ images }) => find('enemy', images),
    /** 普攻打中时的特效。 @param {Clues} clues */
    hit: ({ images, hits = [] }) => unique([...known(...hits), ...find('phit', images), ...find('ehit', images)]),
    /** 奥义。 @param {Clues} clues */
    charge(clues) {
      const { images, weapon, charges = [] } = clues;
      const gender = genderOf(clues);
      const own = gender ? (weapon ? find('sp', [`${weapon}_${gender}`], CHARGES) : []) : find('nsp', images, CHARGES);
      return unique([...known(...charges), ...own]);
    },
    /** 第几个技能的特效。 @param {Clues} clues @param {number} number 从 0 数 */
    skill: ({ images }, number) => unique([...findNumber('ab_all', images, number), ...findNumber('ab', images, number)]),
    /** 敌人的第几个特殊技。 @param {Clues} clues @param {number} number 从 0 数 */
    special: ({ images }, number) => findNumber('esp', images, number),
    /** 敌人的全部特殊技。 @param {Clues} clues */
    specials: ({ images }) => find('esp', images).filter((name) => !SINGLE_HIT.test(name)),
    /** 召唤先放 `_attack`，再放 `_damage`；以前的召唤石只有一个文件。 @param {Clues} clues @returns {string[][]} 每一组依次放 */
    call: ({ images }) =>
      find('summon', images, ['attack', ''])
        .filter((name) => !name.endsWith('_damage'))
        .map((name) => [name, ...known(name.replace(/_attack$/, '_damage')).filter((next) => next !== name)]),
  };
}
