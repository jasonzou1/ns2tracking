/**
 * 把队友的动静写成看得懂的话。
 */
import { formatCount } from '../labels.js';

/** 一次列太多名字看不过来。 */
const MAX_NAMES = 3;

/** 名单里没有名字的：在我们打开页面之后才来、又没听到他进来的。 @param {import('./live.js').Member[]} members @returns {(id: string) => string} */
export function namesOf(members) {
  const known = new Map(members.map(({ id, name }) => [id, name]));
  return (id) => known.get(id) || `没见过名字的人（${id.slice(-4)}）`;
}

/** 「甲、乙、丙等 5 人」，一段一段的；每个人怎么写由 `write` 决定。 @template T @param {string[]} ids @param {(id: string) => T} write @returns {(T|string)[]} */
export function listPeople(ids, write) {
  const names = ids.slice(0, MAX_NAMES).flatMap((id, i) => (i > 0 ? ['、', write(id)] : [write(id)]));
  return ids.length > MAX_NAMES ? [...names, `等 ${ids.length} 人`] : names;
}

/** 写到一位小数，和最上面那条一样；看不出变了时再多写一位。 @param {[number, number]} hp 从百分之几到百分之几 */
export function describeDrop(hp) {
  const write = (digits) => hp.map((value) => Math.ceil(value * 10 ** digits - 1e-9) / 10 ** digits);
  const [from, to] = write(1)[0] === write(1)[1] ? write(2) : write(1);
  return `${from}% → ${to}%`;
}

/**
 * @typedef {{text: string, statuses?: import('./live.js').Status[]}} Phrase statuses 写在文字后面
 * @param {import('./live.js').Deed} deed
 * @param {boolean} [isShort] 只有一行的地方：贡献涨了多少已经说明打了多少，就不写 HP
 * @returns {Phrase[]} 是谁做的不写在里面
 */
export function describeDeed(deed, isShort = false) {
  const { kind, hp, points, times, debuffs, buffs, lost, locals, text } = deed;
  switch (kind) {
    case 'join':
      return [{ text: `进来了，Boss 剩 ${Math.ceil(hp[1])}%` }];
    case 'gauge':
      return [{ text: [points > 0 ? `特殊计量 +${formatCount(points)}` : '特殊计量变了', text && `现在 ${formatCount(Number(text))}`].filter(Boolean).join('，') }];
    case 'chat':
      return [{ text: `「${text}」` }];
    case 'over':
      return [{ text: deed.by.length > 0 ? '打完了最后一下' : '打完了' }];
    default:
      // 只有一行的地方会截断，所以最想知道的在前。
      return [
        debuffs.length > 0 && { text: '上了', statuses: debuffs },
        locals.length > 0 && { text: '上了只对自己有效的', statuses: locals },
        buffs.length > 0 && { text: 'Boss 多了', statuses: buffs },
        lost.length > 0 && { text: 'Boss 没了', statuses: lost },
        points > 0 && { text: `贡献 +${formatCount(points)}${times > 1 ? `（${times} 次）` : ''}` },
        hp && !(isShort && points > 0) && { text: `HP ${describeDrop(hp)}` },
      ].filter(Boolean);
  }
}

/** 写成一句话，状态只写名字。 @param {Phrase[]} phrases */
export const joinPhrases = (phrases) => phrases.map(({ text, statuses = [] }) => [text, statuses.map(({ id, name }) => name || `编号 ${id}`).join('、')].filter(Boolean).join(' ')).join('，');

/** 看动静时可以只看一种。 @type {Record<string, {label: string, has: (deed: import('./live.js').Deed) => boolean}>} */
export const FEED_KINDS = {
  all: { label: '全部', has: () => true },
  status: { label: '状态', has: ({ kind, debuffs, buffs, lost, locals }) => kind === 'hit' && [debuffs, buffs, lost, locals].some((list) => list.length > 0) },
  talk: { label: '进出、聊天', has: ({ kind }) => kind !== 'hit' },
};

/** 队友的动静，只有自己的不列。 @param {import('./live.js').Live} live */
export const othersFeed = ({ feed, me }) => feed.filter(({ by }) => by.length !== 1 || by[0] !== me);
