/**
 * 读懂游戏的动画脚本。
 *
 * 动画文件是一段 JavaScript，这里不把它交给浏览器执行，而是自己认里面用得到的那一小部分写法，
 * 一步一步照做。脚本碰得到的只有调用的人给它的东西（见 nodes.js、surroundings.js），碰不到页面、网络和存储。
 * 正则、try 这些动画里用不到的写法一律不认，整个文件就不用了。
 */

/** 脚本写着不认得的东西。 */
export class ScriptError extends Error {}

/** 脚本看得到的东西都从这里继承：只看得到自己身上的属性，方法要在 `static methods` 里写明才能用。 */
export class Open {
  /** @type {Record<string, Function>} */
  static methods = {};
}

/** 脚本里写的 `{…}`。 */
class Bag extends Open {}

/** 脚本里写的 `某一种.prototype`：只能拿去照着造一个。 */
class Model extends Open {
  constructor(Kind) {
    super();
    this.Kind = Kind;
  }
}
/** 脚本里的 `Object`，只会照着样子造一个：`Object.create(createjs.MovieClip.prototype)`。 */
export class Maker extends Open {
  static methods = {
    create(model) {
      if (!(model instanceof Model)) throw new ScriptError('不知道要照什么造');
      return new model.Kind();
    },
  };
}

/** 问它什么名字，它就回答那个名字。脚本写着 `images.npc_1_a` 时只要知道是哪张图，图片由画的人去找。 */
export class Names extends Open {
  /** 问过哪些。 @type {Set<string>} */
  asked = new Set();
}

/** 防止一直互相调用停不下来。正常的文件用不到这个数的十分之一。 */
const MOST_CALLS = 2_000_000;
/** 一个循环最多转这么多圈。正常的只有几十圈。 */
const MOST_ROUNDS = 10_000;
/** 碰到这个名字就会改掉对象的种类。 */
const OFF_LIMITS = '__proto__';

/* ---------- 切成词 ---------- */

const TOKEN =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<number>0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)|(?<word>[\p{L}_$][\p{L}\p{N}_$]*)|(?<text>"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*')|(?<mark>===|!==|==|!=|>>>|>>|<<|<=|>=|&&|\|\||\+\+|--|[-+*/]=|[-+*/%=<>!~?:,;.()[\]{}&|^])/iuy;
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };
const unescape = (text) => text.slice(1, -1).replace(/\\(?:u([\da-f]{4})|x([\da-f]{2})|([\s\S]))/gi, (_, wide, short, one) => (one === undefined ? String.fromCharCode(parseInt(wide ?? short, 16)) : (ESCAPES[one] ?? one)));

/** @returns {{kind: 'number'|'word'|'text'|'mark'|'end', value: string|number}[]} */
function split(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const at = TOKEN.lastIndex;
    const found = TOKEN.exec(source);
    if (!found) throw new ScriptError(`第 ${at} 个字开始看不懂：${source.slice(at, at + 20)}`);
    const { number, word, text, mark } = found.groups;
    if (number !== undefined) tokens.push({ kind: 'number', value: Number(number) });
    else if (word !== undefined) tokens.push({ kind: 'word', value: word });
    else if (text !== undefined) tokens.push({ kind: 'text', value: unescape(text) });
    else if (mark !== undefined) tokens.push({ kind: 'mark', value: mark });
  }
  return [...tokens, { kind: 'end', value: '' }];
}

/* ---------- 照做时要用的 ---------- */

/** 一层变量。函数里看得到外面的。 */
class Scope {
  constructor(parent, self) {
    this.parent = parent;
    this.self = self;
    /** @type {Map<string, any>} */
    this.vars = new Map();
  }
  /** 写着这个变量的那一层；没写过的当作在最外面。 */
  owner(name) {
    let scope = this;
    while (!scope.vars.has(name) && scope.parent) scope = scope.parent;
    return scope;
  }
}

const isOpen = (object) => object instanceof Open || Array.isArray(object);
/** 脚本造得出来的种类，例如 `createjs.MovieClip`。 */
const isKind = (object) => typeof object === 'function' && object.prototype instanceof Open;

function read(object, key) {
  if (object === null || object === undefined) throw new ScriptError(`空的东西没有「${key}」`);
  if (object instanceof Names) return object.asked.add(key) && key;
  if (key === 'prototype' && isKind(object)) return new Model(object);
  return isOpen(object) && Object.hasOwn(object, key) ? object[key] : undefined;
}

function write(object, key, value) {
  if (!isOpen(object) || key === OFF_LIMITS) throw new ScriptError(`「${key}」不能改`);
  object[key] = value;
  return value;
}

/** 脚本里的函数。 */
export class ScriptFunction extends Open {
  #params;
  #body;
  #scope;
  #usage;
  constructor(params, body, scope, usage) {
    super();
    this.#params = params;
    this.#body = body;
    this.#scope = scope;
    this.#usage = usage;
    /** 用它造出来的东西是什么种类，见 make。 @type {Open|null} */
    this.prototype = null;
  }
  /** @param {any} self `this` 是谁 @param {any[]} [args] */
  run(self, args = []) {
    this.#usage.calls += 1;
    if (this.#usage.calls > MOST_CALLS) throw new ScriptError('步骤太多');
    const scope = new Scope(this.#scope, self);
    this.#params.forEach((name, i) => scope.vars.set(name, args[i]));
    return this.#body(scope)?.value;
  }
  /** 播放到一半碰到看不懂的，这一件事不往下做了，动画照样放。 @param {any} self @param {any[]} [args] */
  attempt(self, args) {
    try {
      this.run(self, args);
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      this.#usage.problems.add(error.message);
    }
  }
}

/** `new` 一个东西。 @param {ScriptFunction|(new (...args: any[]) => Open)} kind */
export function make(kind, args = []) {
  if (kind instanceof ScriptFunction) {
    if (!(kind.prototype instanceof Open)) throw new ScriptError('不知道要造什么');
    // 脚本会把 constructor 改写成它自己的函数，所以不能直接看那个属性。
    const made = new (Object.getPrototypeOf(kind.prototype).constructor)();
    kind.run(made, args);
    return made;
  }
  if (!isKind(kind)) throw new ScriptError('造不出来的东西');
  return new kind(...args);
}

/** 叫一个东西做一件事。 */
function callMethod(object, name, args) {
  const own = read(object, name);
  if (own instanceof ScriptFunction) return own.run(object, args);
  const { methods } = object.constructor;
  if (object instanceof Open && Object.hasOwn(methods, name)) return methods[name].apply(object, args);
  if (object instanceof Open && methods.otherwise) return methods.otherwise.call(object, name, args);
  throw new ScriptError(`不认得的做法「${name}」`);
}

/* ---------- 读成一步一步 ---------- */

/** 两边都要算的运算，数字越大越先算。 */
const BINARY = {
  '|': [3, (a, b) => a | b],
  '^': [4, (a, b) => a ^ b],
  '&': [5, (a, b) => a & b],
  // 脚本里写的是两个等号（例如 `null==e`），照它的意思比。
  '==': [6, (a, b) => a == b],
  '!=': [6, (a, b) => a != b],
  '===': [6, (a, b) => a === b],
  '!==': [6, (a, b) => a !== b],
  '<': [7, (a, b) => a < b],
  '>': [7, (a, b) => a > b],
  '<=': [7, (a, b) => a <= b],
  '>=': [7, (a, b) => a >= b],
  '<<': [8, (a, b) => a << b],
  '>>': [8, (a, b) => a >> b],
  '>>>': [8, (a, b) => a >>> b],
  '+': [9, (a, b) => a + b],
  '-': [9, (a, b) => a - b],
  '*': [10, (a, b) => a * b],
  '/': [10, (a, b) => a / b],
  '%': [10, (a, b) => a % b],
};
const UNARY = { '!': (a) => !a, '-': (a) => -a, '+': (a) => Number(a), '~': (a) => ~a, void: () => undefined, typeof: (a) => typeof a };
const CONSTANTS = { null: null, true: true, false: false, undefined, NaN };
/** 动画里用不到的，看到就不读了。 */
const UNSUPPORTED = new Set(['do', 'switch', 'try', 'throw', 'with', 'class', 'let', 'const', 'delete', 'in', 'instanceof', 'yield', 'async', 'await', 'import', 'export', 'arguments']);
/** 把一段字当作脚本来读，用来从 `this.pt0`、`this.pt1` 里挑一个。也是这里自己读，不交给浏览器。 */
const READ_TEXT = 'eval';

/** 一句做完之后不照常往下走：跳出循环、直接下一圈。`return` 是 `{value}`。 */
const LEAVE = {};
const SKIP = {};

/**
 * 一步：给它现在看得到的变量，算出结果。
 * `place` 是能放东西的地方（变量、属性），`method` 是叫谁做什么。
 * @typedef {{run: (scope: Scope) => any, place?: (scope: Scope) => {get: () => any, set: (value: any) => any}, method?: (scope: Scope) => [any, string]}} Step
 */

/**
 * @param {ReturnType<typeof split>} tokens
 * @param {{calls: number, problems: Set<string>}} usage
 * @param {boolean} [isValue] 这段只是一个算得出结果的东西，不是一句一句的
 */
function readSteps(tokens, usage, isValue = false) {
  let at = 0;
  const peek = (value, ahead = 0) => tokens[at + ahead].value === value && ['mark', 'word'].includes(tokens[at + ahead].kind);
  const take = (value) => peek(value) && ((at += 1), true);
  const need = (value) => {
    if (!take(value)) throw new ScriptError(`这里应该是「${value}」，却写着「${tokens[at].value}」`);
  };
  const needWord = () => {
    const { kind, value } = tokens[at];
    if (kind !== 'word') throw new ScriptError(`这里应该是名字，却写着「${value}」`);
    at += 1;
    return value;
  };
  /** 用逗号隔开，到 `end` 为止。 */
  const listUntil = (end, one) => {
    const items = [];
    while (!take(end)) {
      items.push(one());
      if (!peek(end)) need(',');
    }
    return items;
  };

  /* 做什么 */

  function statements(end) {
    const steps = [];
    while (!(end ? take(end) : tokens[at].kind === 'end')) steps.push(statement());
    return (scope) => {
      for (const step of steps) {
        const done = step(scope);
        if (done) return done;
      }
      return undefined;
    };
  }

  function statement() {
    if (take(';')) return () => undefined;
    if (take('{')) return statements('}');
    if (peek('var')) return variables();
    if (peek('function') && tokens[at + 1].kind === 'word') {
      const name = tokens[at + 1].value;
      const { run } = expression();
      return (scope) => void scope.vars.set(name, run(scope));
    }
    if (take('if')) {
      need('(');
      const test = sequence();
      need(')');
      const yes = statement();
      const no = take('else') ? statement() : () => undefined;
      return (scope) => (test.run(scope) ? yes : no)(scope);
    }
    if (take('for')) return loop();
    if (take('while')) {
      need('(');
      const test = sequence();
      need(')');
      return rounds(test, statement());
    }
    for (const [word, mark] of [['break', LEAVE], ['continue', SKIP]]) if (take(word)) return take(';'), () => mark;
    if (take('return')) {
      const value = peek(';') || peek('}') ? null : sequence();
      take(';');
      return (scope) => ({ value: value?.run(scope) });
    }
    const { run } = sequence();
    take(';');
    return (scope) => void run(scope);
  }

  /** `for (开始; 条件; 每圈之后) 做什么` */
  function loop() {
    need('(');
    const start = peek('var') ? variables() : take(';') ? null : (({ run }) => (need(';'), run))(sequence());
    const test = peek(';') ? null : sequence();
    need(';');
    const after = peek(')') ? null : sequence();
    need(')');
    const around = rounds(test, statement(), after);
    return (scope) => (start?.(scope), around(scope));
  }
  /** @param {Step|null} test @param {(scope: Scope) => any} body @param {Step|null} [after] */
  const rounds = (test, body, after = null) => (scope) => {
    for (let round = 0; !test || test.run(scope); round += 1) {
      if (round >= MOST_ROUNDS) throw new ScriptError('循环停不下来');
      const done = body(scope);
      if (done === LEAVE) return undefined;
      if (done && done !== SKIP) return done;
      after?.run(scope);
    }
    return undefined;
  };

  function variables() {
    need('var');
    const made = [];
    do {
      const name = needWord();
      made.push([name, take('=') ? expression() : null]);
    } while (take(','));
    take(';');
    return (scope) => {
      for (const [name, value] of made) if (value || !scope.vars.has(name)) scope.vars.set(name, value?.run(scope));
    };
  }

  /* 算出什么 */

  /** @returns {Step} */
  function sequence() {
    const first = expression();
    if (!peek(',')) return first;
    const steps = [first];
    while (take(',')) steps.push(expression());
    return { run: (scope) => steps.reduce((_, { run }) => run(scope), undefined) };
  }

  /** @returns {Step} */
  function expression() {
    const left = either();
    const operator = ['=', '+=', '-=', '*=', '/='].find((mark) => peek(mark));
    if (!operator) return left;
    if (!left.place) throw new ScriptError('等号左边放不了东西');
    at += 1;
    const right = expression();
    const work = BINARY[operator[0]]?.[1];
    return {
      run(scope) {
        const place = left.place(scope);
        return place.set(work ? work(place.get(), right.run(scope)) : right.run(scope));
      },
    };
  }

  /** @returns {Step} */
  function either() {
    const test = or();
    if (!take('?')) return test;
    const yes = expression();
    need(':');
    const no = expression();
    return { run: (scope) => (test.run(scope) ? yes : no).run(scope) };
  }

  /** @returns {Step} */
  function or() {
    let left = and();
    while (take('||')) left = ((first, second) => ({ run: (scope) => first.run(scope) || second.run(scope) }))(left, and());
    return left;
  }

  /** @returns {Step} */
  function and() {
    let left = binary(0);
    while (take('&&')) left = ((first, second) => ({ run: (scope) => first.run(scope) && second.run(scope) }))(left, binary(0));
    return left;
  }

  /** @returns {Step} */
  function binary(least) {
    let left = unary();
    for (;;) {
      const { kind, value } = tokens[at];
      const [rank, work] = (kind === 'mark' && Object.hasOwn(BINARY, value) && BINARY[value]) || [0];
      if (rank <= least) return left;
      at += 1;
      left = ((first, second) => ({ run: (scope) => work(first.run(scope), second.run(scope)) }))(left, binary(rank));
    }
  }

  /** @returns {Step} */
  function unary() {
    const { kind, value } = tokens[at];
    if ((kind === 'mark' || kind === 'word') && Object.hasOwn(UNARY, value)) {
      at += 1;
      const { run } = unary();
      return { run: (scope) => UNARY[value](run(scope)) };
    }
    for (const [mark, change] of [['++', 1], ['--', -1]]) {
      if (!take(mark)) continue;
      const target = unary();
      return stepBy(target, change, false);
    }
    const target = chain(primary());
    for (const [mark, change] of [['++', 1], ['--', -1]]) if (take(mark)) return stepBy(target, change, true);
    return target;
  }

  /** `x++`、`--x` */
  function stepBy(target, change, isAfter) {
    if (!target.place) throw new ScriptError('这里加不了一');
    return {
      run(scope) {
        const place = target.place(scope);
        const before = Number(place.get());
        place.set(before + change);
        return isAfter ? before : before + change;
      },
    };
  }

  /** 后面接着的 `.名字`、`[…]`、`(…)`。 @param {Step} start @param {boolean} [isMaking] `new` 后面的括号不算在里面 @returns {Step} */
  function chain(start, isMaking = false) {
    let step = start;
    for (;;) {
      if (take('.')) step = property(step, { run: ((name) => () => name)(needWord()) });
      else if (take('[')) {
        const key = sequence();
        need(']');
        step = property(step, key);
      } else if (!isMaking && take('(')) step = call(step, listUntil(')', expression));
      else return step;
    }
  }

  /** @returns {Step} */
  function property({ run }, key) {
    const method = (scope) => [run(scope), String(key.run(scope))];
    return {
      run: (scope) => read(...method(scope)),
      method,
      place(scope) {
        const [object, name] = method(scope);
        return { get: () => read(object, name), set: (value) => write(object, name, value) };
      },
    };
  }

  /** @returns {Step} */
  function call(target, args) {
    const given = (scope) => args.map(({ run }) => run(scope));
    if (target.method) {
      return {
        run(scope) {
          const [object, name] = target.method(scope);
          return callMethod(object, name, given(scope));
        },
      };
    }
    return {
      run(scope) {
        const wanted = target.run(scope);
        if (wanted instanceof ScriptFunction) return wanted.run(undefined, given(scope));
        if (wanted instanceof Open) return callMethod(wanted, 'call', given(scope));
        throw new ScriptError('叫不动的东西');
      },
    };
  }

  /** @returns {Step} */
  function primary() {
    const { kind, value } = tokens[at];
    if (kind === 'number' || kind === 'text') {
      at += 1;
      return { run: () => value };
    }
    if (take('(')) {
      const inside = sequence();
      need(')');
      return inside;
    }
    if (take('[')) {
      const items = listUntil(']', expression);
      return { run: (scope) => items.map(({ run }) => run(scope)) };
    }
    if (take('{')) return bag();
    if (kind !== 'word' || UNSUPPORTED.has(String(value))) throw new ScriptError(`不认得「${value}」`);
    if (take('function')) return functionStep();
    if (take(READ_TEXT)) {
      need('(');
      const text = sequence();
      need(')');
      return { run: (scope) => readSteps(split(String(text.run(scope))), usage, true)(scope) };
    }
    if (take('new')) {
      const wanted = chain(primary(), true);
      const args = take('(') ? listUntil(')', expression) : [];
      return { run: (scope) => make(wanted.run(scope), args.map(({ run }) => run(scope))) };
    }
    at += 1;
    if (value === 'this') return { run: (scope) => scope.self };
    if (Object.hasOwn(CONSTANTS, value)) return { run: () => CONSTANTS[value] };
    return {
      run: (scope) => scope.owner(value).vars.get(value),
      place(scope) {
        const { vars } = scope.owner(value);
        return { get: () => vars.get(value), set: (next) => (vars.set(value, next), next) };
      },
    };
  }

  /** @returns {Step} */
  function bag() {
    const entries = listUntil('}', () => {
      const { kind, value } = tokens[at];
      if (kind === 'mark' || value === OFF_LIMITS) throw new ScriptError(`不认得「${value}」`);
      at += 1;
      need(':');
      return [String(value), expression()];
    });
    return {
      run(scope) {
        const made = new Bag();
        for (const [name, { run }] of entries) made[name] = run(scope);
        return made;
      },
    };
  }

  /** @returns {Step} */
  function functionStep() {
    if (tokens[at].kind === 'word') at += 1;
    need('(');
    const params = listUntil(')', needWord);
    need('{');
    const body = statements('}');
    return { run: (scope) => new ScriptFunction(params, body, scope, usage) };
  }

  return isValue ? sequence().run : statements(null);
}

/**
 * @param {string} source
 * @param {Record<string, any>} given 脚本一开始就看得到的东西
 * @returns {{vars: Map<string, any>, problems: Set<string>}} 跑完之后最外面的变量；播放时碰到看不懂的会记进 problems
 */
export function runScript(source, given) {
  const usage = { calls: 0, problems: new Set() };
  const scope = new Scope(null, undefined);
  for (const [name, value] of Object.entries(given)) scope.vars.set(name, value);
  readSteps(split(source), usage)(scope);
  // 读完之后播放时还会一直叫到里面的函数，那时不再计数。
  usage.calls = -Infinity;
  return { vars: scope.vars, problems: usage.problems };
}
