/**
 * 动画脚本除了 `createjs` 以外还会叫到的名字：游戏的模块（声音、跳伤害）、`$`、`Math`、`Object`。
 * 只认动画文件真的用到的那几样；叫游戏做的事不会真的去做，只报告一声，由放动画的人决定要不要照着演。
 */
import { Maker, Open, ScriptFunction } from './script.js';

/**
 * 脚本叫游戏做的事，例如换一个动作、跳出伤害、震一下。
 * @typedef {{library: string, name: string, args: (string|number)[]}} Cue
 */

/** 游戏的某个功能。 */
class Library extends Open {
  static methods = {
    otherwise(name, args) {
      this.tell({ library: this.library, name, args: args.flat().filter((arg) => ['string', 'number', 'boolean'].includes(typeof arg)) });
    },
  };
  constructor(library, tell) {
    super();
    Object.assign(this, { library, tell });
  }
}

/** 脚本里的 `require(["lib/sound"], function(a){…})`。 */
class Loader extends Open {
  static methods = {
    call(names, then) {
      if (then instanceof ScriptFunction) then.run(undefined, Array.from(names ?? [], (name) => new Library(String(name), this.tell)));
    },
  };
  constructor(tell) {
    super();
    this.tell = tell;
  }
}

/** 脚本里的 `$(画布)`，用来通知游戏，例如放大招时把队员藏起来。不管对着什么，都只报告。 */
class Query extends Open {
  static methods = {
    call() {
      return new Library('$', this.tell);
    },
  };
  constructor(tell) {
    super();
    this.tell = tell;
  }
}

class Numbers extends Open {
  static methods = Object.fromEntries(['abs', 'atan2', 'ceil', 'cos', 'floor', 'max', 'min', 'pow', 'random', 'round', 'sin', 'sqrt'].map((name) => [name, (...numbers) => Math[name](...numbers)]));
  PI = Math.PI;
}

/** @param {(cue: Cue) => void} tell */
export const surroundings = (tell) => ({ require: new Loader(tell), $: new Query(tell), Math: new Numbers(), Object: new Maker() });
