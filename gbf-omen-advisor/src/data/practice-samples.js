/**
 * 练习场自带的示例资料：没有导入任何东西时也能马上开打，同时示范资料包怎么写（见 docs/practice-pack.md）。
 *
 * 全部是编的，不是游戏里的真实角色和武器，名字都带「示例」。
 */
import { ELEMENTS, REAL_ELEMENTS } from '../core/elements.js';
import { FORMAT } from '../core/practice/pack.js';

export const SAMPLE_LEADER = 'sample-leader';

const status = (id, target, rest) => ({ type: 'status', status: id, target, ...rest });
/** 打得越多下，每一下的上限越低。 */
const damage = (multiplier, hits = 1, rest) => ({ type: 'damage', multiplier, hits, cap: Math.round(900_000 / hits ** 0.6 / 1000) * 1000, ...rest });

const CHARACTERS = [
  {
    id: SAMPLE_LEADER,
    name: '示例·主角',
    leader: true,
    attack: 9_000,
    hp: 2_200,
    ca: { name: '示例奥义', multiplier: 450, cap: 1_800_000, effects: [status('atkUp', 'party', { value: 20, turns: 3 })] },
    skills: [
      { name: '破甲', type: 'debuff', recast: 5, effects: [status('atkDown', 'foe', { value: 25, turns: 6 }), status('defDown', 'foe', { value: 25, turns: 6 })] },
      { name: '全力攻势', type: 'buff', recast: 6, effects: [status('atkUp', 'party', { value: 30, turns: 3 }), status('multiUp', 'party', { value: 30, turns: 3 })] },
      { name: '驱散一击', type: 'damage', recast: 5, effects: [damage(400), { type: 'dispel', target: 'foe', count: 1 }] },
      { name: '全员减伤', type: 'buff', recast: 7, effects: [status('cut', 'party', { value: 70, turns: 1 })] },
    ],
  },
  {
    id: 'sample-striker',
    name: '示例·连斩手',
    attack: 10_500,
    hp: 1_900,
    da: 20,
    ta: 10,
    skills: [
      { name: '十连斩', type: 'damage', recast: 5, effects: [damage(120, 10)] },
      { name: '三连架势', type: 'buff', recast: 6, effects: [status('sureTa', 'self', { turns: 2 }), status('echo', 'self', { value: 30, turns: 3 })] },
      { name: '抢攻', type: 'damage', recast: 8, effects: [damage(300, 2), { type: 'attack', target: 'self' }] },
    ],
    passives: [{ name: '乘胜追击', on: 'ta', limit: { perTurn: 1 }, effects: [damage(100, 3)] }],
  },
  {
    id: 'sample-caster',
    name: '示例·咒术师',
    attack: 9_500,
    hp: 1_800,
    skills: [
      { name: '六重诅咒', type: 'debuff', recast: 6, effects: ['burn', 'poison', 'blind', 'multiDown', 'elementDefDown', 'slow'].map((id) => status(id, 'foe', { turns: 4 })) },
      { name: '爆裂咒', type: 'damage', recast: 4, effects: [damage(200, 5)] },
      { name: '沉默之雾', type: 'debuff', recast: 7, effects: [{ type: 'dispel', target: 'foe', count: 2 }, status('atkDown', 'foe', { value: 30, turns: 4 })] },
    ],
  },
  {
    id: 'sample-guardian',
    name: '示例·守护者',
    attack: 8_500,
    hp: 2_800,
    skills: [
      { name: '不动之盾', type: 'buff', recast: 6, effects: [status('coverAll', 'self'), status('defUp', 'self', { value: 100, turns: 1 }), status('cut', 'self', { value: 50, turns: 1 })] },
      { name: '守护之光', type: 'buff', recast: 7, effects: [status('immune', 'party'), status('shield', 'party', { value: 3_000 })] },
      { name: '挑衅', type: 'debuff', recast: 5, effects: [status('hostilityUp', 'self', { value: 20, turns: 3 }), status('defDown', 'foe', { value: 20, turns: 4 })] },
    ],
    passives: [{ name: '反击', on: 'damaged', limit: { perTurn: 1 }, effects: [damage(300)] }],
  },
  {
    id: 'sample-healer',
    name: '示例·医师',
    attack: 8_000,
    hp: 2_100,
    skills: [
      { name: '治愈之风', type: 'heal', recast: 5, effects: [{ type: 'heal', target: 'party', percent: 30, cap: 3_000 }, { type: 'cleanse', target: 'party', count: 1 }] },
      { name: '净化', type: 'heal', recast: 6, effects: [{ type: 'cleanse', target: 'party', count: 99 }] },
      { name: '起死回生', type: 'heal', recast: 0, uses: 1, effects: [{ type: 'revive', percent: 50 }, { type: 'heal', target: 'party', percent: 20 }] },
    ],
    passives: [{ name: '晨露', on: 'turnEnd', effects: [{ type: 'heal', target: 'lowestHp', amount: 500 }] }],
  },
  {
    id: 'sample-ougi',
    name: '示例·奥义手',
    attack: 10_000,
    hp: 1_900,
    ca: { name: '示例·终结奥义', multiplier: 550, cap: 2_300_000, effects: [{ type: 'charge', target: 'others', amount: 10 }] },
    skills: [
      { name: '蓄势', type: 'buff', recast: 6, effects: [{ type: 'charge', target: 'party', amount: 30 }] },
      { name: '解放', type: 'buff', recast: 8, effects: [status('caReady', 'party'), status('caDamageUp', 'party', { value: 50, turns: 1 })] },
      { name: '贯穿', type: 'damage', recast: 5, effects: [damage(600)] },
    ],
  },
  {
    // 只写了说明文字，效果由程序推测；用实战读到的角色也是这样。
    id: 'sample-text',
    name: '示例·只写了说明的角色',
    attack: 9_500,
    hp: 2_000,
    skills: [
      { name: '说明一', type: 'damage', recast: 5, text: '敵に4回火属性ダメージ/敵の攻撃DOWN/防御DOWN' },
      { name: '说明二', type: 'buff', recast: 6, text: '我方全体攻击UP/防御UP/奥义槽20%UP' },
      { name: '说明三', type: 'heal', recast: 7, text: 'Restore 25% of all allies\' HP / Remove 1 debuff from all allies' },
    ],
  },
];

/** 每种属性一套武器。 */
const weaponsOf = (element) => {
  const { label } = ELEMENTS[element];
  const make = (id, name, rest) => ({ id: `sample-${element}-${id}`, name: `示例·${label}之${name}`, element, ...rest });
  return [
    make('sword', '圣剑（神石）', { attack: 2_800, hp: 220, skills: [{ use: 'normal-might-big-ii' }, { use: 'normal-verity-big' }] }),
    make('lance', '战枪（神石浑身）', { attack: 2_600, hp: 240, skills: [{ use: 'normal-might-big' }, { use: 'normal-stamina-big' }] }),
    make('axe', '巨斧（方阵）', { attack: 2_700, hp: 260, skills: [{ use: 'magna-might-big' }, { name: '方阵守护', aura: 'magna', mods: { hp: 8 } }] }),
    make('spear', '长枪（方阵浑身）', { attack: 2_600, hp: 240, skills: [{ use: 'magna-might-medium' }, { use: 'magna-stamina-big' }] }),
    make('bow', '长弓（方阵三手）', { attack: 2_500, hp: 200, skills: [{ use: 'magna-might-medium' }, { use: 'magna-trium-big' }] }),
    make('staff', '权杖（EX）', { attack: 2_900, hp: 180, skills: [{ use: 'ex-might-unworldly' }, { name: '属性强化', mods: { element: 20 } }] }),
    make('blade', '邪刃（上限）', { attack: 2_700, hp: 210, skills: [{ use: 'quintessence' }, { use: 'fixed-pact' }, { name: '技能与奥义上限', mods: { skillCap: 25, caCap: 25 } }] }),
  ];
};

const summonsOf = (element) => {
  const { label } = ELEMENTS[element];
  const make = (id, name, rest) => ({ id: `sample-${element}-${id}`, name: `示例·${label}之${name}`, element, ...rest });
  return [
    make('titan', '神石', { attack: 2_800, hp: 900, aura: [{ element, normal: 170 }], call: { effects: [damage(900, 1, { element, target: 'foes' }), status('elementAtkUp', 'party', { value: 40, turns: 3, element })] } }),
    make('omega', '方阵石', { attack: 2_600, hp: 950, aura: [{ element, magna: 170 }], call: { effects: [damage(900, 1, { element, target: 'foes' }), status('atkUp', 'party', { value: 30, turns: 3 })] } }),
    make('spirit', '精灵', { attack: 2_200, hp: 700, aura: [{ element, mods: { element: 100 } }], subAura: [{ element, mods: { element: 20 } }], call: { opening: 3, effects: [status('cut', 'party', { value: 50, turns: 1 }), { type: 'heal', target: 'party', percent: 20, cap: 2_000 }] } }),
  ];
};

export const SAMPLE_PACK = {
  format: FORMAT,
  version: 1,
  name: '自带的示例',
  note: '全部是编的，用来熟悉操作和示范写法。',
  characters: CHARACTERS,
  weapons: REAL_ELEMENTS.flatMap(weaponsOf),
  summons: REAL_ELEMENTS.flatMap(summonsOf),
};

/** 刚打开练习场时的编队，按敌人的弱点属性配武器。 */
export const sampleTeam = (element) => {
  const id = (kind) => `sample-${element}-${kind}`;
  return {
    members: [SAMPLE_LEADER, 'sample-striker', 'sample-caster', 'sample-guardian', 'sample-healer', 'sample-ougi'],
    weapons: ['staff', 'axe', 'axe', 'axe', 'spear', 'spear', 'spear', 'bow', 'blade', 'blade', null, null, null].map((kind) => kind && id(kind)),
    summons: ['omega', 'spirit', 'spirit', 'spirit', 'spirit', 'omega'].map(id),
    grid: 'weapons',
    totals: { element, attack: 45_000, hp: 15_000, bonuses: { magna: 300, normal: 50, ex: 60, element: 120, cap: 20 } },
    typed: {},
  };
};
