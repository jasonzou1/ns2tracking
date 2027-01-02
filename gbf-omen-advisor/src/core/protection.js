/**
 * 身上能挡伤害的状态：伤害无效、回避、减伤、单次伤害上限、援护。
 * 含义从状态的名字和说明里认（见 status-names.js）；认不出来的当作没有，宁可多算伤害。
 */
import { statusesOf } from './status-names.js';
import { digitizeKanji, findNumbers } from './text.js';

/**
 * @typedef {object} Protection
 * @property {'nullify'|'dodge'|'cut'|'cap'|'cover'} kind
 * @property {string} name
 * @property {number} [uses]     能挡几次，省略是这回合都有效。一次普攻里打几下都只算一次
 * @property {number|null} [element] 只对这个属性有效，null 是都有效
 * @property {number} [percent]  减伤百分之几
 * @property {number} [amount]   单次最多受到多少
 * @property {boolean} [coversAll] 援护时，打全体的也由他来挨
 */

const ELEMENTS = '火水土風光闇';
const ELEMENT_NUMBERS = { 火: 1, 水: 2, 土: 3, 風: 4, 风: 4, 光: 5, 闇: 6, 暗: 6 };
const ELEMENT = `(?:([${ELEMENTS}风暗])属性(?:の)?)?`;

const COVER = /かばう|代わりに受ける|援护|\bsubstitute\b|\bcover\b/i;
const COVERS_ALL = /全体/;
const DODGE = /完全回避|(?:全て|すべて)の?攻撃を回避|攻撃を\d*回?回避|完全闪避|回避所有|\b(?:dodge|evade)s? all/i;
const NULLIFY = /無敵|无敌|被?ダメージ(?:と弱体効果)?を?無効|(?:受到的)?伤害无效|\bunchallenged\b|\binvincib|\btakes? no (?:dmg|damage)/i;
const ONCE = /次に受ける|回数分|无敌|無敵|\bunchallenged\b/i;
/** 「無敵」有两种，名字和说明一模一样，只有编号不同：这个整回合都有效，挡一次就没的是 10281。 */
const LASTING_NULLIFY = '1028';
const CUT = new RegExp(`${ELEMENT}(?:被)?(?:ダメージ|伤害)(?:を)?(?:カット|減傷|减伤|軽減)?\\(?(\\d+)%\\)?(?:カット|軽減|减轻|减免)?`);
const IS_CUT = /カット|軽減|减伤|减轻|减免/;
const CAP = new RegExp(`${ELEMENT}(?:被)?(?:ダメージ|伤害)の?(?:最大値|上限|最大值)を?(\\d+)`);

const elementOf = (label) => ELEMENT_NUMBERS[label] ?? null;
/** 「(1回)」「3回被ダメージで解除」里的次数。回合数不算。 */
const usesIn = (text) => {
  const uses = /(\d+)\s*(?:回|次)/.exec(text)?.[1];
  return uses ? { uses: Number(uses) } : ONCE.test(text) ? { uses: 1 } : {};
};

function readOne(name, text) {
  const words = digitizeKanji(text).replace(/(\d),(?=\d{3})/g, '$1');
  if (DODGE.test(words)) return { kind: 'dodge', name, ...(/攻撃を(\d+)回回避|回避\(\d+回\)/.test(words) && usesIn(words)) };
  if (NULLIFY.test(words)) return { kind: 'nullify', name, ...usesIn(words) };
  const cap = CAP.exec(words);
  if (cap) return { kind: 'cap', name, element: elementOf(cap[1]), amount: findNumbers(cap[2])[0].value };
  const cut = IS_CUT.test(words) ? CUT.exec(words) : null;
  if (cut) return { kind: 'cut', name, element: elementOf(cut[1]), percent: Math.min(100, Number(cut[2])) };
  return COVER.test(words) ? { kind: 'cover', name, coversAll: COVERS_ALL.test(words) } : null;
}

/**
 * 名字里写得清楚就用名字，不然看说明；能挡几次、管不管全体，哪边写了用哪边的。
 * @param {{id?: string, name: string, detail: string}} status
 * @returns {Protection|null}
 */
export function readProtection({ id, name, detail }) {
  const label = name || detail.split('\n')[0];
  const [byName, byDetail] = [name, detail].map((text) => (text ? readOne(label, text) : null));
  const found = byName ?? byDetail;
  if (found?.kind === 'cover') return { ...found, coversAll: Boolean(byName?.coversAll || byDetail?.coversAll) };
  if (found?.kind === 'nullify' && id === LASTING_NULLIFY) return { kind: 'nullify', name: label };
  // 名字只写「完全回避」，说明里才有「回数分」。
  if (found?.kind === 'dodge' && !found.uses && ONCE.test(detail)) return { ...found, uses: 1 };
  return found;
}

const isFor = (element, attack) => element === null || element === undefined || element === attack;

/** 一个角色身上能挡伤害的状态。同样的减伤有两份，是两个来源给的，各占一项。 @param {import('./status-names.js').StatusNames} names @returns {Protection[]} */
export const protectionsOf = (member, names) =>
  statusesOf(member, names).flatMap((status) => {
    const found = readProtection(status);
    return found ? Array.from({ length: found.kind === 'cut' ? status.count : 1 }, () => found) : [];
  });

/** 对这个属性的攻击一共减伤百分之几：不同来源的加在一起，可能超过 100。 @param {Protection[]} protections */
export const cutAgainst = (protections, element) =>
  protections.filter((item) => item.kind === 'cut' && isFor(item.element, element)).reduce((sum, { percent }) => sum + percent, 0);

/**
 * 这些状态对某种攻击有多大用处。
 * @param {Protection[]} protections
 * @param {{element: number, ignoresCut?: boolean, sureHit?: boolean}} attack element 是攻击的属性编号，不知道是 0
 * @returns {{rate: number, cap: number, free: number}} 每一下剩几成伤害、最多受到多少、能白挡几次
 */
export function resist(protections, { element, ignoresCut = false, sureHit = false }) {
  const useful = protections.filter((item) => isFor(item.element, element));
  // 无视的是全属性减伤，单属性的照样有用。
  const cut = Math.min(100, cutAgainst(ignoresCut ? useful.filter((item) => item.element) : useful, element));
  const blocks = useful.filter(({ kind }) => kind === 'nullify' || (kind === 'dodge' && !sureHit));
  return {
    rate: 1 - cut / 100,
    cap: Math.min(Infinity, ...useful.filter(({ kind }) => kind === 'cap').map(({ amount }) => amount)),
    free: blocks.reduce((most, { uses = Infinity }) => Math.max(most, uses), 0),
  };
}
