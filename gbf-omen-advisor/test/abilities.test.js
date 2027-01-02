/** 游戏数据里写着的技能倍率：读字段、记下来、用到计算里。这里的技能都是编的。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copyFields, readPotency } from '../src/core/damage/ability-fields.js';
import { viewKnown } from '../src/core/damage/report.js';
import { composeSetups, editsFor } from '../src/core/damage/setup.js';
import { skillStrike } from '../src/core/damage/strikes.js';
import { createLearned } from '../src/core/learner.js';
import { abilities, completeRoster, describeAbilities, writtenPotencies } from '../src/core/pages/abilities.js';
import { LEADER, readParty } from '../src/core/party.js';
import { belongingsOf } from '../src/core/practice/own.js';
import { deckResponse } from './fixtures.js';
import { browse, missingIn, NOON } from './page-fixtures.js';

/** 四条衰减线。`place` 是这份伤害在第几个作用，`count` 是一共几个作用。 */
const decay = (lines, place = 0, count = 1) => {
  const spread = (value) => Array.from({ length: count }, (_, i) => (i === place ? value : '')).join();
  return Object.fromEntries(lines.flatMap(([line, keep], i) => [[`damage_limit${i + 1}`, spread(line)], [`damage_deduction${i + 1}`, spread(keep)]]));
};
const STEEP = [[600_000, 70], [700_000, 50], [800_000, 5], [1_000_000, 1]];
const LOW = [[100_000, 50], [200_000, 30], [300_000, 5], [1_000_000, 1]];

const ONE_HIT = { type: 'damage,loss,enemy_aura_poison', attribute: '6,,', param_min: '800,10,1', param_max: '800,10,1', param_free2: '', frequency: '', ...decay(STEEP, 0, 3) };
const FIVE_HITS = { type: 'loop_damage,loss', attribute: '22222,', param_min: '100,10', param_max: '100,10', frequency: '', ...decay(LOW, 0, 2) };
const SYNCED = { type: 'loop_damage_sync_effect,heal', attribute: '6,', param_min: ',100', param_max: ',100', param_free2: '150,', frequency: '20,', ...decay(LOW, 0, 2) };

describe('技能字段', () => {
  it('打一下的', () => assert.deepEqual(readPotency(ONE_HIT), { multiplier: 800, hits: 1, cap: 730_000, curve: [[600_000, 0.7], [700_000, 0.5], [800_000, 0.05], [1_000_000, 0.01]] }));

  it('属性写几次就是几下，倍率是一下的', () => {
    const { multiplier, hits, cap } = readPotency(FIVE_HITS);
    assert.deepEqual([multiplier, hits, cap], [100, 5, 215_000]);
  });

  it('跟着动画打的，次数和倍率写在别的字段；少写一个字母也认得', () => {
    for (const type of ['loop_damage_sync_effect,heal', 'loop_damage_sync_effec,heal']) {
      const { multiplier, hits, cap } = readPotency({ ...SYNCED, type });
      assert.deepEqual([multiplier, hits, cap], [150, 20, 215_000]);
    }
  });

  it('伤害不在第一格也找得到；上限只写一个数时，就是那份伤害的', () => {
    const later = { type: 'loss,damage', attribute: ',1', param_min: '10,300', param_max: '10,300', ...decay(LOW) };
    assert.deepEqual([readPotency(later).multiplier, readPotency(later).cap], [300, 215_000]);
  });

  it('两份伤害：合计多的那份算主要的，另一份算追加', () => {
    const lines = Object.fromEntries(Object.entries(decay(LOW)).map(([key, value]) => [key, `${value},${value}`]));
    const both = readPotency({ type: 'damage,loop_damage', attribute: '1,1111', param_min: '300,100', param_max: '300,100', frequency: ',', ...lines });
    assert.deepEqual([both.multiplier, both.hits, both.more.map(({ multiplier, hits }) => [multiplier, hits])], [100, 4, [[300, 1]]]);
  });

  it('不打伤害、没有字段的是 null', () => {
    for (const fields of [{}, { type: 'attack_up', param_min: '30' }]) assert.equal(readPotency(fields), null);
  });

  it('和见过的写法不一样就不读，不猜', () => {
    const odd = {
      倍率是一个范围: { ...ONE_HIT, param_max: '900,10,1' },
      打一下的却写了次数: { ...ONE_HIT, frequency: '2,,' },
      次数是零: { ...SYNCED, frequency: '0,' },
      次数多得不像话: { ...SYNCED, frequency: '101,' },
      格数对不上: { ...ONE_HIT, param_min: '800,10', param_max: '800,10' },
      没写倍率: { ...ONE_HIT, param_min: ',10,1', param_max: ',10,1' },
      几下的属性不一样: { ...FIVE_HITS, attribute: '22221,' },
      属性写了别的: { ...ONE_HIT, attribute: '7,,' },
      上限没有越来越高: { ...ONE_HIT, damage_limit3: '700000,,' },
      少一条线: { ...ONE_HIT, damage_limit4: '' },
      折扣超过一百: { ...ONE_HIT, damage_deduction1: '170,,' },
      两份伤害只写了一个上限: { type: 'damage,damage', attribute: '1,1', param_min: '300,100', param_max: '300,100', ...decay(LOW) },
      满足条件才打: { ...ONE_HIT, type: 'damage,loss,my_aura_ailments_if' },
    };
    for (const [what, fields] of Object.entries(odd)) assert.equal(readPotency(fields), null, what);
  });

  it('照抄时去掉空的和不认识的', () => assert.deepEqual(copyFields({ type: 'damage', param_min: 300, param_max: null, frequency: '', name: '技', damage_limit_type: '12' }), { type: 'damage', param_min: '300', damage_limit_type: '12' }));
});

/* ---------- 页面 ---------- */

const skill = (number, name, fields = {}, more = {}) => ({ action_id: number, name, comment: `${name}の説明`, icon_type: '1', class_name: `${number}_1`, recast: 7, ...fields, ...more });
const visit = (id, name, ability, now) => ({ endpoint: 'character', path: '/npc/npc/77', response: { id: 77, master: { id, name, attribute: 6 }, ability }, now });
const job = (ability) => ({ endpoint: 'job', path: '/party/job_equipped', response: { job: { param: { id: 1 }, ability } } });
/** 主角的图标类别写在图标名字里。 */
const leaderSkill = (number, name, fields) => ({ action_id: number, name, comment: `${name}の説明`, action_icon: 'ico_1', class_name: `${number}_1`, recast: 5, ...fields });

const DARK = visit('3040000009', '闇の剣士', { 1: skill(500011, '連撃', ONE_HIT), 2: skill(500021, '守り', { type: 'guard_up', param_min: '30' }, { icon_type: '2' }) });

describe('记下页面上的技能', () => {
  it('角色的详细页：名字、说明、间隔、图标和字段', () => {
    const { abilities: state, ...data } = browse([DARK]);
    const { skills, ...owner } = state['3040000009'];
    assert.deepEqual(owner, { name: '闇の剣士', element: '暗', at: NOON });
    assert.deepEqual(skills[1], { id: '500021:守り', name: '守り', text: '守りの説明', iconType: 2, recastMax: 7, icon: '500021_1', fields: { type: 'guard_up', param_min: '30' } });
    assert.equal(missingIn(data).character, undefined);
  });

  it('技能里一个参数都没有，记成没读全', () => {
    const data = browse([visit('3040000009', '闇の剣士', { 1: skill(500011, '連撃') })]);
    assert.deepEqual(missingIn(data).character, ['技能的倍率']);
  });

  it('没有技能编号的页面不算', () => assert.deepEqual(browse([visit('3040000009', '闇の剣士', { 1: { user_full_auto_setting_flag: 1 } })]).abilities, {}));

  it('主角见过的技能都留着，同名的换成新的；没变就不再存', () => {
    const first = browse([job({ 1: leaderSkill(204051, '一の技', ONE_HIT) })]);
    const second = browse([job({ 1: leaderSkill(204051, '一の技', FIVE_HITS), 2: leaderSkill(201841, '二の技', SYNCED) })], { from: first });
    assert.deepEqual(second.abilities[LEADER].skills.map(({ name, iconType, fields }) => [name, iconType, fields.type]), [['一の技', 1, FIVE_HITS.type], ['二の技', 1, SYNCED.type]]);
    const third = browse([job({ 1: leaderSkill(204051, '一の技', FIVE_HITS), 2: leaderSkill(201841, '二の技', SYNCED) })], { from: second });
    assert.equal(third.abilities, second.abilities);
  });

  it('看过的角色太多时丢掉最久没看的，主角不丢', () => {
    const many = Array.from({ length: 152 }, (_, i) => visit(`30400${10_000 + i}`, `角色${i}`, { 1: skill(600_000 + i, '技', ONE_HIT) }));
    const { abilities: state } = browse([job({ 1: leaderSkill(204051, '一の技', ONE_HIT) }), ...many]);
    assert.equal(Object.keys(state).length, 151);
    assert.ok(state[LEADER] && !state['3040010000'] && state['3040010151']);
  });

  it('诊断文件里只有编号和字段', () => {
    const [{ owner, skills }] = describeAbilities(browse([DARK]).abilities);
    assert.equal(owner, '3040000009');
    assert.deepEqual(Object.keys(skills[0]).slice(0, 2), ['id', 'type']);
  });
});

/* ---------- 用在计算里 ---------- */

const PAGES = browse([DARK, job({ 2: leaderSkill(201841, '二の技', FIVE_HITS) })]).abilities;
const written = writtenPotencies(PAGES);

describe('用上写着的倍率', () => {
  it('角色的技能按编号找，主角后三个技能在战斗里只有格子的编号，按名字找', () => {
    assert.equal(written('500011:連撃').multiplier, 800);
    assert.equal(written('201841:二の技').hits, 5);
    assert.equal(written('8001:二の技').hits, 5);
    for (const id of ['8001:别的技能', '500021:守り', '999:没见过', '没有编号']) assert.equal(written(id), null, id);
  });

  const party = readParty(deckResponse(), 1);
  const SKILLS = [{ id: '500011:連撃', name: '連撃', text: '敵に闇属性ダメージ', iconType: 1, recastMax: 7 }];
  const compose = (extra = {}) => {
    const known = { icons: {}, roster: { 9: { name: '新人', pid: '9_01', skills: SKILLS, at: 1 } }, traits: {}, potencies: { cas: {}, skills: {} }, inferred: () => null, learned: createLearned(), written, ...extra };
    return composeSetups(party, { ...editsFor(party), lineup: { 1: '9' } }, known).now.members[1].skills[0];
  };
  const FOUND = { multiplier: 650, hits: 1, cap: 700_000 };

  it('比资料和反推的优先，衰减线也照写的来；自己填的还是最优先', () => {
    const { potency, basis } = compose({ inferred: () => FOUND });
    assert.deepEqual([basis, potency], ['written', readPotency(ONE_HIT)]);
    const typed = (values) => compose({ potencies: { cas: {}, skills: { '500011:連撃': values } } });
    assert.deepEqual([typed({ multiplier: 500 }).basis, typed({ multiplier: 500 }).potency.multiplier, typed({ multiplier: 500 }).potency.cap], ['typed', 500, 730_000]);
    assert.equal(typed({ cap: 500_000 }).potency.curve, undefined, '上限改了，原来的衰减线就不适用了');
    assert.equal(compose({ written: () => null, inferred: () => FOUND }).basis, 'inferred');
  });

  it('衰减线用写着的那几条，不是照上限找最像的', () => {
    const curve = [[10_000, 0.5], [20_000, 0.3], [30_000, 0.2], [40_000, 0.1]];
    assert.deepEqual(skillStrike(100_000, { multiplier: 100, cap: 730_000, curve }, {}).curve, curve);
    assert.notDeepEqual(skillStrike(100_000, { multiplier: 100, cap: 730_000 }, {}).curve, curve);
  });

  it('没带进过战斗的角色也能换上；战斗里见过的照战斗里的', () => {
    const seen = { 3040000009: { pid: '3040000009_03', name: '闇の剣士', skills: SKILLS, at: 5 }, 8: { name: '别人', skills: [], at: 1 } };
    assert.equal(completeRoster(seen, PAGES)['3040000009'], seen['3040000009']);
    const fresh = completeRoster({}, PAGES);
    assert.deepEqual(Object.keys(fresh), ['3040000009', LEADER]);
    assert.deepEqual(fresh['3040000009'].skills.map(({ id, fields }) => [id, fields]), [['500011:連撃', undefined], ['500021:守り', undefined]]);
    assert.deepEqual([fresh[LEADER].skills, fresh[LEADER].pages.length > 0, fresh[LEADER].pages[0].fields], [[], true, undefined], '主角的技能每支队伍不一样，先另外放着');
  });

  it('倍率记录里列出来，也写反推的是多少', () => {
    const evidence = { cas: {}, skills: {} };
    const rowsWith = (inferred) => viewKnown({ parties: [], roster: completeRoster({}, PAGES), evidence, inferred, written }, () => true);
    const [{ name, titles, rows }] = rowsWith(() => null);
    assert.deepEqual([name, titles], ['闇の剣士', '連撃']);
    assert.deepEqual(rows, [{ name: '連撃', multiplier: '800%', cap: '73 万', basis: '游戏数据里写着的', isRough: false }]);
    assert.equal(rowsWith(() => FOUND)[0].rows[0].basis, '游戏数据里写着的 · 反推是 650%');
  });

  it('练习场里，打几下也照写着的', () => {
    const roster = { 9: { name: 'ダレカ', element: '暗', skills: SKILLS, at: 1 } };
    const known = (book, key) => (book === 'skills' && key === '500011:連撃' ? { multiplier: 150, cap: 215_000, hits: 20 } : null);
    const [effect] = belongingsOf({ roster, summons: {}, library: null, source: null, known }).pack.characters[0].skills[0].effects;
    assert.deepEqual([effect.multiplier, effect.cap, effect.hits, effect.isGuess], [150, 215_000, 20, undefined]);
  });
});
