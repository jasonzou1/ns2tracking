/** 一样东西该用哪张图，和在导入过的图片里怎么找。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createImageIndex, SQUARE, TALL } from '../src/core/cache/image-index.js';
import { bossPicture, characterPicture, iconPicture, itemPicture, jobPicture, personOf, skillPicture, statusPicture, summonPicture, weaponPicture } from '../src/core/pictures.js';

describe('该用哪张图', () => {
  it('角色先用现在的立绘，再用编号；主角的图另算一种', () => {
    assert.deepEqual(characterPicture({ id: '3040036000', image: '3040036000_03' }), { kind: 'npc', names: ['3040036000_03', '3040036000'] });
    assert.deepEqual(characterPicture({ id: '3040036000', image: 'skin/3710178000_01_s1' }).names, ['3710178000_01_s1', '3040036000'], '皮肤');
    const leader = { index: 0, name: '主角', pid: '', image: '100401_sw_0_01' };
    assert.deepEqual(personOf(leader), { name: '主角', picture: { kind: 'leader', names: ['100401_sw_0_01'] } });
    assert.equal(personOf({ ...leader, index: 2 }).picture.kind, 'npc');
  });

  it('一个编号都没有时是 null', () => {
    assert.deepEqual([characterPicture({}), weaponPicture({ id: '' }), summonPicture({ id: undefined }), skillPicture(undefined), jobPicture(null)], [null, null, null, null, null]);
    assert.deepEqual([iconPicture('total', ''), itemPicture(undefined), itemPicture('别的/1')], [null, null, null]);
  });

  it('敌人没有立绘时用副本列表里的图', () => {
    assert.deepEqual(bossPicture({ images: ['7300553'], questId: '305191' }), { kind: 'enemy', names: ['7300553'], or: { kind: 'quest', names: ['305191'] } });
    assert.deepEqual(bossPicture({ questId: '305191' }), { kind: 'quest', names: ['305191'] });
    assert.equal(bossPicture({ images: [] }), null);
  });

  it('状态的编号去掉横线、层数也认', () => {
    assert.deepEqual(statusPicture('1001').names, ['1001']);
    assert.deepEqual(statusPicture('6107_2').names, ['6107_2', '6107']);
    assert.deepEqual(statusPicture('9999-11_3').names, ['9999-11_3', '999911_3', '9999']);
  });

  it('写着文件名的去掉位置和扩展名；道具的编号连着种类', () => {
    assert.deepEqual(iconPicture('total', '04_icon_ws_skill_damage_cap.png'), { kind: 'total', names: ['04_icon_ws_skill_damage_cap'] });
    assert.deepEqual(iconPicture('skill', 'ui/icon/skill/skill_atk_6_3.png').names, ['skill_atk_6_3']);
    assert.deepEqual(itemPicture('item/article/215'), { kind: 'item', names: ['article/215'] });
    assert.deepEqual(itemPicture('weapon/1040019000'), { kind: 'weapon', names: ['1040019000'] });
  });
});

describe('在导入过的图片里找', () => {
  const index = createImageIndex(['npc/raid_normal/3040036000_02', 'npc/s/3040036000_01', 'weapon/m/1040019000', 'weapon/ls/1040019000', 'status/x64/1001', 'status/x64/6107', 'item/s/article/215', 'item/s/evolution/215', 'quest/lobby/305191']);

  it('角色没有想要的立绘时，用同一个人的别的立绘', () => {
    assert.equal(index.pick({ kind: 'npc', names: ['3040036000_01'] }, SQUARE), 'npc/s/3040036000_01');
    assert.equal(index.pick({ kind: 'npc', names: ['3040036000_02'] }, SQUARE), 'npc/raid_normal/3040036000_02', '立绘对得上比尺寸重要');
    assert.equal(index.pick({ kind: 'npc', names: ['3710178000_01_s1', '3040036000'] }, SQUARE), 'npc/s/3040036000_01', '没有皮肤的图就用本人的');
    assert.equal(index.pick({ kind: 'npc', names: ['3040999000'] }), null);
  });

  it('同一张图有几种尺寸时用想要的那种', () => {
    const picture = { kind: 'weapon', names: ['1040019000'] };
    assert.deepEqual([index.pick(picture, TALL), index.pick(picture)], ['weapon/ls/1040019000', 'weapon/m/1040019000']);
  });

  it('状态、道具要一模一样，不拿相近的编号代替', () => {
    assert.equal(index.pick(statusPicture('1001')), 'status/x64/1001');
    assert.equal(index.pick(statusPicture('6107_2')), 'status/x64/6107', '没有这一级的，用不分级的');
    assert.equal(createImageIndex(['status/x64/6107_3']).pick(statusPicture('6107_2')), null, '不拿第 3 级的当第 2 级');
    assert.equal(index.pick(itemPicture('item/evolution/215')), 'item/s/evolution/215');
    assert.equal(index.pick(itemPicture('item/lottery/215')), null);
  });

  it('找不到时换成另一张', () => {
    assert.equal(index.pick(bossPicture({ images: ['7300553'], questId: '305191' })), 'quest/lobby/305191');
    assert.equal(index.pick(bossPicture({ images: ['7300553'], questId: '300001' })), null);
  });

  it('一张都没有', () => {
    const empty = createImageIndex();
    assert.equal(empty.isEmpty, true);
    empty.add('npc/s/3040036000_01');
    assert.equal(empty.isEmpty, false);
    empty.remove('npc/s/3040036000_01');
    assert.equal(empty.isEmpty, true);
  });
});
