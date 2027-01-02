import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildView } from '../src/core/advisor.js';
import { abilities, attack, bossTurn, hit, member, omen, skill } from './fixtures.js';
import { bossWith, createSession } from './session.js';

const names = (view) => view.plan.steps.map(({ name }) => name);
/** 攻击、防御那一步里谁做什么。 */
const movesOf = ({ moves }) => moves.map(({ label, people }) => [label, people.map(({ name }) => name)]);
const textsOf = (list) => list.map(({ text }) => text);
const damage = (count, value = 100_000) => ({ cmd: 'damage', to: 'boss', list: Array.from({ length: count }, () => hit(value)) });
const dispel = { cmd: 'message', data: { boss: { 0: [{ pos: 0, text: '強化効果無効化', dispel: 1 }] } } };

describe('面板内容', () => {
  it('没有战斗数据时等待', () => {
    assert.deepEqual(buildView({ state: null }), { phase: 'waiting' });
  });

  it('按「驱散 → 伤害 → 攻击」排好步骤，每做一步就更新', () => {
    const session = createSession();
    const texts = ['敵に14回ダメージを与える', '敵の強化効果を1つ消去'];
    const first = session.start(texts);
    assert.equal(first.plan.verdict, 'safe');
    assert.deepEqual(names(first), ['解呪', '乱れ雪', '攻击']);
    assert.deepEqual(first.plan.steps[0].gains, ['驱散强化 +1']);

    const second = session.skill(203, [dispel], { recasts: { 203: 6 } });
    assert.deepEqual(names(second), ['乱れ雪', '攻击']);
    assert.deepEqual(second.omens[0].goals.map(({ met }) => met), [false, true]);

    const third = session.skill(102, [damage(10)], { recasts: { 203: 6, 102: 8 } });
    assert.equal(third.plan.headline, '直接攻击就能解除');
    assert.equal(third.omens[0].goals[0].alternatives[0].done, '10');
  });

  it('技能就能满足条件时，提示攻击前已完成', () => {
    const view = createSession().start(['敵の強化効果を1つ消去']);
    assert.deepEqual(names(view), ['解呪', '条件已满足，照常攻击']);
  });

  it('需要切换奥义开关时写进步骤', () => {
    const charged = { player: { param: [100, 0, 0, 0].map((charge, i) => member(`队员${i}`, { recast: String(charge) })) } };
    const view = createSession().start(['トリプルアタックを1回発動'], charged);
    assert.deepEqual(names(view), ['集中', '关闭奥义', '攻击']);
    assert.deepEqual(movesOf(view.plan.steps.at(-1))[0], ['三连击', ['队员0']]);
  });

  it('一回合能连用两次的技能写明用几次，用过一次后只剩一次', () => {
    const session = createSession({ statusNames: { 69616: { name: '成就の慧矢' } } });
    const text = '敵の強化効果を1つ無効化◆成就の慧矢が6の時、1ターンに連続2回まで使用可能';
    const archer = member('射手', { leader: 1, condition: { buff: [{ status: '69616' }], debuff: [] } });
    const first = session.start(['敵の強化効果を2つ消去'], { player: { param: [archer] }, formation: ['0'], ability: { 1: { pos: 0, list: { 1: skill(101, '射将', text, 4) } } } });
    const stepsOf = (view) => view.plan.steps.slice(0, -1).map(({ name, times, gains }) => [name, times, gains]);
    assert.deepEqual(stepsOf(first), [['射将', 2, ['驱散强化 +2']]]);
    assert.ok(first.party[0].skills[0].effects.includes('一回合能用 2 次'));
    const ability = { 1: { pos: 0, list: { 1: skill(101, '射将', text, 4) } } };
    assert.deepEqual(stepsOf(session.skill(101, [dispel], { ability })), [['射将', 1, ['驱散强化 +1']]]);
  });

  it('解不掉时给出承受攻击的手段，只列被点名的角色', () => {
    const session = createSession();
    const view = session.start(null, {
      special_skill_indicate: [omen(['敵に500回ダメージを与える'], { is_target_all: false, target_character_pos: [1, 3] })],
    });
    assert.equal(view.plan.verdict, 'impossible');
    assert.deepEqual(view.plan.steps, []);
    const { skills, guards } = view.plan.mitigation;
    assert.deepEqual(skills.map(({ actor, name, labels }) => [actor, name, labels]), [['盾騎士', '城壁', ['减伤']]]);
    assert.deepEqual(guards.map(({ name }) => name), ['術士', '盾騎士']);
    assert.deepEqual(view.omens[0].targets.map(({ name }) => name), ['術士', '盾騎士']);
  });

  it('没有实战数据时说明是估计，打过之后按实际算', () => {
    assert.equal(createSession().start(['敵に合計200万ダメージを与える']).plan.verdict, 'guess');
    assert.equal(createSession().start(['敵に4回ダメージを与える']).plan.verdict, 'safe', '普攻每人至少打一次');

    const session = createSession();
    const texts = ['敵に合計3000万ダメージを与える'];
    const guess = session.start(texts);
    assert.equal(guess.plan.verdict, 'impossible');
    assert.ok(guess.plan.notes.some((note) => note.includes('还缺你队伍的实战数据')));

    const strong = [0, 1, 2, 3].map((pos) => attack(pos, 3, 2, 2_000_000));
    const learned = session.attack([...strong, { cmd: 'super', pos: 0 }, bossTurn], { turn: 6, omens: [omen(texts)] });
    assert.equal(learned.plan.headline, '直接攻击就能解除');
    assert.equal(learned.plan.forecast[0].expected, '4800 万');
    assert.deepEqual(learned.plan.notes, []);
  });

  it('认不出的条件请玩家指定，指定后立刻可用', () => {
    const session = createSession();
    const view = session.start(['星の力を3つ集める']);
    assert.equal(view.plan.verdict, 'unknown');
    const [{ key, numbers, known }] = view.omens[0].goals;
    assert.deepEqual([numbers, known], [[3], false]);

    session.context.rules[key] = { condition: { kind: 'skillUse' }, numberIndex: 0 };
    const mapped = buildView(session.context);
    assert.equal(mapped.plan.verdict, 'safe');
    assert.equal(mapped.omens[0].goals[0].manual, true);
  });

  it('可以跨回合累计的条件，这回合只要跟上进度', () => {
    const { plan, omens } = createSession().start(['6ターン以内にトリプルアタック6回']);
    assert.equal(plan.headline, '分几回合解，这回合先推进一部分');
    assert.deepEqual([plan.forecast[0].need, omens[0].goals[0].alternatives[0].total], ['1', '6']);
    const hard = createSession().start(['6ターン以内にトリプルアタック99回']);
    assert.equal(hard.plan.headline, '这回合推进不了多少');
    assert.ok(hard.plan.notes.some((note) => note.includes('限时 6 回合')));
  });

  it('战斗结束后不再给建议', () => {
    const session = createSession();
    session.start(['敵の強化効果を1つ消去']);
    const late = session.skill(203, [{ cmd: 'finished' }]);
    assert.deepEqual([late.phase, late.plan, late.omens, late.upcoming], ['ended', null, [], []]);
    assert.equal(session.start(null, { raid_id: 90002 }).phase, 'battle', '下一场照常');
  });

  it('敌人照常攻击就可能打倒人时提醒；解不掉的预兆会发动，就不提普攻', () => {
    const session = createSession();
    const hp = (...values) => ({ player: { param: values.map((value, i) => member(`队员${i}`, { leader: i === 0 ? 1 : 0, hp: value })) } });
    /** 敌人随机打 4 下，每下 5,000；回合结束再固定掉 1,000。 */
    const struck = [
      bossTurn,
      { cmd: 'attack', from: 'boss', pos: 0, damage: [[0, 1, 1, 2].map((pos) => ({ pos, value: 5_000, hp: 25_000, miss: 0 }))] },
      { cmd: 'damage', to: 'player', turn_end: true, list: [0, 1, 2, 3].map((pos) => ({ pos, value: 1_000, hp: 24_000, miss: 0 })) },
    ];
    session.start(null);
    assert.equal(session.attack([attack(0, 1), ...struck], { turn: 6 }).danger, null, '剩得还多');

    const low = session.start(null, { ...hp(6_000, 30_000, 1_000, 30_000), turn: 6 });
    assert.deepEqual(low.danger, {
      summary: '敌人照常攻击时，队员2几乎一定会倒下，主角有 68% 的机会倒下',
      basis: '按敌人上次的打法估计：一共打 4 下、随机打人，每下约 5,000；回合结束时还会固定掉 1,000',
    });
    const showing = (text) => session.start([text], { ...hp(6_000, 30_000, 30_000, 30_000), turn: 6 }).danger;
    assert.ok(showing('敵の強化効果を1つ消去'), '预兆解得掉，敌人照常攻击');
    assert.equal(showing('敵の強化効果を9つ消去'), null);
  });

  it('没有预兆时，提示为见过的预兆留技能', () => {
    const session = createSession();
    session.start(['敵の強化効果を1つ消去']);
    const quiet = session.attack([attack(0, 1), { cmd: 'super', pos: 0 }, bossTurn], { turn: 6, omens: [] });
    assert.deepEqual(quiet.resolved, [{ name: 'カタストロフィ', result: 'fired' }]);
    assert.equal(quiet.plan, null);
    const [{ wait, trigger, omens }] = quiet.upcoming;
    assert.deepEqual([wait, trigger], ['下回合', 'CT 满']);
    assert.deepEqual([omens[0].names, omens[0].record], [[{ name: 'カタストロフィ', original: '' }], { cancelled: 0, fired: 1 }]);
    assert.deepEqual(textsOf(omens[0].keep), ['術士「解呪」']);

    const next = session.start(null, { raid_id: 90002, turn: 1 });
    assert.equal(next.upcoming.length, 1, '换一场打同一个敌人仍然记得');
  });

  it('现在的方案要用掉的，不再说先留着', () => {
    const session = createSession();
    session.start(['敵の強化効果を1つ消去']);
    session.attack([attack(0, 1), bossTurn], { turn: 6, omens: [] });
    const { plan, upcoming } = session.start(['敵の強化効果を1つ消去'], { turn: 7, ...bossWith({ names: ['試練の竜'], hpMax: 1e9, hp: 60, ct: 0, ctMax: 1 }) });
    assert.deepEqual(plan.steps.map(({ name }) => name).slice(0, 1), ['解呪']);
    assert.deepEqual([upcoming[0].omens[0].keep, upcoming[0].omens[0].spent], [[], ['術士「解呪」']]);
  });

  it('离下一个预兆还远、CD 转得过来的技能不用留', () => {
    const session = createSession();
    const boss = (ct) => bossWith({ names: ['試練の竜'], hpMax: 1e9, hp: 60, ct, ctMax: 6 });
    const keepAt = (ct, raidId) => session.start(null, { ...boss(ct), raid_id: raidId }).upcoming[0].omens[0].keep.length;
    session.start(['敵の強化効果を1つ消去'], boss(6));
    assert.equal(keepAt(5, 2), 1, '下回合就可能要用');
    assert.equal(keepAt(0, 3), 0, '6 回合后才来，CD 6 转得好');
  });
});

/** 第一回合每人普攻一次、敌人也打一轮，之后就有实战数据了。 */
function fight(boss, { own = 1_000_000, taken = 3_000, turn = 1, hp = 100 } = {}) {
  const session = createSession();
  session.start(null, { ...bossWith({ ...boss, hp }), turn });
  const after = (boss.hpMax * hp) / 100;
  const swings = [0, 1, 2, 3].map((pos) => ({ ...attack(pos, 1), damage: { 0: [hit(own, { hp: after })] } }));
  const reply = { cmd: 'attack', from: 'boss', pos: 0, damage: [[0, 1, 2, 3].map((pos) => ({ pos, value: taken, hp: 30_000 }))] };
  session.attack([...swings, reply, bossTurn], { turn: turn + 1, omens: [] });
  return {
    ...session,
    /** 直接跳到某个局面，学到的数据还在。 */
    at: (hpNow, shown, overrides) => session.start(null, { ...bossWith({ ...boss, hp: hpNow }), special_skill_indicate: shown, ...overrides }),
  };
}

describe('打有攻略的敌人', () => {
  const hexa = { names: ['天元たる六色の理', 'Hexachromatic Hierarch'], hpMax: 6e9 };
  const roar = omen(['1500万ダメージを与える'], { special_skill_name: 'メートス・ルジェット' });
  const claw = omen(['200万以上のダメージを9回与える'], { special_skill_name: '朱の灼爪・翠の瓢嘴', is_ct_max: false });
  /** 只剩 10 段的「乱れ雪」能用。 */
  const onlyBlizzard = { ability: abilities({ 101: 9, 201: 9, 202: 9, 203: 9 }), summon: [], supporter: null };

  it('敌人、预兆、效果都是中文，原名也留着', () => {
    const view = fight(hexa).at(90, [claw]);
    assert.deepEqual([view.bosses[0].name, view.bosses[0].original], ['天元·六色之理', '天元たる六色の理']);
    const [shown] = view.omens;
    assert.deepEqual([shown.name, shown.original, shown.level.label, shown.level.reason], ['朱之灼爪·翠之瓢喙', '朱の灼爪・翠の瓢嘴', '必解', '按攻略']);
    assert.deepEqual(shown.hurt, ['全体 20 倍']);
    assert.ok(shown.effect.includes('火、风') && shown.why.length > 0);
    assert.equal(shown.translation, null, '有攻略就不用再逐词翻译');
  });

  it('敌人的 HP 写到小数，标出会出预兆的线，算出到最近的那条还要打多少', () => {
    const [boss] = fight(hexa).at(91.25, []).bosses;
    assert.equal(boss.hpPercent, 91.3);
    assert.deepEqual([boss.hp, boss.hpMax], [5.475e9, 6e9]);
    assert.ok(boss.hpLines.length > 1 && boss.hpLines.every((line, i, lines) => i === 0 || line < lines[i - 1]), '从近到远');
    assert.deepEqual(boss.nextLine, { percent: 90, left: '7500 万' });
  });

  it('列出每个人不防御、防御各会受到多少', () => {
    const { threat } = fight(hexa).at(90, [claw]).omens[0];
    assert.deepEqual([threat.outcome, threat.summary], ['guard', '主角、術士、歌姫、盾騎士要防御才扛得住']);
    const { picture, ...leader } = threat.members[0];
    assert.deepEqual(leader, { name: '主角', shields: [], hp: '30,000', damage: '60,000', guarded: '6,000', outcome: 'guard', label: '要防御' });
  });

  it('次要的扛过去，把技能留给下回合的必解预兆，仍然告诉怎么解', () => {
    const session = fight(hexa, { hp: 91.5 });
    session.skill(102, [{ cmd: 'damage', to: 'boss', list: Array.from({ length: 10 }, () => hit(2_500_000, { hp: 5.46e9 })) }]);
    const view = session.at(90.4, [roar], { turn: 3, ...onlyBlizzard });
    assert.equal(view.plan.verdict, 'endure');
    assert.equal(view.plan.headline, '先扛这次，技能留给后面');
    assert.match(view.plan.detail, /「乱れ雪」.*下回合的「朱之灼爪·翠之瓢喙」等/);
    assert.deepEqual(names(view), ['照常攻击']);
    assert.deepEqual(view.plan.alternative.steps.map(({ name }) => name), ['乱れ雪', '条件已满足，照常攻击']);

    const [next] = view.upcoming;
    assert.deepEqual([next.wait, next.trigger, next.omens.length, next.omens[0].names.length], ['下回合', 'HP 90%', 1, 3], '三种形态合成一条');
    assert.deepEqual(textsOf(next.omens[0].keep), ['主角「乱れ雪」']);
  });

  it('玩家改了重要程度就照玩家的来', () => {
    const session = fight(hexa);
    const { key } = session.at(90, [claw]).omens[0].level;
    session.context.priorities[key] = 'skip';
    const view = buildView(session.context);
    assert.deepEqual([view.omens[0].level.label, view.omens[0].level.isManual, view.plan.verdict], ['不用解', true, 'endure']);
    assert.deepEqual(names(view), ['防御', '按攻击结束回合'], '会倒下的人先防御');
    assert.equal(view.guides[0].omens.filter(({ level }) => level?.key === key && level.isManual).length, 3, '攻略里同一套的也跟着变');
  });

  it('预计伤害写出会打到哪条线；解不掉的必解预兆要提醒', () => {
    const view = fight(hexa, { own: 30_000_000, hp: 95 }).at(91, [], { turn: 3, ...onlyBlizzard, ability: {} });
    assert.deepEqual([view.attack.damage, view.attack.hpAfter], ['1.2 亿', 89]);
    assert.deepEqual(view.attack.crossed.map(({ percent, chance, isDangerous }) => [percent, chance, isDangerous]), [[90, null, true]]);
    assert.equal(fight(hexa).at(91, []).attack.crossed.length, 0);
  });

  it('扛的时候，防御的人不算进预计伤害', () => {
    const crash = omen(['奥義ダメージを9億与える'], { special_skill_name: 'クラディス・ルーチェア' });
    const session = fight(hexa);
    const { key } = session.at(30, [crash]).omens[0].level;
    session.context.priorities[key] = 'skip';
    const { plan, outlook } = buildView(session.context);
    assert.deepEqual([plan.verdict, names({ plan })[0], outlook], ['endure', '防御', null]);
  });

  it('结束的预兆也用译名提示', () => {
    const session = fight(hexa);
    session.at(90, [claw]);
    const { resolved } = session.attack([{ cmd: 'special_skill_interrupt', pos: 0 }, bossTurn], { turn: 6, omens: [] });
    assert.deepEqual(resolved, [{ name: '朱之灼爪·翠之瓢喙', result: 'cancelled' }]);
  });

  it('同名但 HP 差很多的敌人：译名照用，触发时机不照搬', () => {
    const view = fight({ ...hexa, hpMax: 1e8 }).at(91, []);
    assert.equal(view.bosses[0].name, '天元·六色之理');
    assert.deepEqual([view.upcoming, view.guides[0].note.includes('另一个难度')], [[], true]);
  });
});

describe('打没有攻略的敌人', () => {
  it('说明文字逐词翻译，重要程度给出依据', () => {
    const [shown] = createSession().start(['敵に30回ダメージを与える']).omens;
    assert.deepEqual([shown.original, shown.translation, shown.effect], ['', '对敌方全体造成无属性伤害', '']);
    assert.deepEqual([shown.level.label, shown.level.reason], ['建议解', '没有资料，先当作要解']);
    assert.equal(shown.threat.summary, '没有这一招的伤害资料，挨过一次就会记下来');
    assert.deepEqual(shown.threat.members, []);
  });

  it('挨过一次之后，按当时的伤害判断要不要解', () => {
    const session = createSession();
    session.start(['敵に30回ダメージを与える']);
    const hurt = { cmd: 'super', pos: 0, list: [{ damage: [0, 1, 2, 3].map((pos) => ({ pos, value: 4_000, hp: 30_000 })) }] };
    const [again] = session.attack([hurt, bossTurn], { turn: 6, omens: [omen(['敵に30回ダメージを与える'])] }).omens;
    assert.deepEqual([again.level.label, again.level.reason, again.threat.summary], ['顺手解', '按以前挨打的记录', '都扛得住，最多受到 4,000']);
  });
});
