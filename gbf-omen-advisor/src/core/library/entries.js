/**
 * 把 wiki 导出的表格整理成资料库的条目：一行一个角色、武器或召唤石。
 * 效果保留英文原文，用到时再由 read-effects.js 读懂；这里只挑出要用的列、统一写法、修掉明显的错误。
 */
import { REAL_ELEMENTS } from '../elements.js';
import { readSkillRows } from './skill-rows.js';

/**
 * @typedef {object} LibrarySkill
 * @property {string} name
 * @property {string} text      英文效果
 * @property {string} [recast]  「7 turns (Lvl 55: 6 turns)」这样的原文
 * @property {string} [lasts]   持续多久，效果里没写时参考
 * @property {string} [learned] 什么时候学会
 *
 * @typedef {object} LibraryCharacter
 * @property {string} id       wiki 的页面名，不会重复
 * @property {string} name     英文名，不同版本写在括号里
 * @property {string} element
 * @property {string} style    attack、defense、balance、special、heal
 * @property {string[]} kinds  擅长的武器
 * @property {string} race
 * @property {number} stars    最多上限解放到几星
 * @property {number} hp
 * @property {number} attack
 * @property {number|null} da  基础连击率，表格里没写时是 null
 * @property {number|null} ta
 * @property {{name: string, text: string}} ca
 * @property {LibrarySkill[]} skills
 * @property {LibrarySkill[]} passives
 * @property {string} [gameId] 游戏里的编号
 *
 * @typedef {object} LibraryWeapon
 * @property {string} id
 * @property {string} name
 * @property {string} element
 * @property {string} kind
 * @property {number} hp
 * @property {number} attack
 * @property {number} skillLevel 练满时的技能等级
 * @property {{name: string, text: string}|null} ca
 * @property {{name: string, text: string}[]} skills
 * @property {string} [gameId]
 *
 * @typedef {object} LibrarySummon
 * @property {string} id
 * @property {string} name
 * @property {string} element
 * @property {number} hp
 * @property {number} attack
 * @property {string} aura
 * @property {string} call
 * @property {string} [gameId]
 */

/** 武器种类：英文 → 内部的名字，wiki 有两种叫法。 */
const WEAPON_KINDS = {
  sabre: 'sword', sword: 'sword', dagger: 'dagger', spear: 'spear', axe: 'axe', staff: 'staff',
  gun: 'gun', melee: 'melee', fist: 'melee', bow: 'bow', harp: 'harp', katana: 'katana',
};
const STYLES = { attack: 'attack', defense: 'defense', balance: 'balance', balanced: 'balance', special: 'special', heal: 'heal' };

/** 满级的 HP 不会超过这么多；超过的是把脚注的编号也抄进来了，例如 1700[4] 变成 17004。 */
const MOST_HP = { characters: 4000, weapons: 1000, summons: 3000 };

const clean = (text) => String(text ?? '').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
const wholeOf = (value) => (/^\d+$/.test(String(value ?? '').trim()) ? Number(value) : 0);
const percentIn = (text, name) => {
  const found = new RegExp(`(\\d+)% ${name}`).exec(text ?? '')?.[1];
  return found === undefined ? null : Number(found);
};
const pageOf = ({ url, name }) => {
  const page = /\/([^/]+)$/.exec(url ?? '')?.[1];
  return page ? decodeURIComponent(page) : name.replaceAll(' ', '_');
};
/** 去掉没有内容的项目，资料文件小一些。 */
const compact = (entry) => Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined && value !== ''));

function basics(row, details, kind, problems) {
  const element = clean(row.element).toLowerCase();
  if (!REAL_ELEMENTS.includes(element) && element !== 'any') problems.push(`${row.name}：不认识的属性「${row.element}」`);
  let hp = wholeOf(details.max_hp) || wholeOf(row.hp_flb) || wholeOf(row.hp_mlb) || wholeOf(row.hp_min);
  const attack = wholeOf(details.max_atk) || wholeOf(row.atk_flb) || wholeOf(row.atk_mlb) || wholeOf(row.atk_min);
  if (hp > MOST_HP[kind]) {
    problems.push(`${row.name}：HP ${hp} 太高，像是把脚注的编号也抄进来了，改成 ${Math.floor(hp / 10)}`);
    hp = Math.floor(hp / 10);
  }
  if (hp === 0 || attack === 0) problems.push(`${row.name}：没有 HP 或攻击力`);
  return { id: pageOf(row), name: clean(row.name), element, hp, attack, gameId: clean(row.gbf_id) || clean(details.char_id) || undefined };
}

const skillOf = ({ name, effect, cooldown, duration, obtained }) => compact({
  name: clean(name),
  recast: clean(cooldown),
  lasts: clean(duration),
  learned: clean(obtained),
  text: clean(effect),
});

/** @param {Record<string, string>} row @param {string[]} problems @returns {LibraryCharacter} */
function toCharacter(row, problems) {
  const details = JSON.parse(row.details_json);
  const { ougi = {} } = details;
  const kinds = clean(row.weapon).split(/\s*[/,]\s*/).filter(Boolean).map((kind) => WEAPON_KINDS[kind.toLowerCase()]);
  if (kinds.length === 0 || kinds.includes(undefined)) problems.push(`${row.name}：不认识的武器种类「${row.weapon}」`);
  return compact({
    ...basics(row, details, 'characters', problems),
    style: STYLES[clean(row.style).toLowerCase()],
    race: clean(row.race),
    kinds,
    stars: wholeOf(row.stars_max),
    da: percentIn(details.base_da_ta, 'DA'),
    ta: percentIn(details.base_da_ta, 'TA'),
    // 少数角色把 5★ 之后的奥义写在另一格。
    ca: { name: clean(ougi.name), text: [ougi.effect, details.ougi_5star?.effect && `After 5★: ${details.ougi_5star.effect}`].filter(Boolean).map(clean).join(' ') },
    skills: (details.skills ?? []).map(skillOf),
    passives: (details.support_skills ?? []).map(skillOf),
  });
}

/** 说明里最高提到几级，决定技能能练到几级。 */
const levelIn = (text) => Math.max(0, ...[...text.matchAll(/\blevel (\d{3})\b/gi)].map(([, level]) => Number(level)));
/**
 * 武器练满时的技能等级：150 级的武器是 15，200 级的是 20，250 级的是 25。
 * 表格没写突破到几星，按有没有四星的数值、说明里提到的武器等级推断。
 */
function skillLevelOf(row, skills) {
  const text = skills.map(({ text: each }) => each).join(' ');
  const level = levelIn(text);
  if (level >= 240) return 25;
  if (level > 150 || /\bgauph key/i.test(text)) return 20;
  return level > 100 || wholeOf(row.atk_flb) ? 15 : 10;
}

/** @returns {LibraryWeapon} */
function toWeapon(row, problems) {
  const details = JSON.parse(row.details_json);
  const kind = WEAPON_KINDS[clean(row.kind).toLowerCase()];
  if (!kind) problems.push(`${row.name}：不认识的武器种类「${row.kind}」`);
  const { charge_attack: ca } = details;
  const skills = (details.skills ?? []).map(skillOf);
  return compact({
    ...basics(row, details, 'weapons', problems),
    kind,
    skillLevel: skillLevelOf(row, skills),
    ca: ca?.effect ? { name: clean(ca.name), text: clean(ca.effect) } : null,
    skills,
  });
}

/** @returns {LibrarySummon} */
function toSummon(row, problems) {
  return compact({ ...basics(row, JSON.parse(row.details_json), 'summons', problems), aura: clean(row.aura_text), call: clean(row.call_text) });
}

/** 各种表格独有的列，靠它认出这是哪一种。 */
const KINDS = {
  characters: { column: 'style', read: toCharacter },
  weapons: { column: 'kind', read: toWeapon },
  summons: { column: 'call_text', read: toSummon },
};

/**
 * @param {Record<string, string>[]} rows 见 csv.js
 * @returns {{kind: 'characters'|'weapons'|'summons'|'skills'|null, entries: object[], problems: string[]}}
 *   skills 是武器技能的效果量表；认不出是哪种表格时 kind 是 null
 */
export function readRows(rows) {
  if (rows[0] && 'skill_level' in rows[0]) return { kind: 'skills', ...readSkillRows(rows) };
  const found = Object.entries(KINDS).find(([, { column }]) => rows[0] && column in rows[0]);
  if (!found) return { kind: null, entries: [], problems: ['看不出这是角色、武器、召唤石还是武器技能效果量的表格'] };
  const [kind, { read }] = found;
  const problems = [];
  const entries = rows.flatMap((row) => {
    try {
      return [read(row, problems)];
    } catch (error) {
      problems.push(`${row.name ?? '没有名字的一行'}：读不出来（${error.message}）`);
      return [];
    }
  });
  const seen = new Set();
  for (const { id, name } of entries) {
    if (seen.has(id)) problems.push(`${name}：和前面的条目重复（${id}）`);
    seen.add(id);
  }
  return { kind, entries, problems };
}
