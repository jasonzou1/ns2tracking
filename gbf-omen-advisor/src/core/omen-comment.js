/**
 * 读游戏自己写的预兆说明。说明的写法是固定的三行：
 *   次の行動で○○が発動する状態
 *   効果：4キャラに火属性99,999ダメージ(…)/奥義ゲージDOWN/虚脱効果
 *   解除条件：あと30回攻撃を命中させる
 * 「効果」一行写着打几个人、多少倍，比攻略准，难度变了也对得上。
 */
import { fixedRandom, fixedSingle, fixedToAll, currentHpToAll, gains, maxHpSingle, maxHpToAll, random, single, toAll, wipe } from '../data/notation.js';
import { kindsIn } from './buff-kinds.js';
import { digitizeKanji, normalizeText } from './text.js';

const EFFECTS = /(?:^|\n)\s*(?:効果|效果|Effects?)\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:解除条件|解除方法|Conditions?|(?:To )?cancel)[^\n]*[:：]|$)/i;

/** 只留「効果」那一行；没有按固定写法写的，原样返回。 */
export function effectsIn(comment) {
  const text = normalizeText(comment);
  return EFFECTS.exec(text)?.[1].trim() ?? text;
}

const ELEMENT_NUMBERS = { 火: 1, 水: 2, 土: 3, 風: 4, 光: 5, 闇: 6, 無: 0 };
/** 「被ダメージUP」「ダメージカット」说的不是打人。 */
const DAMAGE = /(?<![被与])ダメージ(?!カット|上限|軽減|UP|DOWN|アップ|増加|を受け)/;
const WIPE = /(?:全体|全員)[^/]*(?:即死|戦闘不能)|全滅/;

/** 「4キャラに」「全体に」「ランダムに15回」。 */
function aimOf(clause) {
  const people = Number(/(\d+)\s*(?:キャラ|人)/.exec(clause)?.[1] ?? 0);
  const hits = Number(/(\d+)\s*(?:回|ヒット)/.exec(clause)?.[1] ?? 0);
  if (/ランダム/.test(clause) && hits > 0) return { kind: 'random', hits };
  if (people > 0) return { kind: 'single', people };
  if (/単体|(?:1|単)キャラ/.test(clause)) return { kind: 'single', people: 1 };
  return { kind: 'all' };
}

/** 一句「…ダメージ」是多少伤害，没写数字的返回 null。 */
function readDamage(clause) {
  const words = digitizeKanji(clause).replace(/(\d),(?=\d{3})/g, '$1');
  if (!DAMAGE.test(words)) return null;
  const aim = aimOf(words);
  const times = /([\d.]+)\s*倍/.exec(words)?.[1];
  const maxHp = /最大HP(?:の)?\s*(\d+)%/i.exec(words)?.[1];
  const currentHp = /(?:現在|残り|現)HP(?:の)?\s*(\d+)%/i.exec(words)?.[1];
  const amount = /(\d{3,})(?:の)?(?:固定)?ダメージ/.exec(words)?.[1];
  const element = ELEMENT_NUMBERS[/([火水土風光闇無])属性/.exec(words)?.[1]];

  const hurt = (() => {
    if (times) return { all: () => toAll(Number(times)), random: () => random(aim.hits, Number(times)), single: () => single(Number(times), aim.people) }[aim.kind]();
    if (maxHp) return aim.kind === 'all' ? maxHpToAll(Number(maxHp)) : maxHpSingle(Number(maxHp), aim.people ?? 1);
    if (currentHp) return currentHpToAll(Number(currentHp));
    if (amount) return { all: () => fixedToAll(Number(amount)), random: () => fixedRandom(aim.hits, Number(amount)), single: () => fixedSingle(Number(amount), aim.people) }[aim.kind]();
    return null;
  })();
  return hurt && { ...hurt, ...(element !== undefined && { element }) };
}

/**
 * @param {string} comment 游戏给的说明原文
 * @returns {{hurt: object[], isComplete: boolean}} hurt 的写法见 notation.js；
 *   isComplete 表示写了伤害的每一句都读出了数字，或者压根没有伤害
 */
export function readOmenComment(comment) {
  const text = normalizeText(comment);
  const effects = EFFECTS.exec(text)?.[1];
  if (!effects) return { hurt: [], isComplete: false };
  const clauses = effects.split(/[/\n]/);
  if (clauses.some((clause) => WIPE.test(clause))) return { hurt: [wipe], isComplete: true };
  const damages = clauses.filter((clause) => DAMAGE.test(clause)).map(readDamage);
  return { hurt: damages.filter(Boolean), isComplete: damages.length > 0 && damages.every(Boolean) };
}

const FOR_ITSELF = /(?:自身|自分)に/;
/** 和攻略里的叫法一样。 */
const COVER_LABELS = { nullify: '无敌', dodge: '完全回避', mirror: '幻影' };

/**
 * 发动后敌人自己会得到的无敌、回避之类：「自身に幻影効果(4ターン)」。
 * @param {string} comment
 * @returns {ReturnType<typeof gains>|null}
 */
export function coverIn(comment) {
  for (const clause of effectsIn(comment).split(/[/\n]/)) {
    const kind = FOR_ITSELF.test(clause) && kindsIn(clause).find((word) => Object.hasOwn(COVER_LABELS, word));
    if (kind) return gains(COVER_LABELS[kind], Number(/(\d+)\s*(?:ターン|回合)/.exec(digitizeKanji(clause))?.[1] ?? 0) || null);
  }
  return null;
}
