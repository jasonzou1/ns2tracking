/**
 * 按游戏接口的真实字段名拼出来的假数据。角色、技能、Boss 都是虚构的。
 */
import { toGuideBoss } from '../src/data/library.js';

/** `gives` 是技能详情里写的、会给我方的状态：[编号, 说明, 持续多久]；`turns` 是整个技能写的回合数。 */
export function skill(id, name, text, iconType, { recast = 0, max = 6, gives = [], turns } = {}) {
  return [
    {
      class: `ico-ability${id}_${iconType}`,
      'ability-id': String(id),
      'ability-name': name,
      'text-data': text,
      'icon-type': String(iconType),
      'ability-recast': recast,
      'recaset-default': max,
      ...(gives.length > 0 && { ability_detail: { buff: gives.map(([status, detail, effect = '']) => ({ status, detail, effect })), debuff: [] } }),
      ...(turns && { duration: String(turns) }),
    },
  ];
}

export function member(name, extra = {}) {
  return {
    name,
    pid: `pid-${name}`,
    alive: 1,
    leader: 0,
    hp: 30000,
    hpmax: 30000,
    recast: '20',
    recastmax: '100',
    special_skill: '奥義',
    special_skill_recast: '100',
    special_skill_activate_flag: 1,
    is_guard_status: 0,
    is_guard_unavailable: 0,
    condition: { buff: [], debuff: [], num: 0 },
    ...extra,
  };
}

export function omen(texts, extra = {}) {
  return {
    pos: 0,
    special_skill_name: 'カタストロフィ',
    special_skill_type: '1',
    special_skill_comment: '敵全体に無属性ダメージ',
    is_target_all: true,
    target_character_pos: [],
    is_ct_max: true,
    interrupt_display_text: texts,
    ...extra,
  };
}

/** 四人队：剑士（多段伤害）、术士（弱体 / 驱散）、歌者（辅助）、盾卫（防御）。 */
export function abilities(recasts = {}) {
  const at = (id) => ({ recast: recasts[id] ?? 0 });
  return {
    1: {
      mode: 'player',
      pos: 0,
      list: {
        1: skill(101, '五連斬', '敵に5回光属性ダメージ', 1, { ...at(101), max: 5 }),
        2: skill(102, '乱れ雪', 'ターゲットに関わらず10回光属性ダメージ', 1, { ...at(102), max: 8 }),
        3: skill(103, '集中', '自分に必ずトリプルアタック効果', 3, { ...at(103), max: 6 }),
      },
    },
    2: {
      mode: 'npc',
      pos: 1,
      list: {
        1: skill(201, '破防の呪', '敵全体の攻撃DOWN/防御DOWN', 4, { ...at(201), max: 5 }),
        2: skill(202, '業火', '敵に火属性ダメージ/灼熱効果', 1, { ...at(202), max: 7 }),
        3: skill(203, '解呪', '敵の強化効果を1つ無効化', 4, { ...at(203), max: 6 }),
      },
    },
    3: {
      mode: 'npc',
      pos: 2,
      list: {
        1: skill(301, '凱歌', '味方全体の奥義ゲージUP(30%)', 3, { ...at(301), max: 8 }),
        2: skill(302, '癒しの歌', '味方全体のHPを回復/弱体効果を1つ回復', 2, { ...at(302), max: 6 }),
      },
    },
    4: {
      mode: 'npc',
      pos: 3,
      list: {
        1: skill(401, '城壁', '味方全体に全属性ダメージカット(70%)', 3, { ...at(401), max: 9 }),
        2: skill(402, '一番槍', '自分が即座に奥義発動可能', 3, { ...at(402), max: 10 }),
      },
    },
  };
}

const SKILLS = Object.values(abilities()).flatMap(({ list }) => Object.values(list).flat());
/** 插件里认技能用的编号加名字，例如 `101:五連斬`。 */
export const skillId = (id) => `${id}:${SKILLS.find((raw) => raw['ability-id'] === String(id))['ability-name']}`;

export function startResponse(overrides = {}) {
  return {
    raid_id: 90001,
    quest_id: '300000',
    user_id: 12345678,
    nickname: 'テスト騎空士',
    turn: 5,
    multi: 1,
    boss: {
      type: 'l',
      param: [
        {
          name: { ja: '試練の竜', en: 'Trial Dragon' },
          enemy_id: '9999001',
          cjs: 'enemy_9999001',
          Lv: '200',
          hp: 600_000_000,
          hpmax: 1_000_000_000,
          attr: '6',
          // 倒着数：1 就是满了。
          recast: '1',
          recastmax: '3',
          alive: 1,
          condition: { buff: [], debuff: [] },
        },
      ],
    },
    player: {
      param: [member('剣士', { leader: 1 }), member('術士'), member('歌姫'), member('盾騎士'), member('控え1'), member('控え2')],
    },
    formation: ['0', '1', '2', '3'],
    ability: abilities(),
    summon: [
      { id: '2040001', name: '竜神', comment: '闇属性ダメージ(特大)', recast: '0', start_recast: '9' },
      { id: '2040002', name: '守護獣', comment: '味方全体に全属性ダメージカット(50%)', recast: '4', start_recast: '8' },
    ],
    supporter: { id: '2040003', name: '支援竜', comment: '光属性ダメージ(特大)', recast: '0' },
    summon_enable: 1,
    special_skill_flag: 0,
    chain_burst_gauge: 30,
    fatal_chain: { limit: 100 },
    special_skill_indicate: [],
    status: {},
    ...overrides,
  };
}

export const hit = (value, extra = {}) => ({ pos: 0, value, hp: 500_000_000, ...extra });

/** 一次普攻：连击数和每击的命中数。 */
export function attack(pos, swings, hitsPerSwing = 1, value = 100_000) {
  const damage = Object.fromEntries(
    Array.from({ length: swings }, (_, i) => [i, Array.from({ length: hitsPerSwing }, () => hit(value))]),
  );
  return { cmd: 'attack', from: 'player', num: String(pos), pos, damage, total_attack_num: swings };
}

export const chargeAttack = (pos, value) => ({ cmd: 'special', pos, num: String(pos), list: [{ damage: [hit(value)] }] });
export const bossTurn = { cmd: 'turn', mode: 'boss' };

export function abilityResponse(scenario, { recasts, omens, turn = 5, ...status } = {}) {
  return {
    scenario,
    status: {
      turn,
      ability: abilities(recasts),
      ...(omens ? { special_skill_indicate: omens } : {}),
      ...status,
    },
  };
}

/** 只含指定技能的攻略，配合上面的假 Boss 使用。每条只要写测试关心的部分。 */
export const guideWith = (omens, hpMax = 1_000_000_000) =>
  toGuideBoss({
    id: 'trial-dragon',
    names: ['試練の竜'],
    zh: '试炼之龙',
    hp: [hpMax],
    tips: [],
    omens: omens.map((item) => ({ names: [item.zh], hurt: [], effect: '', level: 'should', ...item })),
  });

/** 编队页接口的返回值。`info` 覆盖预测伤害那部分，`npc` 覆盖同伴，`pc` 覆盖武器、召唤石这些。 */
export function deckResponse({ info = {}, edited = {}, npc, pc = {}, ...deck } = {}) {
  const partner = (id, name) => ({ param: { id: Number(id) }, master: { id, name, attribute: 1 } });
  return {
    deck: {
      group_name: 'セットA',
      combination_group_id: 1,
      combination_id: 11,
      priority: '3',
      name: '火マグナ',
      pc: {
        damage_info: {
          assumed_normal_damage: 165_581,
          assumed_advantage_damage: 224_717,
          assumed_normal_damage_attribute: 1,
          assumed_advantage_damage_attribute: 4,
          hp: 30_000,
          effect_value_info: [
            { icon_img: 'a.png', value: '300%', is_max: false },
            { icon_img: 'b.png', value: '10%', is_max: false },
          ],
          weapon_skill_enhance_param: { weapon_skill_enhance: 0, weapon_skill_enhance_magna: 280, weapon_skill_enhance_evil: 0 },
          ...info,
        },
        after_damage_info: edited,
        weapons: {},
        summons: {},
        ...pc,
      },
      npc: npc ?? {
        1: partner('3040000001', '剣士'),
        2: partner('3040000002', '魔法使い'),
        3: partner('3040000003', '射手'),
        4: partner('3040000004', '控え'),
        5: {},
      },
      ...deck,
    },
  };
}
