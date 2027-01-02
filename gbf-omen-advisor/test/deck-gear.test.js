/** 编队页上的武器、召唤石对上资料库里的哪一件、哪一种。技能的名字和说明照游戏里的日文写。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ABSENT, entryIn, listedId, measuredId, measuresIn, optionsIn, plainId, withOptions } from '../src/core/library/listed.js';
import { matchWeapon } from '../src/core/library/match-weapon.js';
import { readSummon, stageAt } from '../src/core/library/read-summons.js';
import { unlistedId, unlistedIn, weaponKind } from '../src/core/library/unlisted.js';
import { slotsOf } from '../src/core/library/weapon-slots.js';
import { keyOf } from '../src/data/key-skills.js';
import { openLibrary } from '../src/panel/library.js';

const { library } = await openLibrary();

describe('编号', () => {
  it('资料库里的哪一件、选了第几种、实际的数值，都写在编号里', () => {
    const id = measuredId('weapons', listedId('Ixaba', [1, 0, ABSENT]), { level: 150, attack: 3_120, hp: null });
    assert.equal(id, 'lib:Ixaba#1.0.-1@150..3120.');
    assert.deepEqual([entryIn(id), optionsIn(id), measuresIn('weapons', id)], ['Ixaba', [1, 0, ABSENT], { level: 150, attack: 3_120 }]);
    assert.equal(withOptions(id, [0, 2]), 'lib:Ixaba#0.2@150..3120.', '换一种技能，数值照旧');
    assert.equal(withOptions(listedId('Ixaba'), [0, 2]), 'lib:Ixaba#0.2');
  });

  it('一项都不知道就不写；不是资料库里的也能写', () => {
    assert.equal(measuredId('summons', 'own:2040000001', { stage: null, attack: undefined }), 'own:2040000001');
    const own = measuredId('characters', 'own:3040000001', { hp: 2_000 });
    assert.deepEqual([own, plainId(own), entryIn(own), measuresIn('characters', own)], ['own:3040000001@..2000', 'own:3040000001', null, { hp: 2_000 }]);
  });

  it('资料库里没有的，名字、属性也写在编号里', () => {
    const id = unlistedId({ id: '1040999000', name: '新しい剣：改@#', element: 'fire' });
    assert.deepEqual(unlistedIn(plainId(measuredId('weapons', id, { attack: 1 }))), { gameId: '1040999000', element: 'fire', name: '新しい剣：改@#' });
    assert.deepEqual([unlistedIn('lib:Ixaba'), unlistedIn(unlistedId({ id: '1', name: '' })).element], [null, '']);
  });

  it('武器的种类看编号的第五位，和资料库里写的全都一样', () => {
    const all = library.search('weapons', '', { limit: Infinity }).entries.filter(({ gameId }) => gameId);
    assert.ok(all.length > 2_000);
    assert.deepEqual(all.filter(({ gameId, kind }) => weaponKind(gameId) !== kind).map(({ id }) => id), []);
  });
});

describe('自己选的技能写成几个字', () => {
  const OPUS = '1040017000';
  const DRACONIC = '1040811900';
  const key = (id, ...skills) => keyOf(id, skills.map(([slot, name, text = '']) => ({ slot, name, text })));

  it('只有装了钥匙才会有的名字，哪把武器都算', () => {
    assert.equal(key(OPUS, [2, 'ガンマ・リベレイション・アーテル II'], [3, '機炎方陣・渾身III']), '奥义上限、浑身');
    assert.equal(key('1040000001', [2, 'スカンデレ・アッグレシオ'], [3, 'フルゴル・フォルティス']), '普攻上限、伤害上限');
    assert.equal(key('1040000001', [3, 'Godflair II']), '技能伤害');
  });

  it('和普通技能同名的，只认终末武器的第三格、天星武器的第二格', () => {
    assert.equal(key('1040000001', [1, '紅蓮の背水'], [3, '紅蓮の渾身']), '');
    assert.equal(key(OPUS, [1, '紅蓮の神威']), '');
    assert.equal(key(OPUS, [3, '？', '火属性キャラの攻撃力上昇(中)/クリティカル確率上昇(中)']), '暴击');
    assert.equal(key(DRACONIC, [2, '六竜の護り', '味方全体の水属性ダメージ軽減']), '减水伤');
    assert.equal(key(DRACONIC, [2, 'x', 'Boost to DEF'], [1, 'x', 'Fire DMG reduction']), '防御');
  });
});

describe('武器技能选的是哪一种', () => {
  const OPUS = 'Scythe_of_Renunciation';
  const ULTIMA = 'Ultima_Sword_(Fire)';
  const DRACONIC = 'Draconic_Blade';
  /** 只看一格：认成了哪个，不确定是空的。 */
  function pick(weapon, slot, name, text = '') {
    const slots = slotsOf(library.read('weapons', weapon).skills);
    const { options, unsure } = matchWeapon({ skills: [{ slot, name, text }], level: 150 }, slots);
    return unsure.includes(slot) ? '' : slots[slot - 1][options[slot - 1]].name;
  }
  const picks = (weapon, slot, cases) => {
    for (const [name, text, wanted] of cases) {
      if (name) assert.match(pick(weapon, slot, name, text), wanted, `${name}：${text}`);
      // 名字认不出来时，只靠说明。
      if (text) assert.match(pick(weapon, slot, '？', text), wanted, text);
    }
  };

  it('终末武器的第二格、第三格', () => {
    for (const [name, wanted] of [['アルファ・リベレイション', /^α/], ['ベータ・リベレイション', /^β/], ['ガンマ・リベレイション・アーテル II', /^γ/], ['デルタ・リベレイション・パリドス', /^Δ/]]) assert.match(pick(OPUS, 2, name), wanted);
    picks(OPUS, 3, [
      ['機炎方陣・渾身III', '火属性キャラのHPが多いほど攻撃力が上昇(大)', /Stamina/],
      ['機炎方陣・背水III', 'HPが少ないほど攻撃力が上昇(大)', /Enmity/],
      ['機炎方陣・三手II', '火属性キャラの連続攻撃確率上昇(中)', /Trium/],
      ['機炎方陣・進境III', 'キャラの属性攻撃力が上昇(大)', /Progression/],
      ['', '火属性キャラの攻撃力上昇(中)/クリティカル確率上昇(中)', /Celere/],
      ['', '火属性キャラの攻撃力と最大HPが上昇(中)', /Majesty/],
      ['', '火属性キャラの奥義性能UP(大)/チェインバースト性能UP(大)', /Glory/],
      ['狡知の誘惑', 'バトル開始時に様々な強化効果/最大HP-30%', /Cunning Temptation/],
      ['禁忌の果実', '奥義性能UP/奥義発動時にダメージを受ける', /Forbidden Fruit/],
      ['邪悪と罪', '自分のHPが50%以下の時、ターン終了時敵全体に無属性ダメージ/毎ターンダメージを受ける', /Wicked Conduct/],
      ['虚偽と詐術', '自属性追撃効果/奥義ゲージ上昇量大幅DOWN', /Deceitful Fallacy/],
      ['', '通常攻撃の与ダメージUP', /Ruination/],
      ['', 'アビリティの与ダメージUP', /Honing/],
      ['', '奥義の与ダメージUP', /Fathoms/],
    ]);
  });

  it('究极武器的三格：大小不一样的也分得开', () => {
    picks(ULTIMA, 1, [
      ['グラディウス・ビス', '剣得意キャラの攻撃力と最大HP上昇(大)/連続攻撃確率上昇(大)', /Parity/],
      ['', '剣得意キャラの攻撃力上昇(特大)/最大HP上昇(大)', /Dominion/],
      ['', '剣得意キャラの攻撃力上昇(大)/最大HP上昇(特大)', /Utopia/],
      ['', '剣得意キャラの攻撃力と最大HP上昇(大)', /Rubell/],
    ]);
    picks(ULTIMA, 2, [['スカンデレ・アッグレシオ', '通常攻撃のダメージ上限上昇', /Aggressio/], ['スカンデレ・カテーナ', 'チェインバーストのダメージ上限上昇', /Catena/]]);
    picks(ULTIMA, 3, [['フルゴル・インペトゥス', '有利な属性の敵に対して与ダメージUP', /Impetus/], ['フルゴル・エーラーティオ', '奥義ゲージ上昇量UP', /Elatio/]]);
  });

  it('天星武器的第二格看减哪种伤；方阵和神石同名的技能看有没有写「方陣」', () => {
    picks(DRACONIC, 2, [['', '味方全体の防御力上昇', /True Dragon/], ['', '味方全体の火属性ダメージ軽減', /Vermillion/], ['', '闇属性ダメージを軽減', /Black/]]);
    const text = '光属性キャラの攻撃力と最大HPが上昇(大)';
    assert.deepEqual([pick(DRACONIC, 3, '天光の神威', text), pick(DRACONIC, 3, '騎解方陣・神威III', text)], ["Zion's Majesty", "Knightcode's Majesty III"]);
  });

  const choice = (name, text = '', more = {}) => ({ name, text, ...more });
  const match = (weapon, ...slots) => matchWeapon({ level: 150, awakeningLevel: 0, ...weapon }, slots);

  it('英文版的名字直接比；看不出是哪种就不猜，写明是第几格', () => {
    const slot = [choice('Gauph Aggressio', 'Boost to NA DMG cap'), choice('Gauph Facultas', 'Boost to skill DMG cap')];
    assert.deepEqual(match({ skills: [{ slot: 1, name: 'Gauph Facultas', text: '' }] }, slot), { options: [1], unsure: [], weaker: [] });
    assert.deepEqual(match({ skills: [{ slot: 1, name: '謎の技', text: '不思議な効果' }] }, slot), { options: [0], unsure: [1], weaker: [] });
  });

  it('只有一种的那格不用认；没解锁的那格不算；一个技能都没读到时当作都有', () => {
    const [might, key] = [[choice("Inferno's Might", 'Big boost to ATK')], [choice('A'), choice('B')]];
    assert.deepEqual(match({ skills: [{ slot: 1, name: '紅蓮の攻刃', text: '攻撃力上昇(大)' }] }, might, key), { options: [0, ABSENT], unsure: [], weaker: [] });
    assert.deepEqual(match({ skills: [] }, might, key), { options: [], unsure: [2], weaker: [] });
  });

  it('只有升级前后的，看名字后面的罗马数字', () => {
    const pair = [choice('Rightway Pathfinder II'), choice('Rightway Pathfinder')];
    assert.deepEqual(['光の導き手II', '光の導き手', '？'].map((name) => match({ skills: [{ slot: 1, name, text: '' }] }, pair).options[0]), [0, 1, 1]);
    // 编队页上写着 III，资料库里没有的，用升级之后的。
    assert.deepEqual(match({ skills: [{ slot: 1, name: '光の導き手III', text: '' }] }, pair), { options: [0], unsure: [], weaker: [] });
  });

  it('比资料库里的小一号，说明武器没练满', () => {
    const might = [choice("Inferno's Might II", 'Massive boost to ATK'), choice("Inferno's Might", 'Big boost to ATK')];
    assert.deepEqual(match({ skills: [{ slot: 1, name: '紅蓮の攻刃', text: '攻撃力上昇(中)' }] }, might), { options: [1], unsure: [], weaker: [1] });
    assert.deepEqual(match({ skills: [{ slot: 1, name: '紅蓮の攻刃II', text: '攻撃力上昇(特大)' }] }, might), { options: [0], unsure: [], weaker: [] });
  });

  it('第四格编队页上不一定写，照等级和觉醒看解锁了没有', () => {
    const three = [1, 2, 3].map((slot) => ({ slot, name: 'x', text: '' }));
    const slots = (text) => [[choice('A')], [choice('B')], [choice('C')], [choice('D', text)]];
    const fourth = (text, more) => match({ skills: three, ...more }, ...slots(text)).options[3];
    const [byLevel, byAwakening] = ['Boost to ATK (Unlocks at level 230)', 'Boost to ATK (Unlocks at Awakening lvl 15)'];
    assert.deepEqual([fourth(byLevel, { level: 200 }), fourth(byLevel, { level: 230 }), fourth(byLevel, { level: null })], [ABSENT, 0, ABSENT]);
    assert.deepEqual([fourth(byAwakening, { awakeningLevel: 14 }), fourth(byAwakening, { awakeningLevel: 15 })], [ABSENT, 0]);
  });
});

describe('召唤石突破到了哪个阶段', () => {
  it('超越之后每 10 级一段，不知道几级的当作第 1 段', () => {
    assert.deepEqual([[3, 100], [5, 200], [6, 210], [6, 239], [6, 250], [6, null]].map(([stars, level]) => stageAt(stars, level)), [3, 5, 6, 8, 10, 6]);
  });

  const AGNI = {
    aura: "3★: 120% boost to Fire's, Hellfire's, and Inferno's weapon skills. 5★: 150% boost to Fire's, Hellfire's, and Inferno's weapon skills. 6★ (Level 230): 160% boost to Fire's, Hellfire's, and Inferno's weapon skills. Sub Aura 6★ (Level 210): 10% boost to Fire allies' Fire ATK and HP.",
    call: '0★: Massive Fire damage to all foes. Cooldown: 9 turns. 3★: (no separate effect listed on page). 5★: 400% Fire damage to all foes. Cooldown: 7 turns.',
  };
  const at = (stage) => {
    const { aura, subAura, call } = readSummon(AGNI, {}, stage);
    return [aura.lines[0].normal, subAura.lines.length, call.recast, call.effects[0].multiplier];
  };
  it('加护和召唤照实际的阶段取，没到的不算；没写阶段就是练到最高', () => {
    assert.deepEqual([at(3), at(4), at(5), at(6), at(8), at(undefined)], [[120, 0, 9, undefined], [120, 0, 9, undefined], [150, 0, 7, 400], [150, 1, 7, 400], [160, 1, 7, 400], [160, 1, 7, 400]]);
  });
  it('资料从更高的阶段写起的，还没到也用最早的那个', () => assert.deepEqual(at(0).slice(0, 2), [120, 0]));

  it('资料库按游戏编号找；几个版本写在一页的，几个编号都是它', () => {
    const { entries } = library.search('summons', 'Agni', { limit: 5 });
    const agni = entries.find(({ id }) => id === 'Agni');
    assert.equal(library.byGameId('summons', agni.gameId).id, 'Agni');
    assert.equal(library.byGameId('weapons', '9'), null);
    assert.notDeepEqual(library.read('summons', 'Agni', 3).aura, library.read('summons', 'Agni').aura);
  });
});
