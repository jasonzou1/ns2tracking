import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { actOf, poseOf } from '../src/core/motion/acts.js';
import { Actor } from '../src/core/motion/actor.js';
import { cardOf, standingOf } from '../src/core/motion/figures.js';
import { readMotion } from '../src/core/motion/read-motion.js';
import { rehearse } from '../src/core/motion/rehearse.js';
import { Scene } from '../src/core/motion/scene.js';
import { hitSpark } from '../src/core/motion/sparks.js';
import { effectFile, npcFile } from './motion-files.js';

const ALLY = { side: 'ally', index: 2 };
const FOE = { side: 'foe', index: 0 };
const NPC = 'npc_3040000000_01';
const NSP = 'nsp_3040000000_01';

const person = (name = NPC) => readMotion(name, npcFile(name))();
const card = () => cardOf('ally', { letter: '主', color: '#fff' });
const pop = (on, kind, more = {}) => ({ on, kind, ...more });
const frame = (kind, { by = null, number = 0, pops = [] } = {}) => ({ kind, title: '', by, number, pops, bars: null });
const tick = (thing, times) => {
  for (let i = 0; i < times; i += 1) thing.tick();
};

describe('一个画面怎么演', () => {
  it('普攻打几下就做几个动作，特效放在被打中的人身上', () => {
    const act = actOf(frame('attack', { by: ALLY, number: 2, pops: [pop(FOE, 'damage', { value: 1 }), pop(FOE, 'damage', { value: 2 }), pop(ALLY, 'charge', { value: 22 })] }));
    assert.deepEqual(act, { by: ALLY, number: 2, struck: [FOE], helped: [ALLY], moves: [['attack', 'short_attack'], ['double', 'attack']], effect: 'hit' });
    assert.deepEqual(actOf(frame('foeAttack', { by: FOE })).moves, [], '不能行动的时候不动');
  });

  it('技能、奥义、特殊技、召唤', () => {
    const played = (kind, by, number) => {
      const { moves, effect } = actOf(frame(kind, { by, number }));
      return [moves[0][0], effect];
    };
    assert.deepEqual(played('skill', ALLY, 1), ['ab_motion', 'skill']);
    assert.deepEqual(played('ca', ALLY, 0), ['mortal_A', 'charge']);
    assert.deepEqual(played('special', FOE, 2), ['mortal_C', 'special']);
    assert.deepEqual(played('summon', ALLY, 0), ['summon', 'call']);
  });

  it('没有人动手的只有被打中的人', () => {
    const { by, moves, effect, struck } = actOf(frame('chain', { pops: [pop(FOE, 'damage', { value: 9 }), pop(null, 'text')] }));
    assert.deepEqual([by, moves, effect, struck], [null, [], null, [FOE]]);
  });

  it('站着的样子看 HP、奥义槽和输赢', () => {
    const first = (who) => poseOf(who)[0];
    assert.equal(first({ side: 'ally', percent: 100 }), 'stbwait');
    assert.equal(first({ side: 'ally', percent: 100, isReady: true }), 'ability');
    assert.equal(first({ side: 'ally', percent: 20, isReady: true }), 'down');
    assert.equal(first({ side: 'ally', percent: 0, hasWon: true }), 'dead');
    assert.equal(first({ side: 'ally', percent: 50, hasWon: true }), 'win');
    assert.deepEqual(['broken', 'overdrive', null].map((mode) => first({ side: 'foe', percent: 100, mode })), ['wait_3', 'wait_2', 'wait']);
  });
});

/** 记下叫动画做了哪些动作。 */
function watch(motion) {
  const played = [];
  const play = motion.play.bind(motion);
  motion.play = (label) => (played.push(label), play(label));
  return played;
}

describe('台上的人', () => {
  it('站着的动作放完一遍再放一遍', () => {
    const motion = person();
    const actor = new Actor('ally', motion);
    actor.stand(['stbwait', 'wait']);
    const played = watch(motion);
    tick(actor, motion.labels.get('wait') * 3);
    assert.deepEqual(played, ['wait', 'wait', 'wait'], '没有的动作不去叫');
    assert.equal(actor.isMoving, true);
  });

  it('连着打几下不等前一下做完，最后一下做完才站回去', () => {
    const motion = person();
    const actor = new Actor('ally', motion);
    const played = watch(motion);
    actor.perform([['attack'], ['double', 'attack']]);
    tick(actor, 10);
    assert.deepEqual(played, ['attack', 'attack']);
    tick(actor, 11);
    assert.equal(actor.isBusy, true);
    tick(actor, 1);
    assert.equal(actor.isBusy, false);
    assert.deepEqual(played.slice(2), ['wait']);
  });

  it('倒下以后停在最后，不再重复', () => {
    const motion = person();
    const actor = new Actor('ally', motion);
    actor.stand(['dead']);
    const played = watch(motion);
    tick(actor, 60);
    assert.deepEqual(played, []);
  });

  it('正在做动作时换了站着的样子，做完再换', () => {
    const motion = person();
    const actor = new Actor('ally', motion);
    const played = watch(motion);
    actor.perform([['damage']]);
    actor.stand(['dead']);
    assert.deepEqual(played, ['damage']);
    tick(actor, 7);
    assert.deepEqual(played, ['damage', 'dead']);
  });

  it('特效叫人换动作：刚开始做的就是它，不重来', () => {
    const motion = person();
    const actor = new Actor('ally', motion);
    const played = watch(motion);
    actor.perform([['mortal_A']]);
    tick(actor, 2);
    actor.change('mortal_A');
    actor.change('不会的动作');
    assert.deepEqual(played, ['mortal_A']);
    actor.change('attack');
    assert.deepEqual(played, ['mortal_A', 'attack']);
  });

  it('脚底对准位置；画得太大的缩小', () => {
    const actor = new Actor('foe', person());
    actor.spot = { x: 200, y: 540 };
    const { left, right, bottom } = { ...actor.look.box };
    assert.ok(Math.abs(actor.anchor.x - (200 - (left + right) / 2)) < 12);
    assert.ok(Math.abs(actor.anchor.y - (540 - bottom)) < 12);
    const huge = { box: { left: -1000, top: -1880, right: 1000, bottom: 0 }, draw() {} };
    const giant = new Actor('foe', huge);
    giant.spot = { x: 200, y: 540 };
    assert.deepEqual(giant.middle, { x: 200, y: 540 - (1880 * 0.2) / 2 });
  });

  it('只有一张图的：平时不用一直画，动手时才动，倒下后停住', () => {
    const actor = new Actor('ally', card());
    assert.equal(actor.isMoving, false);
    actor.perform([['attack'], ['double', 'attack']]);
    assert.equal(actor.isMoving, true);
    tick(actor, 20);
    assert.equal(actor.isMoving, false);
    actor.stand(['dead']);
    assert.equal(actor.isMoving, true);
    tick(actor, 14);
    assert.equal(actor.isMoving, false);
  });
});

/** 一个画面：一名队员、一个敌人；记下发生了什么。 */
function stage() {
  const log = [];
  const scene = new Scene({ onBroken: (thing, error) => log.push(`坏了：${error.message}`) });
  scene.seat(ALLY, 0, () => person());
  scene.seat(FOE, 0, () => cardOf('foe', { letter: '敌', color: '#fff' }));
  const begin = (act, { casts = [], sparks = [] } = {}) => scene.begin(act, { casts, sparks, onHit: () => log.push('打中'), onEnd: () => log.push('演完') });
  const until = (word) => {
    for (let i = 1; i <= 400; i += 1) {
      scene.tick();
      if (log.includes(word)) return i;
    }
    throw new Error(`一直没有「${word}」`);
  };
  return { scene, log, begin, until };
}
const castOf = (scene, name) => ({ name, make: () => readMotion(name, effectFile(name))((cue) => scene.hear(cue)) });
const ca = actOf(frame('ca', { by: ALLY, pops: [pop(FOE, 'damage', { value: 1 })] }));

describe('整个画面', () => {
  it('特效的脚本说打中了，才算打中；特效和动作都做完才算演完', () => {
    const { scene, log, begin, until } = stage();
    begin(ca, { casts: [castOf(scene, NSP)], sparks: [{ on: 'struck', make: () => assert.fail('有特效就不用自己画') }] });
    assert.ok(until('打中') > 10);
    assert.deepEqual(log, ['打中']);
    until('演完');
    assert.deepEqual(log, ['打中', '演完']);
    assert.equal(scene.actors.get('ally:2').isBusy, false);
  });

  it('没有特效：动手后几格就算打中，自己画的光这时才出来', () => {
    const { begin, until } = stage();
    let sparks = 0;
    begin(ca, { sparks: [{ on: 'struck', make: () => ((sparks += 1), hitSpark('#fff')) }, { on: 'helped', make: () => assert.fail('没有帮到谁') }] });
    assert.equal(sparks, 0);
    assert.equal(until('打中'), 6);
    assert.equal(sparks, 1);
    until('演完');
  });

  it('没有人动手的马上算打中', () => {
    const { log, begin } = stage();
    begin(actOf(frame('chain', { pops: [pop(FOE, 'damage', { value: 1 })] })), { sparks: [{ on: 'struck', make: () => hitSpark('#fff') }] });
    assert.deepEqual(log, ['打中']);
  });

  it('跳过：马上打中、演完，都站好', () => {
    const { scene, log, begin } = stage();
    begin(ca, { casts: [castOf(scene, NSP)] });
    tick(scene, 3);
    scene.settle();
    assert.deepEqual(log, ['打中', '演完']);
    assert.equal(scene.actors.get('ally:2').isBusy, false);
    scene.settle();
    assert.equal(log.length, 2);
  });

  it('盖满画面的奥义里已经画着这个人，原来的先藏起来', () => {
    const { scene, begin, until } = stage();
    const actor = scene.actors.get('ally:2');
    begin(ca, { casts: [castOf(scene, `${NSP}_s2`)] });
    assert.equal(actor.isHidden, true);
    until('演完');
    assert.equal(actor.isHidden, false);
    begin(ca, { casts: [castOf(scene, NSP)] });
    assert.equal(actor.isHidden, false);
  });

  it('召唤的两段依次放', () => {
    const { scene, begin, until } = stage();
    const made = [];
    const casts = ['summon_2040000000_01_attack', 'summon_2040000000_01_damage'].map((name) => {
      const { make } = castOf(scene, name);
      return { name, make: () => (made.push(name), make()) };
    });
    begin(actOf(frame('summon', { by: ALLY, pops: [pop(FOE, 'damage', { value: 1 })] })), { casts });
    tick(scene, 5);
    assert.equal(made.length, 1);
    until('演完');
    assert.equal(made.length, 2);
  });

  it('放到一半出错的特效拿掉，别的照常', () => {
    const { scene, log, begin, until } = stage();
    const bad = { length: 50, start() {}, tick: () => { throw new Error('看不懂'); }, draw() {} };
    begin(ca, { casts: [{ name: NSP, make: () => bad }] });
    until('演完');
    assert.deepEqual(log, ['坏了：看不懂', '打中', '演完']);
  });

  it('特效放在哪里', () => {
    const { scene } = stage();
    scene.seat({ side: 'ally', index: 5 }, 1, card);
    const { anchor, spot } = scene.actors.get('ally:2');
    const foe = scene.actors.get('foe:0').spot;
    const other = { side: 'ally', index: 5 };
    const act = (more) => ({ by: ALLY, number: 0, struck: [FOE], helped: [], moves: [], effect: null, ...more });
    const places = (more, cast = { name: 'x' }) => scene.placesOf(act(more), cast).map(({ x, y, delay = 0, isBehind = false }) => [x, y, delay, isBehind]);
    assert.deepEqual(places({ effect: 'hit', number: 3 }), [0, 10, 20].map((delay) => [foe.x, foe.y, delay, false]));
    assert.deepEqual(places({ effect: 'charge' }), [[foe.x, foe.y + 96, 0, true]]);
    assert.deepEqual(places({ effect: 'charge' }, { name: `${NSP}_s3` }), [[0, 0, 0, true]]);
    assert.deepEqual(places({ effect: 'skill' }, { name: 'ab_all_3040000000_01' }), [[0, 0, 0, false]]);
    assert.deepEqual(places({ effect: 'skill' }), [[foe.x, foe.y, 0, false]]);
    assert.deepEqual(places({ effect: 'skill', struck: [], helped: [ALLY] }), [[anchor.x, anchor.y, 0, false]], '强化跟着得到的人');
    assert.deepEqual(places({ effect: 'skill', struck: [] }), [[anchor.x, anchor.y, 0, false]], '什么都没有就在自己身上');
    assert.deepEqual(places({ by: FOE, effect: 'special', struck: [ALLY] }), [[spot.x, spot.y, 0, false]], '打一个人就放在他那里');
    assert.equal(places({ by: FOE, effect: 'special', struck: [ALLY, other] }).length, 1, '打好几个人只放一次');
  });

  it('画的时候敌人在后面，队员站得靠下的在前面', () => {
    const drawn = [];
    const scene = new Scene({ onBroken: (_, error) => assert.fail(error) });
    const look = (name) => () => ({ box: { left: -1, top: -1, right: 1, bottom: 0 }, draw: () => drawn.push(name) });
    scene.seat({ side: 'ally', index: 0 }, 3, look('下'));
    scene.seat({ side: 'ally', index: 1 }, 0, look('上'));
    scene.seat(FOE, 0, look('敌'));
    const context = { save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, globalAlpha: 1 };
    scene.draw(/** @type {any} */ (context));
    assert.deepEqual(drawn, ['敌', '上', '下']);
  });
});

describe('用图片代替', () => {
  it('立绘缩到一样高，脚底在原点', () => {
    const { box } = standingOf('ally', /** @type {any} */ ({}), { x: 0, y: 100, width: 300, height: 800 });
    assert.deepEqual(box, { left: -37.5, top: -200, right: 37.5, bottom: 0 });
  });
  it('敌人的框跟着图的形状，队员的框都一样大', () => {
    const size = ({ box }) => [box.right - box.left, -box.top];
    const image = /** @type {any} */ ({ width: 290, height: 116 });
    assert.deepEqual(size(cardOf('foe', { image, letter: '', color: '' })).map(Math.round), [300, 120]);
    assert.deepEqual(size(cardOf('ally', { image, letter: '', color: '' })), size(card()));
  });
});

describe('排练导入的动画', () => {
  const check = (name, source) => rehearse(readMotion(name, source));

  it('每个动作都走一遍；特效没有动作，从头放到尾', () => {
    const motion = person();
    const { labels, frames, problems, isBlank } = check(NPC, npcFile(NPC));
    assert.deepEqual([labels, problems, isBlank], [[...motion.labels.keys()], [], false]);
    assert.equal(frames, [...motion.labels.values()].reduce((sum, length) => sum + length, 0));
    assert.deepEqual(check(NSP, effectFile(NSP)).labels, []);
    assert.ok(check(NSP, effectFile(NSP)).frames > 10);
  });

  it('放到一半出错的写明是什么；什么都没画的也说出来', () => {
    assert.match(check(NSP, effectFile(NSP).replace('a.mChangeMotion', 'a.nope.mChangeMotion')).problems.join(), /mChangeMotion/);
    const empty = effectFile(NSP).replace('this.instance=new a.ring', 'this.instance=new c.Container');
    assert.equal(check(NSP, empty).isBlank, false, '自己不画，只叫人换动作、跳伤害的特效是正常的');
    const silent = (source) => source.replaceAll('lib/raid/extension', 'lib/sound');
    assert.equal(check(NSP, silent(empty)).isBlank, true);
    const blink = effectFile(NSP).replace('.to({scaleX:2,scaleY:2,rotation:90,alpha:.3},15,c.Ease.get(1))', '');
    assert.equal(check(NSP, silent(blink)).isBlank, false, '只亮一格也算');
  });
});
