/**
 * 自己写的动画文件，写法和游戏的一样（Adobe Animate 导出后压成一行的样子），内容是几个方块，没有用游戏的素材。
 */

/** 造片段有两种写法，新一点的 Adobe Animate 导出的文件会先写一个帮忙的函数。真的文件里两种都有。 */
const HELPER = 'function p(a,b,d){var e=Object.create(c.MovieClip.prototype);e.constructor=a;e.nominalBounds=b;return e}';
const wrap = (body) => `!function(a,b,c){${HELPER}var d;${body.join(',')}}(lib=lib||{},images=images||{},createjs=createjs||{});var lib,images,createjs;`;
const kindOf = (name, params, body, kind, bounds = '0,0,0,0') => `(a.${name}=function(${params}){${body}}).prototype=d=new c.${kind},d.nominalBounds=new c.Rectangle(${bounds})`;
const bitmap = (name, sheet, [x, y, width, height]) => kindOf(name, '', `this.sourceRect=new c.Rectangle(${x},${y},${width},${height}),this.initialize(b.${sheet})`, 'Bitmap', `0,0,${width},${height}`);
const box = (name, child) => kindOf(name, '', `this.initialize(),this.instance=new a.${child},this.addChild(this.instance)`, 'Container');
const clip = (name, body, { labels = '{}', loop = true } = {}) =>
  loop
    ? `(a.${name}=function(b,d,e){this.initialize(b,d,e,${labels}),${body}}).prototype=p(a.${name},new c.Rectangle(0,0,0,0),null)`
    : kindOf(name, 'b,d,e', `null==e&&(e=!1),this.initialize(b,d,e,${labels}),${body}`, 'MovieClip');

/** 一个小人：会待机、普攻、放奥义、挨打、倒下。动作图是 `<name>_a`、`<name>_b` 两张。新一点的文件最外面一层也是片段。 */
export function npcFile(name, { isNew = false } = {}) {
  const [body, glow] = [`${name}_a`, `${name}_b`];
  const show = (label, from, frames, rest) =>
    `this.${name}_${label}=new a.mc_${name}_${label},this.${name}_${label}._off=!0,this.timeline.addTween(c.Tween.get(this.${name}_${label}).wait(${from}).to({_off:!1},0).to({_off:!0},${frames}).wait(${rest}))`;
  const play = (label) => `this.${name}_${label}.gotoAndPlay(0)`;
  return wrap([
    isNew ? clip(name, `this.${name}=new a.mc_${name},this.timeline.addTween(c.Tween.get(this.${name}).wait(1))`) : kindOf(name, '', `this.initialize(),this.${name}=new a.mc_${name},this.addChild(this.${name})`, 'Container'),
    bitmap('head', body, [4, 4, 60, 60]),
    bitmap('torso', body, [70, 4, 50, 70]),
    bitmap('arm', body, [130, 4, 20, 50]),
    bitmap('flash', glow, [0, 0, 100, 100]),
    box('mc_head', 'head'),
    box('mc_torso', 'torso'),
    box('mc_arm', 'arm'),
    clip('mc_flash', 'this.frame_0=function(){this.compositeOperation="lighter"},this.timeline.addTween(c.Tween.get(this).call(this.frame_0)),this.instance=new a.flash,this.timeline.addTween(c.Tween.get({}).to({state:[{t:this.instance}]}).wait(1))'),
    kindOf(
      'mc_shadow',
      '',
      'this.initialize(),this.shape=(new c.Shape).setTransform(0,0,1,1),this.shape.graphics.rf(["rgba(0,0,0,0.5)","rgba(0,0,0,0)"],[.5,1],0,0,0,0,0,32).s().p("AjHDIQhShTAAh1QAAh0BShTQBThSB0AAQB1AABTBSQBSBTAAB0QAAB1hSBTQhTBSh1AAQh0AAhThSg"),this.addChild(this.shape)',
      'Container',
    ),
    // 手臂自己有 6 格，别的片段让它跟着走、停在一格，或者自己走。
    clip('mc_swing', 'this.instance=new a.mc_arm,this.instance.setTransform(0,0,1,1,0,0,0,10,5),this.timeline.addTween(c.Tween.get(this.instance).to({rotation:40,x:4},3).to({rotation:0,x:0},3))'),
    clip(
      `mc_${name}_wait`,
      [
        'this.instance=new a.mc_head,this.instance.setTransform(0,-120,1,1,0,0,0,30,30)',
        'this.timeline.addTween(c.Tween.get(this.instance).to({y:-114,skewX:6,skewY:-3},6,c.Ease.get(1)).to({y:-120,skewX:0,skewY:0},6,c.Ease.get(-1)))',
        'this.swing=new a.mc_swing("synched",2),this.swing.setTransform(-20,-90)',
        'this.timeline.addTween(c.Tween.get(this.swing).wait(12))',
        'this.still=new a.mc_swing("single",3),this.still.setTransform(24,-90,1,1,0,0,180)',
        'this.timeline.addTween(c.Tween.get(this.still).wait(6).to({startPosition:1},0).wait(6))',
        'this.instance_1=new a.mc_torso,this.instance_1.setTransform(0,-60,1,1,0,0,0,25,35)',
        'this.timeline.addTween(c.Tween.get(this.instance_1).wait(12))',
        'this.instance_2=new a.mc_shadow,this.instance_2.setTransform(0,-20,1.2,.3)',
        'this.timeline.addTween(c.Tween.get({}).to({state:[{t:this.instance_2}]}).wait(12))',
      ].join(','),
    ),
    clip(
      `mc_${name}_attack`,
      [
        'this.frame_0=function(){this.swing.gotoAndPlay(3)},this.frame_3=function(){require(["lib/sound"],function(a){a.play("se/hit.mp3")})}',
        'this.frame_4=function(){var a=this,b=1;b>0&&b<2?require(["lib/raid/extension"],function(d){d.mDamage(c,a.currentFrame)}):a.stop()},this.frame_11=function(){this.stop()}',
        'this.timeline.addTween(c.Tween.get(this).call(this.frame_0).wait(3).call(this.frame_3).wait(1).call(this.frame_4).wait(7).call(this.frame_11).wait(1))',
        'this.instance=new a.mc_head,this.instance.setTransform(0,-120,1,1,0,0,0,30,30),this.instance_3=new a.mc_torso,this.instance_3.setTransform(-60,-60,1,1,-10,0,0,25,35)',
        // 第 4 格换成另外几样东西，位置也跟着改。
        'this.timeline.addTween(c.Tween.get({}).to({state:[{t:this.instance,p:{x:0,rotation:0}}]}).to({state:[{t:this.instance,p:{x:-40,rotation:-20}},{t:this.instance_3}]},4).to({state:[{t:this.instance,p:{x:-80,rotation:0}}]},4).wait(4))',
        'this.swing=new a.mc_swing,this.swing.setTransform(-30,-80,1.4,1.4),this.timeline.addTween(c.Tween.get(this.swing).wait(12))',
        'this.flash=new a.mc_flash,this.flash.setTransform(-120,-90,.2,.2,0,0,0,50,50),this.flash._off=!0',
        'this.timeline.addTween(c.Tween.get(this.flash).wait(4).to({_off:!1},0).to({scaleX:1.5,scaleY:1.5,alpha:.1},6,c.Ease.quadOut).to({_off:!0},1).wait(1))',
      ].join(','),
      { loop: false },
    ),
    clip(
      `mc_${name}_mortal_A`,
      [
        'this.frame_15=function(){this.stop()},this.timeline.addTween(c.Tween.get(this).wait(15).call(this.frame_15).wait(1))',
        'this.instance=new a.mc_head,this.instance.setTransform(0,-120,1,1,0,0,0,30,30)',
        'var mask=new c.Shape;mask._off=!0;var mask_graphics_0=(new c.Graphics).p("AlnFoIAArPILPAAIAALPg"),mask_graphics_1=(new c.Graphics).p("AhPBQIAAifICfAAIAACfg")',
        'this.instance.mask=mask;this.timeline.addTween(c.Tween.get(mask).to({graphics:mask_graphics_0,x:0,y:-120}).wait(8).to({graphics:mask_graphics_1,x:-10,y:-130}).wait(8))',
        'this.timeline.addTween(c.Tween.get(this.instance).to({rotation:180,y:-150},8).to({rotation:360,y:-120},7).wait(1))',
        'this.flash=new a.mc_flash,this.flash.setTransform(0,-90,2,2,0,0,0,50,50),this.timeline.addTween(c.Tween.get(this.flash).to({alpha:.2},15,c.Ease.sineInOut).wait(1))',
      ]
        .join(',')
        // `var` 只能另起一句，前后不能用逗号。
        .replace(',var mask=', ';var mask=')
        .replaceAll(',this.instance.mask=mask;', ';this.instance.mask=mask;'),
      { loop: false },
    ),
    clip(`mc_${name}_damage`, 'this.instance=new a.mc_head,this.instance.setTransform(0,-120,1,1,0,0,0,30,30),this.timeline.addTween(c.Tween.get(this.instance).to({x:20,rotation:15},2).to({x:0,rotation:0},4).wait(1))', { loop: false }),
    clip(`mc_${name}_dead`, 'this.instance=new a.mc_torso,this.instance.setTransform(0,-30,1,1,90,0,0,25,35),this.timeline.addTween(c.Tween.get(this.instance).to({alpha:0},5).wait(1))', { loop: false }),
    clip(
      `mc_${name}`,
      [
        `this.frame_2=function(){this.stop()},this.frame_5=function(){${play('wait')}},this.frame_10=function(){${play('attack')}},this.frame_20=function(){${play('mortal_A')}},this.frame_30=function(){${play('damage')}},this.frame_40=function(){${play('dead')}}`,
        ...['this.timeline.addTween(c.Tween.get(this).wait(2).call(this.frame_2)'.concat(...[5, 10, 20, 30, 40].map((at, i, all) => `.wait(${at - (all[i - 1] ?? 2) - (i ? 4 : 0)}).call(this.frame_${at}).wait(4).call(this.frame_2)`), '.wait(6))')],
        show('dead', 40, 10, 0),
        show('damage', 30, 10, 10),
        show('mortal_A', 20, 10, 20),
        show('attack', 10, 10, 30),
        show('wait', 5, 5, 40),
      ].join(','),
      { labels: '{wait:5,attack:10,mortal_A:20,damage:30,dead:40}', loop: false },
    ),
  ]);
}

/** 特效最外面的一段。敌人普攻的（`ehit_…`）先停在空的几格等着，第 5 格才有东西。 */
const outer = (name, isWaiting) =>
  isWaiting
    ? [
        `this.frame_4=function(){this.stop()},this.frame_5=function(){this.${name}_special.gotoAndPlay(0)},this.frame_11=function(){this.stop()}`,
        'this.timeline.addTween(c.Tween.get(this).wait(4).call(this.frame_4).wait(1).call(this.frame_5).wait(6).call(this.frame_11).wait(1))',
        `this.${name}_special=new a.mc_${name}_special,this.${name}_special._off=!0,this.timeline.addTween(c.Tween.get(this.${name}_special).wait(5).to({_off:!1},0).wait(7))`,
      ].join(',')
    : `this.frame_0=function(){this.${name}_special.gotoAndPlay(0)},this.frame_6=function(){this.stop()},this.timeline.addTween(c.Tween.get(this).call(this.frame_0).wait(6).call(this.frame_6)),this.${name}_special=new a.mc_${name}_special,this.timeline.addTween(c.Tween.get({}).to({state:[{t:this.${name}_special}]}).wait(7))`;

/** 一招特效：光圈放大，中间让人物换动作、跳出伤害。动作图是 `<name>`。 */
export function effectFile(name, motion = 'mortal_A', { isWaiting = false } = {}) {
  return wrap([
    clip(name, `this.frame_0=function(){},this.timeline.addTween(c.Tween.get(this).call(this.frame_0).wait(1)),this.${name}=new a.${name}_1,this.timeline.addTween(c.Tween.get({}).to({state:[{t:this.${name}}]}).wait(2))`),
    bitmap('ring', name, [0, 0, 120, 120]),
    clip(
      `mc_${name}_special`,
      [
        `this.frame_1=function(){require(["lib/raid/extension"],function(a){a.mChangeMotion("${motion}")})}`,
        'this.frame_12=function(){require(["lib/raid/extension"],function(a){a.mDamage(c,0)})},this.frame_20=function(){this.stop()}',
        'this.timeline.addTween(c.Tween.get(this).wait(1).call(this.frame_1).wait(11).call(this.frame_12).wait(8).call(this.frame_20))',
        'this.instance=new a.ring,this.instance.setTransform(0,-80,.2,.2,0,0,0,60,60),this.instance._off=!0',
        'this.timeline.addTween(c.Tween.get(this.instance).wait(4).to({_off:!1},0).to({scaleX:2,scaleY:2,rotation:90,alpha:.3},15,c.Ease.get(1)).to({_off:!0},1).wait(1))',
      ].join(','),
      { loop: false },
    ),
    clip(`${name}_1`, outer(name, isWaiting), { loop: false }),
  ]);
}
