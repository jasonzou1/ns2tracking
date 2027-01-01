/** wiki 资料库：读表格、整理条目，以及扩展自带的数据文件。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { readCsv } from '../src/core/library/csv.js';
import { readRows } from '../src/core/library/entries.js';
import { CHARACTERS } from '../src/data/wiki/characters.js';
import { SUMMONS } from '../src/data/wiki/summons.js';
import { WEAPONS } from '../src/data/wiki/weapons.js';

const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const csvOf = (rows) => [Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).map(quote).join(','))].join('\r\n');

const character = (changes = {}, details = {}) => ({
  name: '示例骑士', element: 'Fire', style: 'Balanced', race: 'Human', weapon: 'Sabre/Katana', stars_max: '5', gbf_id: '', url: '/x/Example_Knight',
  hp_min: '300', hp_flb: '1500', atk_min: '1200', atk_flb: '9000',
  details_json: JSON.stringify({
    max_hp: 1700, max_atk: 10500, base_da_ta: '10% DA / 5% TA',
    ougi: { name: 'Blaze', effect: '450% Fire damage to a foe.' }, ougi_5star: { effect: '500% Fire damage to a foe.' },
    skills: [{ name: 'Slash', cooldown: '7 turns', duration: '', effect: '300% Fire damage\u00a0to a foe.' }],
    support_skills: [{ name: 'Calm', effect: '10% boost to ATK.', obtained: 'Lvl 1' }],
    ...details,
  }),
  ...changes,
});

describe('读 CSV', () => {
  it('引号里可以有逗号、换行和引号', () => {
    assert.deepEqual(readCsv('\uFEFFname,text\r\n甲,"一, 二\n""三"""\r\n乙,\r\n'), [{ name: '甲', text: '一, 二\n"三"' }, { name: '乙', text: '' }]);
  });
  it('空文件没有内容，空行跳过，少的格子当作空的', () => {
    assert.deepEqual(readCsv(''), []);
    assert.deepEqual(readCsv('a,b\n\n1\n'), [{ a: '1', b: '' }]);
  });
  it('引号没有配对时说明在第几行', () => {
    assert.throws(() => readCsv('a,b\n1,"没关上\n'), /第 2 行/);
  });
});

describe('整理成条目', () => {
  it('角色：满级数值、基础连击率、奥义（含 5★ 之后）、技能和被动', () => {
    const { kind, entries, problems } = readRows(readCsv(csvOf([character()])));
    assert.equal(kind, 'characters');
    assert.deepEqual(problems, []);
    assert.deepEqual(entries, [{
      id: 'Example_Knight', name: '示例骑士', element: 'fire', hp: 1700, attack: 10500, style: 'balance', race: 'Human', kinds: ['sword', 'katana'], stars: 5, da: 10, ta: 5,
      ca: { name: 'Blaze', text: '450% Fire damage to a foe. After 5★: 500% Fire damage to a foe.' },
      skills: [{ name: 'Slash', recast: '7 turns', text: '300% Fire damage to a foe.' }],
      passives: [{ name: 'Calm', learned: 'Lvl 1', text: '10% boost to ATK.' }],
    }]);
  });
  it('脚注编号粘在 HP 后面时去掉，并写进报告', () => {
    const { entries, problems } = readRows([character({}, { max_hp: 17004 })]);
    assert.equal(entries[0].hp, 1700);
    assert.match(problems.join(), /示例骑士：HP 17004 太高.*改成 1700/);
  });
  it('认不出的属性和武器种类、重复的条目、读不出的行都写进报告', () => {
    const { entries, problems } = readRows([character({ element: 'Void' }), character({ weapon: 'Broom' }), character({ details_json: '{' })]);
    assert.equal(entries.length, 2);
    assert.match(problems.join('\n'), /不认识的属性「Void」[\s\S]*不认识的武器种类「Broom」[\s\S]*读不出来[\s\S]*重复/);
  });
  it('武器和召唤石按各自独有的列认出来，其他表格不读', () => {
    const base = { name: '示例', element: 'Dark', url: '/x/Example', gbf_id: '', hp_min: '1', atk_min: '2' };
    const weapon = readRows([{ ...base, kind: 'Fist', details_json: JSON.stringify({ charge_attack: { name: 'Hit', effect: 'Massive Dark damage to a foe.' }, skills: [{ name: "Hatred's Might", effect: 'Big boost to dark allies\' ATK' }] }) }]);
    assert.equal(weapon.kind, 'weapons');
    assert.deepEqual(weapon.entries[0], {
      id: 'Example', name: '示例', element: 'dark', hp: 1, attack: 2, kind: 'melee', skillLevel: 10,
      ca: { name: 'Hit', text: 'Massive Dark damage to a foe.' }, skills: [{ name: "Hatred's Might", text: "Big boost to dark allies' ATK" }],
    });
    const summon = readRows([{ ...base, aura_text: '0★: 40% boost', call_text: 'Dark damage', details_json: '{}' }]);
    assert.equal(summon.kind, 'summons');
    assert.deepEqual(summon.entries[0], { id: 'Example', name: '示例', element: 'dark', hp: 1, attack: 2, aura: '0★: 40% boost', call: 'Dark damage' });
    assert.equal(readRows([{ a: '1' }]).kind, null);
    assert.equal(readRows([]).kind, null);
  });
});

describe('自带的 wiki 资料', () => {
  const LIBRARY = { characters: CHARACTERS, weapons: WEAPONS, summons: SUMMONS };
  const file = (kind) => readFileSync(new URL(`../src/data/wiki/${kind}.js`, import.meta.url), 'utf8');

  it('数据文件里只有数据，没有代码；写明出处和许可', () => {
    for (const [kind, entries] of Object.entries(LIBRARY)) {
      const [comment, open, ...lines] = file(kind).trimEnd().split('\n');
      assert.match(comment, /^\/\*\* .*gbf\.wiki.*CC BY-NC-SA 4\.0.*LICENSE\.md.* \*\/$/);
      assert.equal(open, `export const ${kind.toUpperCase()} = [`);
      assert.equal(lines.pop(), '];');
      assert.deepEqual(lines.map((line) => JSON.parse(line.replace(/,$/, ''))), entries);
    }
    assert.match(readFileSync(new URL('../src/data/wiki/LICENSE.md', import.meta.url), 'utf8'), /CC BY-NC-SA 4\.0[\s\S]*Cygames/);
  });
  it('编号不重复，HP、攻击力和属性都合理', () => {
    for (const entries of Object.values(LIBRARY)) {
      assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
      for (const { id, element, hp, attack } of entries) {
        assert.match(element, /^(?:fire|water|earth|wind|light|dark|any)$/, id);
        assert.ok(hp > 0 && hp <= 4000 && attack > 0 && attack < 30000, id);
      }
    }
  });
  it('角色都有奥义、技能和擅长的武器', () => {
    for (const { id, ca, skills, kinds, style } of CHARACTERS) {
      assert.ok(ca.text && kinds.length > 0 && style, id);
      assert.ok(skills.length >= 3, id);
    }
  });
});
