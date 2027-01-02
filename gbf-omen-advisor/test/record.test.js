import assert from 'node:assert/strict';
import test from 'node:test';
import { battleAsText, describeDeed } from '../src/core/record/describe.js';
import { damageOf, elapsedOf, summarizeBattle } from '../src/core/record/battles.js';
import { readDeeds } from '../src/core/record/deeds.js';
import { cast, createRecorder, enemyTurn, flash, hits, nothing, pause, strike, swing } from './battle-fixtures.js';
import { omen, startResponse } from './fixtures.js';
import { raidResult } from './page-fixtures.js';

const team = { formation: [0, 1, 2, 3], members: ['3990000001', '3040000001_01', '3040000002_01', '3040000003_01', '3040000004_01'].map((pid) => ({ pid })) };
const deedsOf = (scenario, action = 'attack', before = team) => readDeeds(scenario, action, before);
const dealtOf = ({ dealt }) => Object.fromEntries([...dealt].map(([member, { attack, ca, skill }]) => [member, [attack, ca, skill]]));

/* ---------- 谁打的 ---------- */

test('普攻、奥义、技能分开算，算在出手的人头上', () => {
  const deeds = deedsOf([
    swing(0, [100, 20], 3),
    { cmd: 'special', num: 1, pos: 1, list: [{ damage: hits(5000) }] },
    cast(2),
    strike(300, 300),
  ]);
  assert.deepEqual(dealtOf(deeds), { 0: [120, 0, 0], 1: [0, 5000, 0], 2: [0, 0, 600] });
  assert.deepEqual([...deeds.charges], [[1, 1]]);
  assert.deepEqual(deeds.strike, { hits: 5, total: 5720, ca: 5000, skill: 600, charges: 1 });
});

test('奥义之后跟着的伤害也是这个人的', () => {
  const deeds = deedsOf([{ cmd: 'special_npc', num: 1, pos: 1, list: [{ damage: hits(5000) }] }, strike(700)]);
  assert.deepEqual(dealtOf(deeds), { 1: [0, 5000, 700] });
});

test('奥义连锁、召唤、FC 算不到个人头上，单独记', () => {
  const chain = deedsOf([{ cmd: 'special', num: 0, pos: 0, list: [{ damage: hits(100) }] }, { cmd: 'chain_cutin', chain_num: 4 }, { cmd: 'damage', to: 'boss', list: hits(900) }]);
  assert.equal(chain.shared.chain, 900);
  assert.deepEqual(dealtOf(chain), { 0: [0, 100, 0] });
  const summoned = deedsOf([{ cmd: 'summon', kind: 'summon_1', list: [{ damage: hits(800) }] }, cast(0), strike(50)], 'summon');
  assert.equal(summoned.shared.summon, 850);
  assert.equal(deedsOf([strike(1_500_000)], 'fatalChain').shared.fatalChain, 1_500_000);
});

test('对敌人发动的「技能」是敌人身上的状态被触发，不算主角的', () => {
  const deeds = deedsOf([swing(3, [10]), cast(0, { to: 'boss', name: '螺旋創' }), { cmd: 'windoweffect', to: 'boss', kind: 'ab_all_8225' }, strike(2_000_000)]);
  assert.equal(deeds.shared.status, 2_000_000);
  assert.deepEqual(dealtOf(deeds), { 3: [10, 0, 0] });
});

test('技能放完，别人的被动跟着发动：看特效是谁的', () => {
  const deeds = deedsOf([cast(1), flash('3040000001'), strike(100), flash('3040000003'), strike(40)], 'ability');
  assert.deepEqual(dealtOf(deeds), { 1: [0, 0, 100], 3: [0, 0, 40] });
});

test('借用别人特效的技能，第一段伤害仍然算施放的人', () => {
  assert.deepEqual(dealtOf(deedsOf([cast(1), flash('3040000003'), strike(100)], 'ability')), { 1: [0, 0, 100] });
});

test('停顿之后的伤害说不清是谁的', () => {
  const deeds = deedsOf([swing(0, [10]), enemyTurn, pause, { cmd: 'damage', to: 'boss', list: hits(9999) }]);
  assert.equal(deeds.shared.status, 9999);
  // 敌人行动之后的不算进这次攻击。
  assert.equal(deeds.strike.total, 10);
});

test('普攻的每一击、每次奥义有没有打空：打中几段里的一段也算打中', () => {
  const blank = { pos: 0, value: 0, miss: 1 };
  const combo = { ...swing(0, [], 3), damage: { 0: hits(100), 1: [blank, blank], 2: [blank, ...hits(50)] } };
  const ca = (num, list) => ({ cmd: 'special', num, pos: num, list: [{ damage: list }] });
  const deeds = deedsOf([combo, ca(1, [blank]), ca(2, hits(900)), enemyTurn, swing(3, [0])]);
  const of = (member, kind) => deeds.aims.filter((aim) => aim.member === member && aim.kind === kind).map(({ isMiss }) => isMiss);
  assert.deepEqual([of(0, 'attack'), of(1, 'ca'), of(2, 'ca'), of(3, 'attack')], [[false, true, false], [true], [false], []]);
});

test('打空的次数记在每个人名下，旧记录里没有的从零开始', () => {
  const recorder = createRecorder();
  recorder.start();
  const blank = { ...swing(0, [], 2), damage: { 0: [{ pos: 0, value: 0, miss: 1 }], 1: hits(100) } };
  const aimsIn = ({ battles }) => Object.values(battles)[0].fighters[0].aims;
  assert.deepEqual(aimsIn(recorder.attack([blank])), { attack: [2, 1], ca: [0, 0] });
  delete Object.values(recorder.data.battles)[0].fighters[0].aims;
  assert.deepEqual(aimsIn(recorder.attack([blank])), { attack: [2, 1], ca: [0, 0] });
});

test('连击数：同一轮拆成几条指令也只算一次，反击不算', () => {
  const parts = [0, 1, 2].map((i) => ({ ...swing(0, [], 3), damage: { [i]: hits(100) } }));
  const deeds = deedsOf([...parts, swing(1, [100], 1), swing(2, [100], 2), enemyTurn, swing(3, [50], 1)]);
  assert.deepEqual(deeds.swings, [
    { member: 0, count: 3 },
    { member: 1, count: 1 },
    { member: 2, count: 2 },
  ]);
  assert.deepEqual(dealtOf(deeds)[3], [50, 0, 0]);
});

test('打到一半敌人就倒了的那一轮，不算进连击率', () => {
  assert.deepEqual(deedsOf([swing(1, [100], 1), { cmd: 'normal_attack_end' }, { cmd: 'die', to: 'boss', pos: 0 }]).swings, []);
  assert.equal(deedsOf([swing(1, [100], 3), { cmd: 'die', to: 'boss', pos: 0 }]).swings.length, 1);
});

test('受到的伤害按普攻、特殊技、其他分，换人之后算在新上来的人头上', () => {
  const deeds = deedsOf([
    { cmd: 'attack', from: 'boss', damage: [[{ pos: 1, value: 3000 }]] },
    { cmd: 'super', list: [{ damage: [{ pos: 0, value: 20000 }, { pos: 3, value: 'MISS', no_damage: true }] }] },
    { cmd: 'replace', pos: 0, npc: 4 },
    { cmd: 'damage', to: 'player', list: [{ pos: 0, value: 500 }] },
  ]);
  assert.deepEqual(Object.fromEntries(deeds.taken), { 0: { attack: 0, special: 20000, other: 0 }, 1: { attack: 3000, special: 0, other: 0 }, 4: { attack: 0, special: 0, other: 500 } });
});

/* ---------- 一场战斗 ---------- */

const contribution = (amount) => ({ cmd: 'contribution', amount });

test('一场战斗：每回合做了什么、每个人打了多少、用了多久', () => {
  const play = createRecorder();
  play.start({ turn: 1, special_skill_indicate: [omen(['3ヒット'])] });
  play.skill(101, [contribution(500), cast(0), strike(1000, 1000, 1000)], { turn: 1 }, { is_by_auto: true });
  play.summon('1', [nothing], { turn: 1 });
  const { battles } = play.attack([contribution(250), swing(0, [100], 3), swing(1, [200], 1), { cmd: 'special_skill_interrupt', pos: 0 }, enemyTurn], { turn: 2 });
  assert.equal(battles.length, 1);
  const [record] = battles;
  assert.equal(record.name, '試練の竜');
  assert.equal(record.honor, 750);
  assert.equal(elapsedOf(record), 30_000);
  assert.equal(damageOf(record), 3300);
  assert.deepEqual(record.turns.map(({ turn, actions }) => [turn, actions.map(({ kind, damage }) => [kind, damage])]), [
    [1, [['skill', 3000], ['summon', 0], ['attack', 300]]],
    [2, []],
  ]);
  const [skill, summon, attack] = record.turns[0].actions;
  assert.deepEqual([skill.name, skill.by, skill.isAuto], ['五連斬', 0, true]);
  assert.equal(summon.name, '竜神');
  assert.equal(attack.strike.total, 300);
  assert.deepEqual(record.turns[0].omens, [{ name: 'カタストロフィ', texts: ['3ヒット'], result: 'cancelled' }]);
  const { fighters, speed } = summarizeBattle(record);
  assert.equal(speed, null, '不到一分钟的不算每分钟伤害');
  assert.deepEqual(fighters.slice(0, 2).map(({ name, totalDealt, skills, rates }) => [name, totalDealt, skills, rates]), [
    ['主角', 3100, 1, { single: 0, double: 0, triple: 100 }],
    ['術士', 200, 0, { single: 100, double: 0, triple: 0 }],
  ]);
});

test('图的编号也记下来：敌人、角色、技能、召唤石；没写的就没有', () => {
  const { player, summon } = startResponse();
  const [leader, ...others] = player.param;
  const play = createRecorder();
  play.start({ turn: 1, player: { param: [{ ...leader, pid_image: '100401_sw_0_01' }, ...others] }, summon: [{ ...summon[0], image_id: '2040001000_02' }, summon[1]] });
  play.skill(101, [cast(0), strike(1000)], { turn: 1 });
  play.summon('1', [nothing], { turn: 1 });
  const [record] = play.data.battles;
  const [skill, called] = record.turns[0].actions;
  assert.deepEqual([record.image, skill.icon, called.image], ['9999001', '101_1', '2040001000_02']);
  assert.deepEqual(record.fighters.slice(0, 2).map(({ image }) => image), ['100401_sw_0_01', undefined]);
  const [first, second] = summarizeBattle(record).fighters;
  assert.deepEqual([first.picture.kind, first.picture.names[0], second.picture], ['leader', '100401_sw_0_01', null]);
});

test('没解掉的预兆记成没解掉，新出现的预兆接着记', () => {
  const play = createRecorder();
  play.start({ turn: 1, special_skill_indicate: [omen(['99ヒット'])] });
  const { battles } = play.attack([swing(0, [100], 1), { cmd: 'super', pos: 0, name: 'カタストロフィ', list: [{ damage: [{ pos: 0, value: 12000 }] }] }], { turn: 2, omens: [omen(['5ヒット'], { special_skill_name: '終末', special_skill_type: '2' })] });
  const [first, second] = battles[0].turns;
  assert.equal(first.omens[0].result, 'fired');
  assert.deepEqual(second.omens, [{ name: '終末', texts: ['5ヒット'], result: null }]);
  assert.equal(battles[0].fighters[0].taken.special, 12000);
});

test('打赢、全灭、被别人打完', () => {
  const finish = (command) => {
    const play = createRecorder();
    play.start();
    return play.attack([command]).battles[0].result;
  };
  assert.equal(finish({ cmd: 'win', is_last_raid: 1 }), 'win');
  // 还有下一波。
  assert.equal(finish({ cmd: 'win', is_last_raid: 0 }), null);
  assert.equal(finish({ cmd: 'lose' }), 'lose');
  assert.equal(finish({ cmd: 'finished' }), 'over');
});

test('刷新页面接着记，不会多出一场；看过结算页后带上掉落', () => {
  const play = createRecorder();
  play.start({ turn: 1 });
  play.attack([swing(0, [100], 1)], { turn: 2 });
  let [record] = play.start({ turn: 2 }).battles;
  assert.equal(record.isReloaded, true);
  assert.deepEqual(record.turns.map(({ turn }) => turn), [1, 2]);
  assert.equal(damageOf(record), 100);
  const { endpoint, path, response } = raidResult({ raidId: 90001 });
  [record] = play.step(endpoint, null, response, path).battles;
  assert.equal(record.result, 'win');
  assert.deepEqual(record.rewards, [{ name: '青い水晶', count: 2 }]);
});

test('一个人的房间是单人，喊了救援就不是', () => {
  const play = createRecorder();
  assert.equal(play.start({ multi: 1, multi_raid_member_info: [{ user_id: 1, nickname: '甲' }] }).battles[0].isSolo, true);
  assert.equal(play.step('assist_check', { raid_id: 90001 }, {}).battles[0].isSolo, false);
  assert.equal(createRecorder().start({ multi: 0 }).battles[0].isSolo, true);
  assert.equal(createRecorder().start({ multi: 1 }).battles[0].isSolo, false);
});

test('防御和奥义开关记在当前回合', () => {
  const play = createRecorder();
  play.start();
  const [record] = play.step('special_skill_setting', { value: '1' }, {}).battles;
  assert.equal(record.turns[0].isCaLocked, true);
});

test('只留最近 20 场', () => {
  const play = createRecorder();
  for (let i = 0; i < 25; i += 1) play.start({ raid_id: 1000 + i });
  assert.equal(play.data.battles.length, 20);
  assert.equal(play.data.battles[0].raidId, '1024');
});

test('要先选一种的技能，记下选了哪一种；给谁用的也记下', () => {
  const play = createRecorder();
  play.start({ turn: 1 });
  play.step('get_select_if', { raid_id: 90001, ability_id: '103' }, { select_ability_info: { 1: { index: 1, name: '攻めの型' }, 2: { index: 2, name: '守りの型' } } });
  play.skill(103, [nothing], { turn: 1 }, { ability_sub_param: ['2'] });
  const { battles } = play.skill(302, [nothing], { turn: 1 }, { ability_aim_num: '1' });
  const [chosen, aimed] = battles[0].turns[0].actions;
  assert.equal(describeDeed(chosen, battles[0].fighters), '主角「集中」 → 守りの型');
  assert.equal(describeDeed(aimed, battles[0].fighters), '歌姫「癒しの歌」 → 術士');
});

test('整场复制成文字', () => {
  const play = createRecorder();
  play.start({ turn: 1, special_skill_indicate: [omen(['3ヒット'])] });
  play.skill(101, [cast(0), strike(20_000, 20_000)], { turn: 1 });
  const { battles } = play.attack([swing(1, [30_000], 2), { cmd: 'special_skill_interrupt', pos: 0 }], { turn: 2 });
  const text = battleAsText(battles[0]);
  assert.match(text, /^試練の竜 · 0:20 · 伤害 7 万\n/);
  assert.match(text, / {2}主角：4 万\n {2}術士：3 万\n/);
  assert.match(text, /第 1 回合 · HP 60%\n {2}预兆 カタストロフィ：3ヒット（解掉了）\n {2}主角「五連斬」（4 万）\n {2}攻击（3 万）\n/);
});

test('用药、复活也算行动，名字看得懂', () => {
  const play = createRecorder();
  play.start({ turn: 1 });
  play.step('temporary_item_result', { raid_id: 90001, character_num: '1' }, { scenario: [nothing], status: { turn: 1 } });
  play.step('temporary_item_result', { raid_id: 90001 }, { scenario: [nothing], status: { turn: 1 } });
  const { battles } = play.step('user_recovery', { raid_id: 90001 }, { scenario: [nothing], status: { turn: 1 } });
  const [{ actions }] = battles[0].turns;
  assert.deepEqual(actions.map((deed) => describeDeed(deed, battles[0].fighters)), ['单体药水 → 術士', '全体药水', '全员复活']);
});
