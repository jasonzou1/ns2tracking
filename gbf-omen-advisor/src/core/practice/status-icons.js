/**
 * 状态表里的每一种，在游戏里用的是哪个图标。
 *
 * 图标的编号就是游戏里状态的编号，编号对应什么，是从战斗里的提示和技能详情学来的（见 status-names.js）。
 * 这里只靠名字认：「攻撃力DOWN(累積)」是「攻击下降」。没见过的、名字对不上的就没有图标，界面上照旧写字。
 */
import { normalizeText } from '../text.js';

const ELEMENTS = { 火: 'fire', 水: 'water', 土: 'earth', 風: 'wind', 光: 'light', 闇: 'dark' };
const ELEMENT = `([${Object.keys(ELEMENTS).join('')}])属性`;
const named = (...names) => new RegExp(`^(?:${names.join('|')})$`, 'i');

/** 名字要整个对上，「通常攻撃ダメージUP」不是「攻撃UP」。 @type {Record<string, RegExp>} */
const NAMES = {
  atkUp: named('攻撃力?UP'),
  stamina: named('渾身'),
  enmity: named('背水'),
  elementAtkUp: named(`${ELEMENT}攻撃力?UP`),
  daUp: named('(?:ダブルアタック|DA)(?:確率|率)UP'),
  taUp: named('(?:トリプルアタック|TA)(?:確率|率)UP'),
  multiUp: named('連続攻撃(?:確率|率)UP'),
  critUp: named('クリティカル(?:(?:確率|率)?UP)?'),
  echo: named('追撃', `(?:弱点属性|${ELEMENT})追撃`),
  capUp: named('ダメージ上限UP'),
  attackCapUp: named('通常攻撃の?ダメージ上限UP'),
  amplify: named('与ダメージUP'),
  attackAmplify: named('通常攻撃の?与ダメージUP'),
  skillAmplify: named('アビリティの?与ダメージUP'),
  caAmplify: named('奥義の?与ダメージUP'),
  supplement: named('与ダメージ上昇'),
  caDamageUp: named('奥義(?:ダメージ|性能)UP'),
  caCapUp: named('奥義(?:ダメージ)?上限UP'),
  chainDamageUp: named('(?:チェインバースト|チェイン)(?:ダメージ|性能)?UP'),
  chainCapUp: named('(?:チェインバースト|チェイン)(?:ダメージ)?上限UP'),
  skillDamageUp: named('アビリティ(?:ダメージ|性能)UP'),
  skillCapUp: named('アビリティ(?:ダメージ)?上限UP'),
  successUp: named('弱体(?:効果)?(?:成功|命中)率UP'),
  again: named('再攻撃', '[2二]回攻撃'),
  thrice: named('[3三]回攻撃'),
  flurry: named('乱撃'),
  drainUp: named('(?:HP)?吸収', 'ドレイン'),
  caReady: named('奥義(?:即時)?発動可能?'),
  chargeGainUp: named('奥義ゲージ上昇(?:量|率)UP'),
  chargeRegen: named('高揚'),

  defUp: named('防御力?UP'),
  cut: named('(?:全属性)?ダメージカット'),
  elementCut: named(`${ELEMENT}ダメージカット`),
  elementResist: named(`${ELEMENT}(?:被ダメージ軽減|耐性UP)`),
  mitigation: named('被ダメージ(?:軽減|減少)'),
  repel: named('リフレクト', '反射'),
  dodgeUp: named('回避(?:確率|率)?UP'),
  counter: named('カウンター', '反撃'),
  resistUp: named('弱体(?:効果)?耐性UP'),
  hpUp: named('(?:最大HP|HP上限)UP'),
  healingUp: named('回復(?:性能|量)UP'),
  healingCapUp: named('回復(?:量)?上限UP'),
  hostilityUp: named('敵対心UP'),
  hostilityDown: named('敵対心DOWN'),
  regen: named('再生'),
  revitalize: named('活性'),
  nullify: named('無敵', 'ダメージ無効'),
  dodge: named('完全回避'),
  mirror: named('幻影', 'ミラーイメージ'),
  shield: named('バリア'),
  endure: named('ガッツ', '不死身'),
  revive: named('(?:自動)?復活'),
  cover: named('かばう'),
  coverAll: named('かばう', '全体かばう'),
  immune: named('弱体(?:効果)?無効'),
  immuneAll: named('弱体(?:効果)?無効'),
  dispelGuard: named('ディスペルガード'),

  atkDown: named('攻撃力?DOWN'),
  defDown: named('防御力?DOWN'),
  elementAtkDown: named(`${ELEMENT}攻撃力?DOWN`),
  elementDefDown: named(`${ELEMENT}(?:防御力?|耐性)DOWN`),
  multiDown: named('連続攻撃(?:確率|率)DOWN'),
  daDown: named('(?:ダブルアタック|DA)(?:確率|率)DOWN'),
  taDown: named('(?:トリプルアタック|TA)(?:確率|率)DOWN'),
  specialDown: named('特殊技(?:ダメージ|性能)DOWN'),
  resistDown: named('弱体(?:効果)?耐性DOWN'),
  healingDown: named('回復(?:性能|量)DOWN'),
  chargeGainDown: named('奥義ゲージ上昇(?:量|率)DOWN'),
  takenUp: named('被ダメージ(?:UP|上昇)'),
  hpDown: named('(?:最大HP|HP上限)DOWN'),
  burn: named('灼熱'),
  poison: named('毒'),
  venom: named('猛毒'),
  decay: named('腐敗'),
  laceration: named('裂傷'),
  suffocation: named('窒息'),
  waterPrison: named('水牢'),
  doom: named('絶命'),
  corrosion: named('侵食'),
  toxicosis: named('劇毒'),
  glaciate: named('氷結'),
  thunderstruck: named('感電'),
  foxflame: named('狐火'),
  blind: named('暗闇'),
  charm: named('魅了'),
  confusion: named('混乱', '錯乱'),
  sleep: named('睡眠'),
  paralyze: named('麻痺'),
  petrify: named('石化'),
  icePrison: named('氷牢'),
  stun: named('気絶', 'スタン'),
  weaken: named('衰弱'),
  terror: named('恐怖'),
  fear: named('恐怖'),
  freeze: named('氷結'),
  noSkill: named('アビリティ封印'),
  noCa: named('奥義封印'),
  noSummon: named('召喚(?:封印|不可)'),
  noGuard: named('(?:ガード|防御)不可'),
  exhaustion: named('虚脱'),
  noHeal: named('強圧'),
  curse: named('呪い', '呪詛'),
  undead: named('アンデッド'),
  buffBlock: named('強化(?:効果)?無効'),
  slow: named('スロウ'),
  gravity: named('グラビティ'),
};

/** 名字一样、其实是两种的，看说明里有没有写这个。 */
const DETAILS = { glaciate: /Lv/i, freeze: /^(?!.*Lv)/is, coverAll: /全体/, cover: /^(?!.*全体)/s };

/** 名字后面的次数、幅度：「(累積)」「(70%)」。 */
const ASIDES = /\([^)]*\)|\s/g;
/** 有的只见过说明，没见过名字：「水属性攻撃力が減少した状態」就是「水属性攻撃力DOWN」。 */
const CHANGED = /^(.+?)が(上昇|減少)した状態/;
const CHANCES = [[/^2回攻撃の発生確率$/, 'ダブルアタック確率'], [/^3回攻撃の発生確率$/, 'トリプルアタック確率']];

function plainName({ name = '', detail = '' }) {
  if (name) return normalizeText(name).replace(ASIDES, '');
  const [, what, change] = CHANGED.exec(normalizeText(detail)) ?? [];
  return what ? `${CHANCES.find(([words]) => words.test(what))?.[1] ?? what}${change === '上昇' ? 'UP' : 'DOWN'}` : '';
}

export const iconKey = (status, element) => [status, element].filter(Boolean).join(' ');

/** 编号短的是最普通的那种，后面带下划线的是某一级、某个幅度。 */
const plainFirst = (a, b) => a.length - b.length || (a < b ? -1 : 1);

/**
 * @param {import('../status-names.js').StatusNames} names 见过的状态
 * @returns {Map<string, string[]>} 状态和属性（见 iconKey）→ 可能的图标编号，最普通的排前面
 */
export function statusIconsIn(names) {
  const icons = new Map();
  for (const [id, known] of Object.entries(names)) {
    const plain = plainName(known);
    if (!plain) continue;
    for (const [status, words] of Object.entries(NAMES)) {
      const match = words.exec(plain);
      if (!match || (DETAILS[status] && !DETAILS[status].test(known.detail ?? ''))) continue;
      const element = status.startsWith('element') ? ELEMENTS[match[1]] : '';
      const key = iconKey(status, element);
      icons.set(key, [...(icons.get(key) ?? []), id]);
    }
  }
  for (const ids of icons.values()) ids.sort(plainFirst);
  return icons;
}
