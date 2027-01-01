/**
 * 练习场用的 Boss 资料：策略库只写了预兆，这里补上属性、CT、普攻、计数和各自的特殊机制。
 *
 * 机制和触发条件整理自公开攻略，来源见 README。攻略没写具体数值的，用 `notes` 注明是假设。
 * 写法见 docs/practice-pack.md；`omens` 的键是预兆的译名，同名的写成「名字#第几条」。
 */
import { damage, debuffs, hits } from './notation.js';

/* ---------- 几种常用的写法 ---------- */

const forever = { turns: null, fixed: true };
const level = (name, amount, rest) => ({ type: 'level', name, amount, ...rest });
const setLevel = (name, set, rest) => ({ type: 'level', name, set, ...rest });
const onFoe = (status, rest) => ({ type: 'status', status, target: 'self', ...rest });
const onParty = (status, rest) => ({ type: 'status', status, target: 'party', ...rest });
/** 从头到尾都有的状态。 */
const always = (...effects) => ({ on: 'battleStart', effects });
const cancelled = (...effects) => ({ on: 'cancelled', effects });

const toAll = { target: 'all' };
const toOne = { target: 'single' };
const spread = (times) => ({ target: 'random', hits: times });

/** 无视全属性减伤的敌人，只有对应属性的减伤有用。 */
const PIERCING = onFoe('piercing', forever);

/* ---------- 九柱神、灾厄这两个系列共用的机制 ---------- */

/** 每解除一次预兆，敌人受到的伤害增加一级，最多 5 级。 */
const ENNEAD_RULE = cancelled(onFoe('takenUp', { value: 5, stack: 5, ...forever }));
const ENNEAD_NOTE = '解除预兆后「受到的伤害增加」每级按 5% 算，是假设的数值。';

/** 开场全员 3 级「魔蚀」，每解除一次预兆 -1，降到 0 时清掉弱体、立即奥义、伤害上升。 */
const EROSION = {
  marks: [
    {
      name: '魔蚀',
      on: 'party',
      start: 3,
      perLevel: { amplify: -10, defense: -10 },
      reach: [
        {
          at: 0,
          effects: [
            { type: 'cleanse', target: 'party', count: 99 },
            { type: 'charge', target: 'party', amount: 100 },
            onParty('amplify', { value: 20, ...forever }),
          ],
        },
      ],
    },
  ],
  rules: [cancelled(level('魔蚀', -1))],
};
const EROSION_NOTE = '「魔蚀」每级按伤害和防御各 -10%、降到 0 之后伤害 +20% 算，是假设的数值。';

/** 灾厄系列：在共用机制之外再加各自的。 */
const calamity = ({ marks = [], rules = [], notes = [], ...rest }) => ({
  normal: toAll,
  ...rest,
  marks: [...EROSION.marks, ...marks],
  rules: [...EROSION.rules, ...rules],
  notes: [EROSION_NOTE, ...notes],
});

/** 计数每回合涨一级，涨满就放大招，放完清零。 */
const fills = (name, max) => ({ marks: [{ name, max }], rules: [{ on: 'turnEnd', effects: [level(name, 1)] }] });

/* ---------- 各个 Boss ---------- */

const COLORS = ['火风', '水土', '光暗'];
const inForm = (form) => ({ level: { name: '形态', min: form, max: form } });
/** 天元：每打满 5000 万就来一个预兆，来哪个看现在的形态。 */
const surge = (source, form) => ({ when: [{ type: 'dealt', anyOf: [damage(50_000_000, source)], needs: inForm(form) }] });
const twinDragons = (form, first, second) => ({
  needs: inForm(form),
  extra: [level(`${first}龙龙气`, 2), level(`${second}龙龙气`, 2)],
  unknown: [],
});

/** @type {Record<string, object>} 键是策略库里的编号 */
export const BOSS_PROFILES = {
  /* ---------- 顶级 ---------- */

  hexachromatic: {
    ct: 2,
    normal: toAll,
    marks: [{ name: '形态', startsRandom: true, min: 1, max: 3, wraps: true, labels: { 1: COLORS[0], 2: COLORS[1], 3: COLORS[2] } }],
    rules: [{ on: 'hp', percents: [80, 60], effects: [level('形态', 1)] }],
    omens: {
      彻底崩坏: surge('skill', 1),
      炽烈之炎: surge('ca', 1),
      天地激震: surge('skill', 2),
      凶暴吸引: surge('ca', 2),
      坏死风暴: surge('skill', 3),
      万雷散华: surge('ca', 3),
      '朱之灼爪·翠之瓢喙': twinDragons(1, '火', '风'),
      '碧之涡核·金之岩掷': twinDragons(2, '水', '土'),
      '白之煌闪·黑之咒祸': twinDragons(3, '光', '暗'),
      穹龙的试炼: {
        hurt: [],
        effects: [],
        unknown: [],
        lasting: {
          turns: 6,
          attacks: true,
          statuses: [onFoe('takenCap', forever)],
          each: [
            { type: 'damage', target: 'party', amount: 10_000, plain: true },
            { type: 'randomStatus', side: 'bad', target: 'party', count: 1 },
          ],
        },
      },
    },
    notes: ['HP 80% 和 60% 换形态时按固定顺序轮换。', '「龙气」和「坩埚等级」只计数，对伤害的影响没有模拟。'],
  },

  'super-ultimate-bahamut': {
    ct: 2,
    normal: toOne,
    phases: [{ below: 51, normal: toAll }],
    marks: [{ name: '神意', start: 6, max: 30, perLevel: { attack: 5, defense: 3 } }],
    rules: [cancelled(level('神意', -1))],
    omens: {
      诞生支配者: { extra: [{ type: 'retreat', target: 'hit' }], unknown: [] },
      大挤压: { when: [{ type: 'ct', from: 51, to: 11 }, { type: 'ct', from: 10, to: 0, needs: { skip: 1 } }] },
      创世之茧: { effects: [], unknown: [], lasting: { turns: 5, each: [level('神意', 1)] } },
    },
    notes: ['六种「神意」合成一个计数，每级按攻击 +5%、防御 +3% 算，是假设的数值。'],
  },

  'dark-rapture-zero': {
    element: 'none',
    ct: 2,
    chainGaugeMax: 200,
    normal: { ...spread(4), ta: 100 },
    omens: {
      失乐园: { when: [{ type: 'opening' }] },
      特塞拉: { when: [{ type: 'early', chance: 50 }] },
      轨道共振: { unknown: [] },
      反神国: { unknown: ['解除后去掉自己属性的试炼'] },
      终末的福音: { extra: [onFoe('takenCap', { turns: 3 })] },
    },
    locks: [{ at: 10, until: '反神国' }],
    notes: ['「终末倒计时」和各种苹果没有模拟。', '「特塞拉」的出现几率按 50% 算；80% 之后的三连预兆，条件是随机的。'],
  },

  versusia: {
    ct: 2,
    normal: spread(4),
    marks: [{ name: 'G 槽', max: 100 }],
    rules: [{ on: 'turnEnd', effects: [level('G 槽', 5)] }],
    omens: {
      破坏的试炼: {
        when: [{ type: 'turn', turn: 1 }],
        hurt: [],
        effects: [],
        unknown: [],
        lasting: {
          turns: 10,
          attacks: true,
          statuses: [onFoe('cut', { value: 95, ...forever })],
          each: [
            { type: 'damage', target: 'party', maxHp: 10, plain: true },
            { type: 'randomStatus', side: 'bad', target: 'party', count: 2 },
          ],
        },
      },
      '净土#3': { when: [{ type: 'level', name: 'G 槽', at: 100 }], extra: [setLevel('创世之翼', 1)], unknown: [], once: true },
      神击: { when: [{ type: 'after', name: '净土#3' }, { type: 'after', name: '神击' }], unknown: [], harderEvery: 5 },
    },
    notes: ['「G 槽」按每回合 +5 算，试炼期间的减伤按 95% 算，都是假设的数值。', '「次元连锁」、光背和各种「天」的强化没有模拟。'],
  },

  /* ---------- 列万斯 ---------- */

  mugen: {
    element: 'fire',
    ct: 2,
    normal: toAll,
    marks: [
      { name: '灭尽', start: 5, perLevel: { attack: 10 } },
      { name: '形态', start: 1, min: 1, max: 2, labels: { 1: '第一形态', 2: '第二形态' } },
    ],
    rules: [always({ type: 'damage', target: 'party', amount: 55_000, element: 'fire' }), cancelled(level('灭尽', -1))],
    phases: [{ below: 100 }],
    omens: {
      无限连击: { needs: { level: { name: '形态', max: 1 } } },
      无数: { needs: { level: { name: '形态', max: 1 } } },
      无极限: { extra: [{ type: 'heal', target: 'self', percent: 100 }, setLevel('形态', 2)] },
      无限冲击: { when: [{ type: 'hurt', amount: 30_000 }] },
    },
    locks: [{ at: 1, until: '无极限' }],
    notes: ['「灭尽」开场按 5 级、每级攻击 +10% 算，是假设的数值。'],
  },

  diaspora: {
    element: 'water',
    ct: 2,
    normal: toAll,
    rules: [
      always({ type: 'damage', target: 'party', amount: 50_000, element: 'water' }),
      cancelled({ type: 'damage', target: 'self', amount: 10_010_000, plain: true }),
      ...['attack', 'skill', 'ca'].map((source) => ({
        on: 'each',
        each: damage(300_000_000, source),
        limit: { total: 1 },
        effects: [onFoe(`${source}Cut`, { value: 90, ...forever })],
      })),
    ],
    omens: {
      紧急修复系统: {
        when: [{ type: 'dealt', anyOf: ['attack', 'skill', 'ca'].map((source) => damage(300_000_000, source)), once: true }],
        effects: [],
        unknown: [],
        lasting: { turns: 99, statuses: [onFoe('takenCap', { value: 10_000, ...forever })], each: [{ type: 'heal', target: 'self', amount: 10_010_000 }] },
      },
      虚数胧核: { hurt: [{ target: 'all', times: 10 }, { target: 'all', amount: 10_000, perDebuff: true }] },
    },
    notes: ['每回合掉血的量攻略没写，没有模拟。'],
  },

  siegfried: {
    element: 'earth',
    ct: 8,
    normal: { ...toAll, da: 100, ta: 30 },
    marks: [
      { name: '霸爪', perLevel: { attack: 3, ta: 3 } },
      { name: '护鳞', perLevel: { defense: 3 } },
    ],
    rules: [
      { on: 'cancelled', effects: [{ type: 'ct', target: 'self', amount: 1 }, { type: 'heal', target: 'self', amount: 999_999 }] },
      { on: 'cancelled', omens: ['诡计'], effects: [level('霸爪', -3), level('护鳞', 1)] },
      { on: 'cancelled', omens: ['乌维'], effects: [level('霸爪', 1), level('护鳞', -3)] },
      { on: 'turnEnd', when: { unless: hits(20) }, effects: [{ type: 'ct', target: 'self', amount: 1 }] },
    ],
    omens: {
      苦痛之牙: {
        hurt: [
          { target: 'random', count: 12, times: 60 },
          { target: 'all', maxHp: 100, ko: true, needs: [{ name: '霸爪', min: 10 }, { name: '护鳞', min: 10 }] },
        ],
      },
    },
    notes: ['「霸爪」「护鳞」每级加多少是假设的数值。'],
  },

  seofon: {
    element: 'wind',
    ct: 2,
    normal: toAll,
    marks: [
      { name: '剑光', start: 2, perLevel: { attack: 5, da: 10, ta: 5 } },
      { name: 'FC 槽', max: 100, labels: {} },
    ],
    rules: [
      cancelled(level('剑光', -2)),
      {
        on: 'skill',
        when: { level: { name: 'FC 槽', min: 100 } },
        effects: [{ type: 'damage', target: 'party', amount: 30_000, plain: true }, { type: 'summonRecast', amount: 99 }, setLevel('FC 槽', 0)],
      },
    ],
    omens: { 千剑: { when: [{ type: 'after', name: '纹章', missed: true }, { type: 'turn', turn: 10 }] } },
    notes: ['「剑光」每级加多少是假设的数值；敌人 FC 槽满时打断技能的效果没有模拟，只算伤害和召唤石。'],
  },

  cosmos: {
    element: 'light',
    ct: 2,
    normal: { ...toOne, hits: 3 },
    marks: [{ name: '天平', min: -10, max: 10, labels: { '-10': '蓝到头', 0: '持平', 10: '红到头' } }],
    rules: [
      { on: 'each', each: hits(10), effects: [level('天平', -1)] },
      { on: 'each', each: hits(1, { threshold: 3_000_000 }), effects: [level('天平', 1)] },
    ],
    omens: {
      '调停风暴#1': { needs: { level: { name: '天平', min: -3, max: 3 } } },
      '双重呐喊#1': { needs: { level: { name: '天平', min: -3, max: 3 } } },
      '调停风暴#2': { when: [{ type: 'ct', needs: { level: { name: '天平', max: -4 } } }] },
      '双重呐喊#2': { when: [{ type: 'ct', needs: { level: { name: '天平', max: -4 } } }] },
      '调停风暴#3': { when: [{ type: 'ct', needs: { level: { name: '天平', min: 4 } } }] },
      '双重呐喊#3': { when: [{ type: 'ct', needs: { level: { name: '天平', min: 4 } } }] },
      横扫爆轰: { extra: [setLevel('天平', 6, { when: { hpAbove: 51 } }), setLevel('天平', -6, { when: { hpBelow: 25 } })], unknown: [] },
      最终爆轰: { when: [{ type: 'missed', count: 3 }, { type: 'level', name: '天平', at: 10 }, { type: 'level', name: '天平', at: -10 }] },
    },
    notes: ['天平从 -10（蓝）到 10（红），偏 4 格以上算「明显」，格数是假设的。'],
  },

  agastia: {
    element: 'dark',
    ct: 2,
    normal: toAll,
    marks: [{ name: '极限突破', max: 4 }],
    rules: [
      always(onFoe('cut', { value: 30, ...forever })),
      cancelled(level('极限突破', 1)),
      { on: 'fatalChain', when: { level: { name: '极限突破', min: 4 } }, effects: [{ type: 'remove', status: 'cut', target: 'self' }] },
    ],
    notes: ['攒满「极限突破」之前的减伤按 30% 算，是假设的数值。'],
  },

  /* ---------- 六龙 ---------- */

  wilnas: {
    element: 'fire',
    ct: 2,
    keepsCt: true,
    normal: toOne,
    rules: [always(PIERCING)],
  },
  wamdus: {
    element: 'water',
    ct: 2,
    keepsCt: true,
    normal: spread(4),
    phases: [{ below: 40, ct: 1 }],
    rules: [always(PIERCING)],
  },
  galleon: {
    element: 'earth',
    ct: 2,
    normal: null,
    rules: [always(PIERCING), { on: 'hp', percents: [40], effects: [{ type: 'cleanse', target: 'self', count: 99 }] }],
  },
  ewiyar: {
    element: 'wind',
    ct: 2,
    normal: toAll,
    phases: [{ below: 40, normal: spread(4) }],
    rules: [always(PIERCING)],
  },
  'lu-woh': {
    element: 'light',
    ct: 2,
    keepsCt: true,
    normal: spread(4),
    phases: [{ below: 40, ct: 5 }],
    rules: [always(PIERCING)],
    notes: ['双方每回合回复 HP 的场地效果，攻略没写数值，没有模拟。'],
  },
  fediel: {
    element: 'dark',
    ct: 3,
    keepsCt: true,
    normal: spread(2),
    phases: [{ below: 70, ct: 2 }, { below: 40, defense: 12 }],
    rules: [always(PIERCING), { on: 'hp', percents: [40], effects: [onParty('noHeal', forever)] }],
    notes: ['双方每回合掉 HP 的场地效果，攻略没写数值，没有模拟。'],
  },

  /* ---------- 九柱神 ---------- */

  atum: {
    element: 'fire',
    ct: 2,
    normal: toAll,
    rules: [ENNEAD_RULE],
    omens: {
      冠冕之幕: { effects: [], unknown: [], lasting: { turns: 4, statuses: [onFoe('defUp', { value: 100, ...forever }), onFoe('reflect', forever)] } },
    },
    notes: [ENNEAD_NOTE],
  },
  tefnut: {
    element: 'water',
    ct: 2,
    attack: 4_000,
    normal: toAll,
    phases: [{ below: 40, ct: 5 }],
    rules: [ENNEAD_RULE],
    notes: [ENNEAD_NOTE],
  },
  bennu: {
    element: 'earth',
    ct: 3,
    normal: toAll,
    phases: [{ below: 50, ct: 2 }],
    rules: [ENNEAD_RULE],
    notes: [ENNEAD_NOTE],
  },
  ra: {
    element: 'wind',
    ct: 2,
    normal: spread(2),
    phases: [{ below: 50, ct: 1 }],
    rules: [ENNEAD_RULE],
    notes: [ENNEAD_NOTE],
  },
  horus: {
    element: 'light',
    ct: 2,
    attack: 3_750,
    normal: spread(3),
    phases: [{ below: 50, ct: 1, attack: 7_250, normal: toAll }],
    rules: [ENNEAD_RULE],
    notes: [ENNEAD_NOTE],
  },
  osiris: {
    element: 'dark',
    ct: 3,
    attack: 4_500,
    normal: spread(2),
    phases: [{ below: 40, ct: 2, attack: 10_000, normal: spread(4) }],
    rules: [ENNEAD_RULE],
    notes: [ENNEAD_NOTE],
  },

  /* ---------- 世界、贝利尔、别西卜 ---------- */

  'the-world': {
    ct: 2,
    normal: spread(2),
    phases: [{ below: 75, normal: toAll }],
    marks: [{ name: '世界之诗', max: 2 }],
    omens: {
      投影世界: { effects: [], unknown: [], lasting: { turns: 2, statuses: [onFoe('reflect', forever)], each: [level('世界之诗', 1)] } },
      梅比彗星: { hurt: [{ target: 'random', count: 20, times: 14 }, { target: 'all', amount: 10_000, perLevel: '世界之诗' }], unknown: [] },
      '诗之危机#2': { hurt: [{ target: 'all', currentHp: 50 }, { target: 'all', maxHp: 100, ko: true, needs: [{ name: '世界之诗', min: 2 }] }], unknown: [] },
    },
  },

  belial: {
    element: 'none',
    ct: 6,
    normal: toAll,
    phases: [{ below: 50, normal: { ...toOne, hits: 3 } }],
    marks: [{ name: '暗之意志', start: 5 }],
    rules: [cancelled(level('暗之意志', -1))],
    omens: {
      '雷蒙盖顿#1': { when: [{ type: 'opening' }], effects: [], unknown: [] },
      '重生#2': { hurt: [{ target: 'all', times: 1 }, { target: 'all', amount: 10_000, perLevel: '暗之意志' }], unknown: [] },
    },
    notes: ['「暗之意志」开场按 5 级算，是假设的数值。', '「谋略果实」、50% 之后吸收属性伤害、对减速技能的反击没有模拟。'],
  },

  beelzebub: {
    element: 'none',
    ct: 1,
    normal: toAll,
    marks: [{ name: '超越', max: 3, mods: { 1: { attack: 5 }, 2: { attack: 10 }, 3: { attack: 40, defense: 20 } } }],
    rules: [always(PIERCING), { on: 'special', effects: [level('超越', 1)] }, cancelled(level('超越', -2))],
    omens: {
      同音速: { hurt: [{ target: 'random', count: 3, times: 9 }], needs: { without: 'overdrive' }, unknown: ['敌人获得反击'] },
      '混沌之剑#2': { when: [{ type: 'ct', from: 100, to: 76, needs: { status: 'overdrive' } }] },
      黑蝇: { hurt: [{ target: 'random', count: 6, times: 18 }], needs: { without: 'overdrive' } },
      业: { when: [{ type: 'hp', percents: [75, 60] }, { type: 'ct', from: 75, to: 51, needs: { status: 'overdrive' } }] },
      正义处决: { needs: { without: 'overdrive' } },
      '混沌之剑#3': { when: [{ type: 'ct', from: 50, to: 0, needs: { status: 'overdrive' } }] },
      朗之万领域: {
        effects: [],
        unknown: [],
        lasting: {
          turns: 4,
          statuses: [onFoe('reflect', { value: 2_000, ...forever })],
          punish: { skills: ['damage', 'debuff'], effects: [{ type: 'damage', target: 'party', amount: 30_000, plain: true }] },
        },
      },
      混沌军团: { hurt: [{ target: 'all', times: 20 }, { target: 'all', maxHp: 80, needs: [{ name: '超越', min: 3 }] }], unknown: [] },
      王者信仰: { when: [{ type: 'past', turn: 30, from: 50, to: 0 }] },
    },
    notes: [
      '「同音速」按共 9 倍、「黑蝇」按共 18 倍算，攻略只写了打几次。',
      '「超越」每级加多少、「朗之万领域」反击 30,000 是假设的数值；50% 之后的回合上限按 6 人参战算。',
    ],
  },

  /* ---------- 灾厄 ---------- */

  belmervolk: calamity({
    element: 'fire',
    ct: 2,
    marks: [{ name: '狱热', max: 20 }, { name: '终炎' }],
    notes: ['「终炎」会让 60% 和 20% 的预兆更难解，攻略没写加多少，没有模拟。'],
  }),
  'belmervolk-hard': calamity({
    element: 'fire',
    ct: 2,
    marks: [{ name: '狱热', max: 30 }, { name: '灭焰' }],
    omens: {
      '万物焚尽#1': { hurt: [{ target: 'all', times: 24 }] },
      '万物焚尽#2': { when: [{ type: 'level', name: '灭焰', at: 5 }] },
      '万物焚尽·终': { when: [{ type: 'level', name: '灭焰', at: 10, resets: true }] },
      '星辰散射#3': { unknown: [] },
    },
    locks: [{ at: 20, until: '星辰散射#3' }],
    notes: ['80% 的「万物焚尽」按共 24 倍算，攻略只写了打 8 次。', '炮核露出来时打掉耐久的机制没有模拟。'],
  }),
  nihuyvintae: calamity({
    ct: 2,
    notes: ['「万象源水」没有模拟；想练「永劫噬灭」的话，可以手动让它在下回合出现。'],
  }),
  'nihuyvintae-hard': calamity({
    ct: 2,
    marks: [{ name: '惨相', max: 1 }],
    omens: { '永劫噬灭#2': { when: [{ type: 'every', turns: 3, needs: { level: { name: '惨相', min: 1 } } }] } },
  }),
  narophirmidas: calamity({
    ct: 3,
    phases: [{ below: 50, ct: 2 }],
    ...fills('黄金乡', 10),
    omens: { 黄金乡: { when: [{ type: 'level', name: '黄金乡', at: 10, resets: true }] } },
    notes: ['「黄金乡」按每回合 +1 算，是假设的数值。'],
  }),
  macutanmacar: calamity({
    ct: 2,
    marks: [{ name: '开封', max: 5 }],
    omens: { 禁破解放: { when: [{ type: 'level', name: '开封', at: 5, resets: true }] } },
  }),
  papahlukruva: calamity({
    ct: 2,
    ...fills('监视', 5),
    omens: { 禁知降临: { when: [{ type: 'level', name: '监视', at: 5, resets: true }] } },
    notes: ['「监视」按每回合 +1 算，是假设的数值；「机械化」只计数。'],
  }),
  'papahlukruva-hard': calamity({
    ct: 3,
    ...fills('烂实', 5),
    omens: { '禁知乱射·极': { when: [{ type: 'level', name: '烂实', at: 5, resets: true }] } },
    notes: ['「烂实」按每回合 +1 算，是假设的数值。'],
  }),
  zamalvoch: calamity({
    ct: 2,
    marks: [{ name: '冥堕之页', max: 5 }],
    omens: { 冥堕宣告: { when: [{ type: 'level', name: '冥堕之页', at: 5, resets: true }] } },
  }),
  'zamalvoch-hard': calamity({
    ct: 2,
    marks: [{ name: '冥堕之页', max: 5 }],
    omens: { '冥堕宣告#1': { when: [{ type: 'level', name: '冥堕之页', at: 5, resets: true }] } },
  }),

  /* ---------- 试炼 ---------- */

  'trial-artisan': {
    element: 'earth',
    ct: 2,
    defense: 20,
    normal: toAll,
    phases: [{ below: 25, ct: 1 }],
    rules: [{ on: 'turnEnd', when: { hpBelow: 50, unless: debuffs(5) }, effects: [onFoe('defUp', { value: 50, turns: 2 })] }],
    notes: ['50% 之后的防御架势按防御 +50% 算，是假设的数值。'],
  },
  'trial-star': {
    element: 'fire',
    ct: 2,
    defense: 20,
    normal: toAll,
    notes: ['开场的「使魔的恶作剧」和 5 种「阵」没有模拟；「六壬神咒·极」可以手动让它在下回合出现。'],
  },
  'trial-paragon': {
    element: 'light',
    ct: 2,
    defense: 20,
    normal: toAll,
    phases: [{ below: 20, ct: 1 }],
    marks: [
      {
        name: '姿态',
        start: 1,
        min: 1,
        max: 3,
        labels: { 1: '圣骑士', 2: '豪杰', 3: '两种同时' },
        mods: { 1: { attackCut: 90 }, 2: { attack: 30, da: 50, ta: 20 }, 3: { attackCut: 90, attack: 30, da: 50, ta: 20 } },
      },
    ],
    omens: {
      姿态变换: {
        extra: [
          setLevel('姿态', 2, { when: { hpAbove: 61 } }),
          setLevel('姿态', 1, { when: { hpAbove: 41, hpBelow: 60 } }),
          setLevel('姿态', 2, { when: { hpAbove: 21, hpBelow: 40 } }),
          setLevel('姿态', 3, { when: { hpBelow: 20 } }),
        ],
        unknown: [],
      },
    },
    notes: ['「豪杰」姿态的攻击和连击加多少是假设的数值。'],
  },

  /* ---------- 沙盒 ---------- */

  grani: { ct: 2, normal: toOne },
  baal: { ct: 2, normal: toOne },
  'fame-gunner': { ct: 2, normal: toAll },
  garuda: { ct: 2, normal: toOne },
  goliath: { ct: 2, normal: toOne },
  athena: { ct: 2, normal: toOne },
  harbinger: { ct: 2, normal: toAll },
  erosian: { ct: 2, normal: toOne },

  /* ---------- 方阵 III ---------- */

  'colossus-ira': { element: 'fire', ct: 3, normal: toAll, phases: [{ below: 50, normal: spread(4) }] },
  'leviathan-mare': { element: 'water', ct: 4, normal: toAll, phases: [{ below: 35, ct: 3 }] },
  'yggdrasil-arbos': { element: 'earth', ct: 2, normal: toAll, notes: ['「森罗的慈惠」没有模拟。'] },
  'tiamat-aura': { element: 'wind', ct: 1, normal: toOne },
  'luminiera-credo': {
    element: 'light',
    ct: 3,
    normal: spread(2),
    phases: [{ below: 40, ct: 2 }],
    omens: { 圣枪合体: { extra: [{ type: 'remove', status: 'takenCap', target: 'self' }] } },
  },
  'celeste-ater': { element: 'dark', ct: 2, normal: toAll },
  'legion-void': { ct: 2, normal: toAll, notes: ['「存在动摇」没有模拟。'] },
};
