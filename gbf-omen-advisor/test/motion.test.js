import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Ease } from '../src/core/motion/ease.js';
import { Clip, Toolbox } from '../src/core/motion/nodes.js';
import { readMotion } from '../src/core/motion/read-motion.js';
import { Open, runScript, ScriptError } from '../src/core/motion/script.js';
import { decodePath, Pen } from '../src/core/motion/shapes.js';
import { surroundings } from '../src/core/motion/surroundings.js';
import { effectFile, npcFile } from './motion-files.js';
import { Recorder } from './motion-recorder.js';

const NPC = 'npc_9990000000_01';
const NSP = 'nsp_9990000000_01';
/** 同样的文件用原版 CreateJS 1.0.0 放一遍，每一格画了什么、脚本叫游戏做了什么。 */
const GOLDEN = JSON.parse(readFileSync(new URL('./motion-golden.json', import.meta.url), 'utf8'));

const picture = { width: 200, height: 200 };
function drawnBy(motion) {
  const recorder = new Recorder();
  motion.draw(/** @type {any} */ (recorder), () => picture);
  return recorder.drawn;
}
function nextFrame(motion) {
  motion.tick();
  return drawnBy(motion);
}
/** 标准答案每个动作记了 16 格。 */
const playThrough = (motion) => Array.from({ length: 16 }, () => nextFrame(motion));
const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 0.02;
/** 位置允许差百分之一：标准答案是四舍五入过的。 */
const isSame = (a, b) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((value, i) => isSame(value, b[i])) : a === b || near(a, b));
function assertFrames(actual, label) {
  GOLDEN.frames[label].forEach((expected, i) => {
    assert.ok(isSame(actual[i], expected), `${label} 第 ${i} 格：\n  ${JSON.stringify(actual[i])}\n应该是\n  ${JSON.stringify(expected)}`);
  });
}

for (const isNew of [false, true])
  test(`每个动作每一格画出来的都和原版 CreateJS 一样${isNew ? '（外面多一层片段的新文件）' : ''}`, () => {
    const create = readMotion(NPC, npcFile(NPC, { isNew }));
    const motion = create();
    for (const label of ['wait', 'attack', 'mortal_A', 'damage', 'dead']) {
      assert.ok(motion.play(label));
      assertFrames(playThrough(motion), label);
      // 一上台就做这个动作。
      const fresh = create();
      fresh.play(label);
      assertFrames(playThrough(fresh), label);
    }
    assert.deepEqual([...motion.problems], []);
  });

test('特效从头放到尾，中间叫游戏换动作、跳伤害', () => {
  const cues = [];
  const body = readMotion(NPC, npcFile(NPC))((cue) => cues.push(cue));
  body.play('attack');
  for (let i = 0; i < 16; i += 1) body.tick();
  const effect = readMotion(NSP, effectFile(NSP))((cue) => cues.push(cue));
  effect.start();
  assertFrames(
    Array.from({ length: 24 }, () => nextFrame(effect)),
    'effect',
  );
  assert.deepEqual(cues, GOLDEN.cues);
});

test('先停在空的几格等着的特效、以前的召唤石，从主要的一段开始放', () => {
  const framesOf = (motion, begin = () => motion.start()) => (begin(), Array.from({ length: 16 }, () => nextFrame(motion)));
  const EHIT = 'ehit_9990000';
  const waiting = readMotion(EHIT, effectFile(EHIT, 'mortal_A', { isWaiting: true }))();
  assert.equal(waiting.length, 21);
  assert.deepEqual(framesOf(waiting), framesOf(readMotion(EHIT, effectFile(EHIT))()));
  const SUMMON = 'summon_2010000000';
  const old = readMotion(SUMMON, npcFile(SUMMON));
  const [started, played] = [old(), old()];
  assert.deepEqual(framesOf(started), framesOf(played, () => played.play('attack')));
});

test('会做的动作和各有几格', () => {
  const motion = readMotion(NPC, npcFile(NPC))();
  assert.deepEqual([...motion.labels], [['wait', 12], ['attack', 12], ['mortal_A', 16], ['damage', 7], ['dead', 6]]);
  assert.equal(motion.play('mortal_B'), false);
  assert.equal(motion.play('constructor'), false);
  const effect = readMotion(NSP, effectFile(NSP))();
  assert.deepEqual([...effect.labels], []);
  assert.equal(effect.length, 21);
});

test('用到哪些动作图', () => {
  assert.deepEqual(readMotion(NPC, npcFile(NPC))().pictures.sort(), [`${NPC}_a`, `${NPC}_b`]);
});

test('同一个文件同时放两份，各报告各的', () => {
  const create = readMotion(NSP, effectFile(NSP));
  const cues = { first: [], second: [] };
  const [first, second] = Object.values(cues).map((list) => create(({ name }) => list.push(name)));
  first.start();
  for (let i = 0; i < 8; i += 1) first.tick();
  second.start();
  for (let i = 0; i < 8; i += 1) [first, second].forEach((motion) => motion.tick());
  assert.deepEqual(cues, { first: ['mChangeMotion', 'mDamage'], second: ['mChangeMotion'] });
});

test('做完动作停在最后一格，再做一次从头开始', () => {
  const motion = readMotion(NPC, npcFile(NPC))();
  motion.play('attack');
  for (let i = 0; i < 12; i += 1) motion.tick();
  const after = Array.from({ length: 5 }, () => nextFrame(motion));
  // 最上面的头停住了；手臂是另一个片段，自己还在动。
  assert.ok(after.every((frame) => isSame(frame.at(-1), after[0].at(-1))));
  assert.ok(!isSame(after[0][0], after[1][0]));
  motion.play('attack');
  assertFrames(playThrough(motion), 'attack');
});

test('缺图片时那几块空着，别的照画', () => {
  const motion = readMotion(NPC, npcFile(NPC))();
  motion.play('wait');
  motion.tick();
  const recorder = new Recorder();
  motion.draw(/** @type {any} */ (recorder), () => null);
  assert.deepEqual(
    recorder.drawn.map(([what]) => what),
    ['fill'],
  );
});

test('文件名对不上、不是动画文件时说清楚', () => {
  assert.throws(() => readMotion('npc_1', npcFile(NPC)), /里面没有「npc_1」/);
  assert.throws(() => readMotion('npc_1', '<!DOCTYPE html><title>404</title>'), ScriptError);
  assert.throws(() => readMotion('npc_1', ''), ScriptError);
  assert.throws(() => readMotion('a', '!function(a,b,c){a.a=function(){this.x=1}}(lib=lib||{},images=images||{},createjs=createjs||{});var lib,images,createjs;')(), ScriptError);
});

const value = (source, given = {}) => runScript(`var out=${source};`, given).vars.get('out');

test('读得懂脚本用到的写法', () => {
  for (const [source, expected] of [
    ['1+2*3-4/2', 5],
    ['"a"+1+\'\\x41\\u4e2d\\n\'', 'a1A中\n'],
    ['(1,2)', 2],
    ['!0&&!1||"x"', 'x'],
    ['0x1F+.5+1e2', 131.5],
    ['typeof missing', 'undefined'],
    ['1<2?3>=4?5:6:7', 6],
    ['-3%2', -1],
    ['5&3|8', 9],
    ['1===1&&"1"==1&&1!=2&&1!=="1"', true],
    ['void 0', undefined],
    ['function(a,b){return a*b}(6,7)', 42],
    ['function(){var a=1;a+=2;a++;return--a}()', 3],
    ['function(a){if(a>1)return"big";else return"small"}(1)', 'small'],
    ['function(){var a={b:{c:3}};return a.b["c"]}()', 3],
    ['function(){function f(n){return n<2?1:n*f(n-1)}return f(5)}()', 120],
    ['-9>>1', -5],
    ['-1>>>28', 15],
    ['3<<2|1', 13],
    ['7.9>>0', 7],
    ['function(){for(var a=[1,2,3],s=0,i=0;i<a.length;i++)s+=a[i];return s}()', 6],
    ['function(){for(var i=0;;i++){if(i<3)continue;if(i>5)break}return i}()', 6],
    ['function(){for(var i=0;i<9;i++)if(i==4)return"第"+i}()', '第4'],
    ['function(){var n=0;while(n<5)n+=2;return n}()', 6],
    ['function(){this.pt0=5;this.pt1=7;var i=1;return eval("this.pt"+i)+i}.call', undefined],
  ])
    assert.equal(value(source), expected, source);
  // 一样的名字挑一个：真的动画用它随机换特效。
  const { vars } = runScript('var picked,box={pick:function(i){this.pt0=5;this.pt1=7;eval("this.pt"+i)==7&&(picked=eval("this.pt"+i)+i)}};box.pick(1);', {});
  assert.equal(vars.get('picked'), 8);
});

test('动画脚本的周围：声音、跳伤害、藏起队员只报告，Math 和 Object 只认用得到的', () => {
  const told = [];
  const given = { ...surroundings((cue) => told.push(cue)), createjs: new Toolbox() };
  runScript('require(["lib/sound"],function(a){a.play("se/hit.mp3")});$(null).trigger("setVisibleCjs",["player",!1]);', given);
  assert.deepEqual(told, [{ library: 'lib/sound', name: 'play', args: ['se/hit.mp3'] }, { library: '$', name: 'trigger', args: ['setVisibleCjs', 'player', false] }]);
  assert.equal(value('Math.floor(Math.random())+Math.max(1,2)', given), 2);
  assert.ok(value('Object.create(createjs.MovieClip.prototype)', given) instanceof Clip);
  for (const source of ['Object.create(null)', 'Object.create({})', 'Object.keys({})', 'Object.assign({},{})', 'Math.constructor()', 'createjs.MovieClip.prototype.constructor()']) assert.throws(() => value(source, given), ScriptError, source);
});

test('脚本只碰得到给它的东西', () => {
  for (const source of ['window', 'document', 'globalThis', 'chrome', 'fetch', 'self', 'Function', 'Object', 'setTimeout']) {
    assert.equal(value(source), undefined, source);
    assert.throws(() => value(`${source}.x`), ScriptError, source);
    assert.throws(() => value(`${source}()`), ScriptError, source);
  }
  for (const source of ['({}).constructor', '[].constructor', '"".constructor', '(1).constructor', '(function(){}).constructor', '({}).toString', '(function(){}).call', '[].push', '({}).__proto__']) {
    let got;
    try {
      got = value(source);
    } catch (error) {
      assert.ok(error instanceof ScriptError, source);
    }
    assert.equal(got, undefined, source);
  }
  class Box extends Open {
    static methods = { hello: () => 'hi' };
    secret = 1;
    #hidden = 2;
    get hidden() {
      return this.#hidden;
    }
  }
  const given = { box: new Box() };
  assert.equal(value('box.hello()', given), 'hi');
  assert.equal(value('box.hidden', given), undefined);
  assert.equal(value('box.constructor', given), undefined);
  assert.throws(() => value('box.constructor()', given), ScriptError);
  assert.throws(() => value('box.valueOf()', given), ScriptError);
});

test('动画文件用不到的写法一律不认', () => {
  for (const source of [
    'for(;;){}',
    'while(true){}',
    'do{}while(1)',
    'try{a()}catch(e){}',
    'switch(1){}',
    'class A{}',
    'let a=1',
    'var a=()=>1',
    'var a=`x`',
    'var a=/x/',
    'with(a){}',
    'import("x")',
    'var a={};delete a.b',
    'var a="b"in{}',
    'var a={__proto__:null}',
    'throw 1',
    'new Foo',
    'a.b.c()',
    'var a="abc',
  ])
    assert.throws(() => runScript(source, {}), ScriptError, source);
  // 不能让它一直转下去。
  assert.throws(() => runScript('!function f(){f();f()}();', {}), ScriptError);
  assert.throws(() => runScript('for(;;){}', {}), /停不下来/);
});

test('播放时碰到看不懂的只记一笔，动画继续', () => {
  const source = npcFile(NPC).replace('this.frame_3=function(){require', 'this.frame_3=function(){nothing.here(),require');
  const motion = readMotion(NPC, source)();
  motion.play('attack');
  assertFrames(playThrough(motion), 'attack');
  assert.equal(motion.problems.size, 1);
  assert.match([...motion.problems][0], /here/);
});

test('一串字写的路径', () => {
  const round = (path) => path.map(([name, ...numbers]) => [name, ...numbers.map((number) => Math.round(number * 10) / 10)]);
  // 一个方框：起点 (-35.9, 36)，往上、往右、往下各一条线，收口。
  assert.deepEqual(round(decodePath('AlnFoIAArPILPAAIAALPg')), [
    ['moveTo', -35.9, 36],
    ['lineTo', -35.9, -35.9],
    ['lineTo', 36, -35.9],
    ['lineTo', 36, 36],
    ['closePath'],
  ]);
  // 每个数占三个字；另起一笔时从原点算。
  assert.deepEqual(round(decodePath('EABAgBAAAKAUQAKAUAUAK')), [
    ['moveTo', 6.4, -6.4],
    ['moveTo', 1, 2],
    ['quadraticCurveTo', 2, 4, 4, 5],
  ]);
  for (const wrong of ['B', 'A中', 'AAA', '4AA']) assert.throws(() => decodePath(wrong), ScriptError, wrong);
});

test('换颜色之前和之后是两块', () => {
  const pen = new Pen();
  const call = (name, ...args) => Pen.methods[name].apply(pen, args);
  call('f', '#fff');
  call('dr', 0, 0, 10, 10);
  call('beginStroke', '#000');
  call('setStrokeStyle', 3, 1, 'bevel');
  call('mt', 0, 0);
  call('lt', 5, 5);
  call('s');
  call('dc', 5, 5, 2);
  assert.deepEqual(
    pen.patches.map(({ path, fill, stroke, line }) => [path.length, fill, stroke, line.width, line.cap, line.joint]),
    [
      [1, '#fff', null, 1, 'butt', 'miter'],
      [2, '#fff', '#000', 3, 'round', 'bevel'],
      [2, '#fff', null, 3, 'round', 'bevel'],
    ],
  );
  call('clear');
  assert.deepEqual(pen.patches, []);
});

test('快慢曲线从 0 到 1，名字和 CreateJS 的一样', () => {
  const names = ['quad', 'cubic', 'quart', 'quint', 'sine', 'back', 'circ', 'bounce', 'elastic'];
  const ease = new Ease();
  for (const name of names)
    for (const part of ['In', 'Out', 'InOut']) {
      const curve = ease[name + part];
      assert.equal(typeof curve, 'function', name + part);
      assert.ok(near(curve(0), 0) && near(curve(1), 1), name + part);
    }
  assert.ok(Ease.methods.get(1)(0.5) > 0.5);
  assert.ok(Ease.methods.get(-1)(0.5) < 0.5);
  assert.equal(Ease.methods.get(0)(0.3), 0.3);
});
