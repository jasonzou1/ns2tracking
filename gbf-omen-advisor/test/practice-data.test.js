import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BONUSES } from '../src/core/damage/bonuses.js';
import { ELEMENTS, matchupOf, REAL_ELEMENTS, weakTo } from '../src/core/elements.js';
import { describeEffect, EFFECT_TYPES, effectRule, TARGETS } from '../src/core/practice/effects.js';
import { keysOf, libraryFoe, phaseAt } from '../src/core/practice/foes.js';
import { interpretOmenText } from '../src/core/practice/omen-text.js';
import { completeCharacter, completeSkill, profileRule, readPack, SKILL_TYPES } from '../src/core/practice/pack.js';
import { check, list, number, object, optional, text } from '../src/core/practice/schema.js';
import { readCallText, readSkillText } from '../src/core/practice/skill-text.js';
import { EXTRA_MODS } from '../src/core/practice/mods.js';
import { FLAGS, RANDOM_BAD, RANDOM_GOOD, STATUS_BOOK } from '../src/core/practice/status-book.js';
import { BOSS_PROFILES } from '../src/data/boss-profiles.js';
import { LIBRARY } from '../src/data/library.js';
import { SAMPLE_PACK } from '../src/data/practice-samples.js';
import { packOf, plainBoss, plainUnit } from './practice-arena.js';

const describeAll = (effects) => effects.map((effect) => describeEffect(check(effectRule, effect, '').value));

describe('属性', () => {
  it('四种属性循环克制，光暗互克', () => {
    assert.deepEqual(['wind', 'earth', 'water', 'fire'].map((element) => matchupOf('fire', element)), ['strong', 'even', 'weak', 'even']);
    assert.equal(matchupOf('light', 'dark'), 'strong');
    assert.equal(matchupOf('dark', 'light'), 'strong');
    assert.equal(matchupOf('none', 'dark'), 'plain');
  });

  it('每种属性都正好克制一种', () => {
    assert.deepEqual(new Set(REAL_ELEMENTS.map(weakTo)), new Set(REAL_ELEMENTS));
    assert.equal(weakTo('none'), 'none');
    assert.equal(new Set(Object.values(ELEMENTS).map(({ id }) => id)).size, 7);
  });
});

describe('状态表', () => {
  it('用到的数值项目和特殊作用都有定义', () => {
    for (const [id, { mods = {}, flat = {}, flags = [], foeFlags = [], label, turns }] of Object.entries(STATUS_BOOK)) {
      for (const key of Object.keys({ ...mods, ...flat })) assert.ok(EXTRA_MODS[key] || BONUSES[key], `${id} 的 ${key}`);
      for (const flag of [...flags, ...foeFlags]) assert.ok(FLAGS[flag], `${id} 的 ${flag}`);
      assert.ok(label && turns !== undefined, id);
    }
  });

  it('每种特殊作用都有状态会带来', () => {
    const used = new Set(Object.values(STATUS_BOOK).flatMap(({ flags = [] }) => flags));
    // 「FC 的弱体不限次数」只有常驻的被动会带来，其余几种只有角色自己的状态会带来。
    assert.deepEqual(Object.keys(FLAGS).filter((flag) => !used.has(flag)), ['noNormal', 'noAttackCharge', 'harmless', 'withShield', 'paysLevel', 'fatalEndless']);
  });

  it('随机状态都是对应的那一类', () => {
    assert.ok(RANDOM_BAD.every((id) => STATUS_BOOK[id].side === 'bad'));
    assert.ok(RANDOM_GOOD.every((id) => STATUS_BOOK[id].side === 'good'));
  });
});

describe('资料的检查', () => {
  const rule = object({ name: text, hp: number({ min: 1 }), tags: optional(list(text), []) });

  it('没写的项目补上默认值', () => {
    assert.deepEqual(check(rule, { name: '甲', hp: 5 }, '资料'), { value: { name: '甲', hp: 5, tags: [] }, problems: [] });
  });

  it('一次说出全部问题和位置', () => {
    const { problems } = check(list(rule), [{ name: '甲', hp: 0 }, { hp: '10', tag: 1 }], '角色');
    assert.deepEqual(problems, [
      '角色第 1 个「甲」 的 hp：不能小于 1',
      '角色第 2 个：没有「tag」这个项目，可以用：name、hp、tags',
      '角色第 2 个 的 name：没有填',
      '角色第 2 个 的 hp：要填数字',
    ]);
  });
});

describe('效果的写法', () => {
  it('每种效果都能用一句话说明', () => {
    const samples = {
      damage: { multiplier: 300, hits: 2, cap: 500_000, element: 'fire' },
      status: { status: 'atkDown', target: 'foe', value: 25, turns: 3, rate: 80 },
      randomStatus: { side: 'bad', count: 2 },
      heal: { percent: 20, cap: 2_000 },
      revive: {},
      charge: { amount: 30 },
      recast: { amount: -2 },
      dispel: { count: 99 },
      cleanse: { count: 1 },
      shorten: { turns: 2, perHit: true },
      cast: { skill: 2 },
      gauge: { amount: 10 },
      ct: { amount: -1 },
      summonRecast: { amount: 99 },
      level: { name: '灭焰', amount: 1 },
      remove: { status: 'cut' },
      extend: { turns: 2, side: 'good' },
      spend: { status: 'crest', element: 'fire', count: 2 },
      encore: { times: 1 },
      group: { title: '某技能', when: { status: 'crest', level: { min: 3 } }, effects: [{ type: 'heal', percent: 5 }] },
      auto: { on: 'ca' },
      potion: { kind: 'green', count: 1 },
      remark: { text: '补充说明' },
      repeat: { turns: 3, effects: [{ type: 'heal', percent: 5 }] },
      oneOf: { effects: [{ type: 'status', status: 'atkDown', target: 'foe', value: 25 }, { type: 'status', status: 'defDown', target: 'foe', value: 25 }] },
      note: { text: '某种机制' },
    };
    for (const type of Object.keys(EFFECT_TYPES)) {
      const { value, problems } = check(effectRule, { type, ...samples[type] }, type);
      assert.deepEqual(problems, []);
      assert.ok(!/undefined|NaN|null/.test(describeEffect(value)), describeEffect(value));
    }
  });

  it('说明里写明对象、条件和数值', () => {
    assert.deepEqual(
      describeAll([
        { type: 'status', status: 'atkUp', target: 'party', value: 30 },
        { type: 'status', status: 'burn', target: 'foe' },
        { type: 'heal', target: 'random', people: 2, percent: 30, when: { hpBelow: 50, chance: 40 } },
        { type: 'status', status: 'elementCut', target: 'self', element: 'dark', value: 50, when: { level: { name: '灭焰', min: 3 } } },
      ]),
      [
        '我方全体：攻击 UP 30%，3 回合',
        '敌人：灼热（每回合约 5,000），3 回合',
        'HP 50% 以下、40% 几率，随机 2 名队员：回复最大 HP 的 30%',
        '「灭焰」3 以上，自身：暗属性减伤 50%，1 回合',
      ],
    );
  });

  it('只对一部分队员有效、按级数和条件变强的，也写清楚', () => {
    assert.deepEqual(
      describeAll([
        { type: 'status', status: 'stamina', target: 'party', among: 'fire', value: 30, seconds: 180 },
        { type: 'status', status: 'armored', target: 'others', among: 'draph', value: 70, amount: 40, turns: 2 },
        { type: 'damage', multiplier: 400, cap: 500_000, grow: { status: 'crest', element: 'fire', hits: 5 }, variants: [{ when: { foeStatus: 'burn' }, multiplier: 600 }] },
        { type: 'spend', status: 'crest', element: 'fire', count: 99 },
        { type: 'recast', amount: -99, skill: 2, when: { spend: { status: 'crest', element: 'fire', count: 3 } } },
        { type: 'recast', amount: -1, kind: 'heal', when: { status: 'crest', element: 'fire', level: { min: 0, max: 0 } } },
        { type: 'encore', times: 1, when: { cast: 3, foeDebuffs: 4 } },
      ]),
      [
        '我方全体（火属性）：浑身 15～30%（HP 越高越强），180 秒',
        '其他队员（角族）：有几率减伤 70% 几率减少 40%，2 回合',
        '敌人：造成 400% 伤害（每次上限约 500,000），按「火属性刻印」的级数增加，最多 5 次，敌人有「灼热」时倍率变成 600%',
        '自身：消耗全部「火属性刻印」',
        '消耗 3 级「火属性刻印」，自身：第 2 个技能立刻可用',
        '没有「火属性刻印」时，自身：回复技能间隔 -1 回合',
        '敌人有 4 个以上弱体时、第 3 次使用起，以上效果再发动 1 次',
      ],
    );
  });

  it('写错的种类和对象会指出来', () => {
    assert.match(check(effectRule, { type: 'boom' }, '效果').problems[0], /不认识的效果「boom」/);
    assert.match(check(effectRule, { type: 'heal', target: 'cat' }, '效果').problems[0], new RegExp(`不认识「cat」.*${Object.keys(TARGETS)[0]}`));
  });
});

describe('预兆的文字说明 → 效果', () => {
  const read = (words) => {
    const { effects, unknown } = interpretOmenText(words);
    return [...describeAll(effects), ...unknown.map((left) => `? ${left}`)];
  };

  it('没写对象时作用在被打中的人身上，写了「全体」就是全队', () => {
    assert.deepEqual(read('灼热、奥义槽 -30%'), ['被打中的队员：灼热 约 5%，3 回合', '被打中的队员：奥义槽 -30%']);
    assert.deepEqual(read('全体消除 2 个强化'), ['我方全体：消除 2 个强化']);
  });

  it('策略库里绝大部分说明都认得出来', () => {
    const texts = new Set(LIBRARY.flatMap(({ omens }) => omens.map(({ effect }) => effect).filter(Boolean)));
    const partly = [...texts].filter((words) => interpretOmenText(words).unknown.length > 0);
    assert.ok(texts.size > 250);
    assert.ok(partly.length <= 41, `有 ${partly.length} 条没认全`);
    const rule = list(effectRule);
    for (const words of texts) assert.deepEqual(check(rule, interpretOmenText(words).effects, words).problems, []);
  });
});

describe('技能的文字说明 → 效果', () => {
  const read = (words, type) => describeAll(completeSkill({ name: '技能', text: words, type }).effects);

  it('日文', () => {
    assert.deepEqual(read('敵に3回風属性ダメージ/敵の攻撃/防御DOWN', 'damage').map((line) => line.replace(/（没写倍率.*/, '')), [
      '敌人：造成 3 次 200% 风属性伤害',
      '敌人：攻击下降 约 25%，180 秒',
      '敌人：防御下降 约 25%，180 秒',
    ]);
    assert.deepEqual(read('味方全体に全属性ダメージ70%カット効果/弱体耐性UP', 'buff'), ['我方全体：全属性减伤 70%，1 回合', '我方全体：弱体耐性 UP 约 50%，3 回合']);
    assert.deepEqual(read('自分の奥義ゲージ30%UP/必ずトリプルアタック', 'buff'), ['自身：奥义槽 +30%', '自身：必定三连击，1 回合']);
  });

  it('多次行动、只对一种属性的队员有效的、一级一级叠的弱体', () => {
    assert.deepEqual(read('自分以外の水属性キャラがターン進行時に攻撃行動を2回行う/追撃効果', 'buff'), ['其他队员（水属性）：再行动，1 回合', '其他队员（水属性）：追击 约 30%，3 回合']);
    assert.deepEqual(read('主人公に3回攻撃効果/味方全体に乱撃(6ヒット)効果/与ダメージ上昇(最大50000)', 'buff'), ['主角：攻击三轮，1 回合', '我方全体：乱击 6 段，1 回合', '我方全体：与伤加算 50,000，3 回合']);
    assert.deepEqual(read('敵の全ての攻撃を回避/かばう効果(全体)', 'buff'), ['自身：完全回避，1 回合', '自身：全体援护，1 回合']);
    assert.deepEqual(read('自分のHPが最大値になり弱体効果を全回復', 'heal'), ['自身：回复最大 HP 的 100%', '自身：清除全部弱体']);
    assert.deepEqual(read('敵に氷結Lvが1上昇(最大10)', 'debuff'), ['敌人：冰冻等级 +1 级（每级二连率、三连率 -2%），180 秒']);
  });

  it('无敌、回避：写了次数就挡那么多次，没写的整回合都有效', () => {
    assert.deepEqual(read('味方全体に被ダメージ無効/敵の全ての攻撃を回避(1回)', 'buff'), ['我方全体：伤害无效，1 回合', '我方全体：完全回避，1 次']);
    assert.deepEqual(read('自分に被ダメージ無効(2回)効果(3ターン)', 'buff'), ['自身：伤害无效，2 次，3 回合']);
  });

  it('「合計」写的是全部加起来的倍率', () => {
    const [{ hits, multiplier }] = readSkillText('敵に10回合計20倍ダメージ', SKILL_TYPES.damage);
    assert.deepEqual([hits, multiplier], [10, 200]);
  });

  it('FC 槽、奥义再发动；条件说不准的补充整段写进「没模拟」', () => {
    assert.deepEqual(read('味方全体に奥義再発動(1回)/フェイタルチェインゲージUP(100%)', 'buff'), ['我方全体：奥义再发动', 'FC 槽 +100%']);
    assert.deepEqual(read('自分に追撃効果◆回避時に敵に4回光属性ダメージ/暗闇効果', 'buff'), ['自身：追击 约 30%，3 回合', '没模拟：回避時に敵に4回光属性ダメージ/暗闇効果']);
    assert.deepEqual(read('自分に二兎追走効果◆効果中、再攻撃効果/通常攻撃時に敵に4回光属性ダメージ', 'buff'), [
      '没模拟：自分に二兎追走効果',
      '自身：再行动，1 回合',
      '没模拟：効果中、再攻撃効果/通常攻撃時に敵に4回光属性ダメージ',
    ]);
  });

  it('召唤的说明没提到伤害就不打伤害，也不管怎么召唤', () => {
    assert.deepEqual(describeAll(readCallText('味方全体のアビリティ再使用間隔を1ターン短縮　◆再召喚不可/参戦者が合体召喚不可')), ['我方全体：技能间隔 -1 回合']);
    assert.match(describeAll(readCallText('水属性9回ダメージ/味方全体の攻撃力UP'))[0], /^敌人：造成 9 次 .*水属性伤害$/);
  });

  it('汉化文字', () => {
    assert.deepEqual(read('我方全体攻击UP/获得追击效果/清除全部弱体', 'buff'), ['我方全体：攻击 UP 约 20%，3 回合', '我方全体：追击 约 30%，3 回合', '我方全体：清除全部弱体']);
  });

  it('攻略站的英文写了数值就照写的算', () => {
    assert.deepEqual(read('600% Wind damage to a foe (Damage cap: ~630,000)./Inflict 30% DEF Down (90s).', 'damage'), [
      '敌人：造成 600% 风属性伤害（每次上限约 630,000）',
      '敌人：防御下降 30%，90 秒',
    ]);
    assert.deepEqual(read('All allies gain 30% ATK Up (4 turns) / 70% DMG Cut (1 turn) and Veil.', 'buff'), [
      '我方全体：攻击 UP 30%，4 回合',
      '我方全体：全属性减伤 70%，1 回合',
      '我方全体：弱体无效，1 回合',
    ]);
  });

  it('红技能一定打伤害，绿技能一定回复；认不出的句子会说出来', () => {
    assert.equal(readSkillText('敵の攻撃DOWN', SKILL_TYPES.damage)[0].type, 'damage');
    assert.equal(readSkillText('なにか', SKILL_TYPES.heal)[0].type, 'heal');
    assert.deepEqual(read('変身する', 'buff'), ['没模拟：変身する']);
  });

  it('推测出来的效果都符合格式', () => {
    const texts = ['敵全体に4倍水属性ダメージ', '味方全体のHPを回復', '敵に灼熱・毒・暗闇効果', '自分に全体かばう効果', '敵の強化効果を2つ無効化'];
    for (const [i, words] of texts.entries()) assert.deepEqual(check(list(effectRule), readSkillText(words, (i % 4) + 1), words).problems, []);
  });
});

describe('资料包', () => {
  it('自带的示例没有问题', () => {
    const { pack, problems } = readPack(SAMPLE_PACK);
    assert.deepEqual(problems, []);
    assert.ok(pack.characters.length >= 6 && pack.weapons.length >= 36 && pack.summons.length >= 18);
    assert.ok([...pack.characters, ...pack.weapons, ...pack.summons].every(({ name }) => name.startsWith('示例')));
  });

  it('只写名字和说明也能用，其余按常见的补', () => {
    const { pack } = readPack(packOf({ characters: [{ id: 'a', name: '甲', skills: [{ name: '一', text: '敵に風属性ダメージ' }] }] }));
    const [{ attack, da, ca, skills }] = pack.characters;
    assert.deepEqual([attack, da, ca.multiplier > 0, skills[0].isGuessed], [10_000, 7, true, true]);
    assert.equal(skills[0].effects[0].element, 'wind');
  });

  it('不是资料包的文件不收', () => {
    for (const json of [null, [], {}, { format: '别的' }]) assert.equal(readPack(json).pack, null);
  });

  it('重复的编号、不存在的状态和计数都报出来', () => {
    const { pack, problems } = readPack(
      packOf({
        characters: [plainUnit('甲', { skills: [{ name: '一', effects: [{ type: 'status', status: 'atkup' }] }] }), plainUnit('甲')],
        bosses: [
          plainBoss({
            rules: [{ on: 'cancelled', omens: ['没有的预兆'], effects: [] }],
            omens: [
              { name: '一', when: { type: 'level', name: '没有的计数', at: 3 }, cancel: null },
              { name: '二', when: { type: 'after', name: '三' }, cancel: null },
            ],
          }),
        ],
      }),
    );
    assert.equal(pack, null);
    assert.deepEqual(problems, [
      '角色「甲」的编号「甲」和前面的重复',
      '角色「甲」：没有「atkup」这种状态',
      'Boss「木桩」：没有叫「没有的预兆」的预兆',
      'Boss「木桩」：没有叫「三」的预兆',
      'Boss「木桩」：没有叫「没有的计数」的计数，先在 marks 里写上，或者用效果让它增加',
    ]);
  });

  it('可以自己定义状态', () => {
    const { problems } = readPack(
      packOf({
        statuses: { 龙威: { label: '龙威', side: 'good', mods: { attack: 1 }, value: 50 } },
        characters: [plainUnit('甲', { skills: [{ name: '一', effects: [{ type: 'status', status: '龙威' }] }] })],
      }),
    );
    assert.deepEqual(problems, []);
  });

  it('角色没写的部分补齐', () => {
    assert.deepEqual(completeCharacter({ id: 'a', name: '甲', attack: 1, hp: 1 }).skills, []);
  });
});

describe('Boss 的练习场资料', () => {
  const foes = LIBRARY.map(libraryFoe);

  it('策略库的每个 Boss 都有，写法没有问题', () => {
    assert.deepEqual(new Set(Object.keys(BOSS_PROFILES)), new Set(LIBRARY.map(({ id }) => id)));
    for (const [id, profile] of Object.entries(BOSS_PROFILES)) assert.deepEqual(check(profileRule, profile, id).problems, [], id);
  });

  it('提到的预兆都存在', () => {
    for (const { id, omens } of LIBRARY) {
      const keys = keysOf(omens.map(({ zh }) => zh));
      const names = new Set([...keys, ...omens.map(({ zh }) => zh)]);
      const { omens: patches = {}, rules = [], locks = [] } = BOSS_PROFILES[id];
      const mentioned = [...Object.keys(patches), ...rules.flatMap((rule) => rule.omens ?? []), ...locks.map(({ until }) => until)];
      assert.deepEqual(mentioned.filter((name) => !names.has(name)), [], id);
    }
  });

  it('接在别的预兆后面的，都找得到是哪一个', () => {
    for (const { id, moves } of foes) {
      for (const trigger of moves.flatMap(({ when }) => when).filter(({ type }) => type === 'after')) {
        assert.ok(trigger.priors.length > 0 && trigger.priors.every((index) => moves[index]), id);
      }
    }
  });

  it('只有少数预兆要手动触发，没模拟的部分都写了出来', () => {
    const moves = foes.flatMap((foe) => foe.moves);
    assert.ok(moves.length > 300);
    assert.ok(moves.filter(({ when }) => when.some(({ type }) => type === 'special')).length <= 3);
    assert.ok(moves.filter(({ unknown }) => unknown.length > 0).length <= 21);
  });

  it('不可能免疫预兆要求附加的弱体', () => {
    for (const { id, moves, immune } of foes) {
      const required = moves.flatMap(({ variants }) => variants.flat().flatMap(({ statuses = [] }) => statuses));
      assert.deepEqual(required.filter((status) => immune.includes(status)), [], id);
    }
  });

  it('同名的预兆带编号', () => {
    assert.deepEqual(keysOf(['净土', '神击', '净土']), ['净土#1', '神击', '净土#2']);
  });

  it('HP 降低之后换打法', () => {
    const horus = foes.find(({ id }) => id === 'horus');
    assert.deepEqual([phaseAt(horus, 80).ct, phaseAt(horus, 80).normal.target], [2, 'random']);
    assert.deepEqual([phaseAt(horus, 50).ct, phaseAt(horus, 50).normal.target, phaseAt(horus, 50).attack], [1, 'all', 7_250]);
  });

  it('没有资料的数值会注明是假设的', () => {
    assert.ok(foes.find(({ id }) => id === 'grani').assumed.includes('属性'));
    assert.ok(!foes.find(({ id }) => id === 'horus').assumed.includes('普攻伤害'));
  });
});
