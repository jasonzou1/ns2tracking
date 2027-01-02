import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFiles, isFullScreen } from '../src/core/motion/files.js';

describe('谁用哪个动画文件', () => {
  const files = createFiles([
    'npc_3040000000_01',
    'npc_3040000000_02',
    'npc_3040000000_02_f1',
    'npc_3040000000_03',
    'kks_sw_1_01',
    'enemy_7300000',
    'phit_3040000000_02',
    'phit_sw_0001',
    'ehit_7300000',
    'nsp_3040000000_02',
    'nsp_3040000000_02_s2',
    'nsp_3040000000_02_s2_b',
    'nsp_3040000000_03_s3',
    'sp_1040000000_0_s2',
    'sp_1040000000_1_s2',
    'sp_1040000000_1',
    'ab_3040000000_01',
    'ab_3040000000_02_hit3',
    'ab_all_3040000000_03',
    'esp_7300000_01',
    'esp_7300000_02_all',
    'summon_2040000000_01_attack',
    'summon_2040000000_01_damage',
    'summon_2030000000',
  ]);

  it('人物：立绘一样的先用，没有就用前面最近的那张', () => {
    assert.deepEqual(files.character({ images: ['3040000000_02_1', '3040000000'] }), ['npc_3040000000_02', 'npc_3040000000_02_f1', 'npc_3040000000_01', 'npc_3040000000_03']);
    assert.equal(files.character({ images: ['3040000000_04'] })[0], 'npc_3040000000_03');
    assert.equal(files.character({ images: ['3040000000'] })[0], 'npc_3040000000_03', '不知道是第几张立绘，用最新的');
    assert.deepEqual(files.character({ images: ['3040999000_01', ''] }), []);
  });

  it('实战里写着用哪个就用哪个；主角只能这样知道', () => {
    assert.equal(files.character({ images: ['3040000000_02'], looks: ['npc_3040000000_01'] })[0], 'npc_3040000000_01');
    assert.deepEqual(files.character({ images: ['310601_sw_1_01'], looks: ['kks_kn_1_01', 'kks_sw_1_01'] }), ['kks_sw_1_01']);
    assert.deepEqual(files.character({ images: ['310601_sw_1_01'], looks: ['kks_sw_0_01'] }), [], '没导入的不算');
  });

  it('普攻特效没写第几张的是最开始那张的', () => {
    const hits = createFiles(['phit_3040000000', 'phit_3040000000_f1', 'phit_3040000000_03', 'phit_3040000000_04']);
    const first = (art) => hits.hit({ images: [`3040000000_${art}`] })[0];
    assert.deepEqual(['01', '02', '03', '04', '05'].map(first), ['phit_3040000000', 'phit_3040000000', 'phit_3040000000_03', 'phit_3040000000_04', 'phit_3040000000_04']);
  });

  it('敌人和普攻打中时的特效', () => {
    assert.deepEqual(files.boss({ images: ['7300000'] }), ['enemy_7300000']);
    assert.deepEqual(files.hit({ images: ['7300000'] }), ['ehit_7300000']);
    assert.deepEqual(files.hit({ images: ['3040000000_01'], hits: ['phit_sw_0001'] }), ['phit_sw_0001', 'phit_3040000000_02']);
  });

  it('奥义：盖满画面的先用；主角的看主手武器和性别', () => {
    assert.deepEqual(files.charge({ images: ['3040000000_02'] }), ['nsp_3040000000_02_s2', 'nsp_3040000000_02', 'nsp_3040000000_02_s2_b', 'nsp_3040000000_03_s3']);
    assert.deepEqual(files.charge({ images: ['310601_sw_1_01'], looks: ['kks_sw_1_01'], weapon: '1040000000' }).slice(0, 2), ['sp_1040000000_1_s2', 'sp_1040000000_1']);
    assert.deepEqual(files.charge({ images: ['310601_sw_1_01'], looks: ['kks_sw_1_01'] }), []);
    assert.equal(files.charge({ images: ['3040000000_02'], charges: ['nsp_3040999000_01', 'nsp_3040000000_03_s3'] })[0], 'nsp_3040000000_03_s3', '知道是借别人的就用那个，没导入的不算');
  });

  it('技能、特殊技按第几个对上', () => {
    const images = ['3040000000_02'];
    assert.deepEqual([0, 1, 2].map((number) => files.skill({ images }, number)), [['ab_3040000000_01'], [], ['ab_all_3040000000_03']], '每一下一个文件的那种不用');
    assert.deepEqual([0, 1, 2].map((number) => files.special({ images: ['7300000'] }, number)), [['esp_7300000_01'], ['esp_7300000_02_all'], []]);
    assert.deepEqual(files.specials({ images: ['7300000'] }).sort(), ['esp_7300000_01', 'esp_7300000_02_all']);
  });

  it('召唤先放一段，再放打中的那段', () => {
    assert.deepEqual(files.call({ images: ['2040000000'] }), [['summon_2040000000_01_attack', 'summon_2040000000_01_damage']]);
    assert.deepEqual(files.call({ images: ['2030000000_02'] }), [['summon_2030000000']]);
  });

  it('哪些盖满画面', () => {
    const names = ['nsp_3040000000_02_s2', 'sp_1040000000_1_s3', 'ab_all_3040000000_03', 'summon_2040000000_01_attack', 'nsp_3040000000_02', 'sp_1040000000_1', 'ab_3040000000_01', 'phit_3040000000_02', 'npc_3040000000_01_s2', 'summon_2030000000'];
    assert.deepEqual(names.map(isFullScreen), [true, true, true, true, false, false, false, false, false, false]);
  });

  it('什么都没导入', () => {
    const none = createFiles([]);
    assert.equal(none.isEmpty, true);
    assert.deepEqual([none.character({ images: ['3040000000_01'] }), none.call({ images: [] })], [[], []]);
  });
});
