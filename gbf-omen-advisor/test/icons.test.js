import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BONUSES, IRRELEVANT } from '../src/core/damage/bonuses.js';
import { readEffects, recognizeIcon } from '../src/core/damage/icons.js';

describe('按文件名认武器技能的图标', () => {
  it('编队页上实际出现过的都认得', () => {
    const seen = {
      '01_icon_might_01.png': 'normal',
      '01_icon_might_03.png': 'ex',
      '01_icon_might_04.png': 'odious',
      '01_icon_stamina_01.png': 'normalStamina',
      '01_icon_e_atk_02.png': 'element',
      '01_icon_da_rate.png': 'da',
      '01_icon_ta_rate.png': 'ta',
      '01_icon_windoptimus.png': IRRELEVANT,
      '03_icon_hp.png': IRRELEVANT,
      '03_icon_turn_dmg_2.png': IRRELEVANT,
    };
    for (const [icon, key] of Object.entries(seen)) assert.equal(recognizeIcon(icon), key, icon);
  });

  it('同样规律的其他写法也认得，带不带路径都一样', () => {
    const similar = {
      'enmity_02': 'magnaEnmity',
      'stamina_03': 'exStamina',
      'enmity_04': 'odiousEnmity',
      'normal_dmg_cap': 'attackCap',
      'dmg_cap': 'cap',
      'ca_dmg_cap': 'caCap',
      'skill_dmg_cap': 'skillCap',
      'ca_supp': 'caSupplement',
      'skill_supp': 'skillSupplement',
      'dmg_supp': 'supplement',
      'elem_amplify': 'amplify',
      'm_critical': 'crit',
    };
    for (const [name, key] of Object.entries(similar)) {
      assert.equal(recognizeIcon(`assets/img/sp/ui/icon/weapon_skill_label/04_icon_${name}.png`), key, name);
      assert.ok(BONUSES[key], key);
    }
  });

  it('没把握的不猜', () => {
    for (const icon of ['04_icon_ta_supp.png', '01_icon_might_09.png', '05_icon_something.png', 'a.png', '']) assert.equal(recognizeIcon(icon), null, icon);
  });

  it('玩家指定过的优先，认不出来的列出来问', () => {
    const effects = [{ icon: '01_icon_might_01.png', value: 353 }, { icon: '01_icon_might_03.png', value: 135 }, { icon: '09_icon_x.png', value: 5 }];
    assert.deepEqual(readEffects(effects, {}), { weapons: { normal: 353, ex: 135 }, unknown: [{ icon: '09_icon_x.png', value: 5 }] });
    assert.deepEqual(readEffects(effects, { '01_icon_might_03.png': 'magna', '09_icon_x.png': IRRELEVANT }), { weapons: { normal: 353, magna: 135 }, unknown: [] });
  });

  it('同一项的几个数值相加，独立乘区相乘', () => {
    const pair = (name, a, b, icons = {}) => readEffects([{ icon: `01_icon_${name}.png`, value: a }, { icon: `02_icon_${name}.png`, value: b }], icons).weapons;
    assert.deepEqual(pair('da_rate', 18, 7), { da: 25 });
    assert.equal(Math.round(pair('x', 50, 20, { '01_icon_x.png': 'others', '02_icon_x.png': 'others' }).others), 80);
  });
});
