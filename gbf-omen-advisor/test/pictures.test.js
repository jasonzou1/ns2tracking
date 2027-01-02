/** 一样东西该用哪张图，和在导入过的图片里怎么找。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createImageIndex, pickFrom, SQUARE, TALL } from '../src/core/cache/image-index.js';
import { imageKeyOf, pathOf } from '../src/core/cache/image-key.js';
import { keysOnServer, withServer } from '../src/core/cache/on-server.js';
import { bossPicture, characterPicture, iconPicture, itemPicture, jobPicture, personOf, skillPicture, statusPicture, summonPicture, weaponPicture } from '../src/core/pictures.js';

describe('该用哪张图', () => {
  it('角色先用现在的立绘，再用编号；主角的图另算一种', () => {
    assert.deepEqual(characterPicture({ id: '3040036000', image: '3040036000_03' }), { kind: 'npc', names: ['3040036000_03', '3040036000'] });
    assert.deepEqual(characterPicture({ id: '3040036000', image: 'skin/3710178000_01_s1' }).names, ['skin/3710178000_01_s1', '3040036000'], '皮肤');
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
    assert.deepEqual(statusPicture('9999-11_3').names, ['999911_3', '9999']);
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

  const pick = (picture, sizes) => pickFrom(index, picture, sizes);

  it('角色没有想要的立绘时，用同一个人的别的立绘', () => {
    assert.equal(pick({ kind: 'npc', names: ['3040036000_01'] }, SQUARE), 'npc/s/3040036000_01');
    assert.equal(pick({ kind: 'npc', names: ['3040036000_02'] }, SQUARE), 'npc/raid_normal/3040036000_02', '立绘对得上比尺寸重要');
    assert.equal(pick({ kind: 'npc', names: ['skin/3710178000_01_s1', '3040036000'] }, SQUARE), 'npc/s/3040036000_01', '没有皮肤的图就用本人的');
    assert.equal(pickFrom(createImageIndex(['npc/s/3710178000_01_s1']), { kind: 'npc', names: ['skin/3710178000_01_s1'] }), 'npc/s/3710178000_01_s1', '存图的编号里没有 skin 那一层');
    assert.equal(pick({ kind: 'npc', names: ['3040999000'] }), null);
  });

  it('同一张图有几种尺寸时用想要的那种', () => {
    const picture = { kind: 'weapon', names: ['1040019000'] };
    assert.deepEqual([pick(picture, TALL), pick(picture)], ['weapon/ls/1040019000', 'weapon/m/1040019000']);
  });

  it('状态、道具要一模一样，不拿相近的编号代替', () => {
    assert.equal(pick(statusPicture('1001')), 'status/x64/1001');
    assert.equal(pick(statusPicture('6107_2')), 'status/x64/6107', '没有这一级的，用不分级的');
    assert.equal(pickFrom(createImageIndex(['status/x64/6107_3']), statusPicture('6107_2')), null, '不拿第 3 级的当第 2 级');
    assert.equal(pick(itemPicture('item/evolution/215')), 'item/s/evolution/215');
    assert.equal(pick(itemPicture('item/lottery/215')), null);
  });

  it('找不到时换成另一张', () => {
    assert.equal(pick(bossPicture({ images: ['7300553'], questId: '305191' })), 'quest/lobby/305191');
    assert.equal(pick(bossPicture({ images: ['7300553'], questId: '300001' })), null);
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

describe('本机没有的图，在服务器上是哪一张', () => {
  const ask = (index, missing = new Set()) => (picture, sizes) => pickFrom(withServer(index, missing), picture, sizes);
  const pathFor = (picture, sizes) => pathOf(ask(createImageIndex())(picture, sizes));

  it('每种图都能说出位置，而且认得回来', () => {
    const paths = [
      [pathFor(characterPicture({ id: '3040036000', image: '3040036000_02' }), SQUARE), 'assets/npc/s/3040036000_02.jpg'],
      [pathFor(characterPicture({ image: '310601_sw_1_01' }, true), SQUARE), 'assets/leader/s/310601_sw_1_01.jpg'],
      [pathFor(weaponPicture({ id: '1040019000' }), TALL), 'assets/weapon/ls/1040019000.jpg'],
      [pathFor(summonPicture({ id: '2040003000' })), 'assets/summon/m/2040003000.jpg'],
      [pathFor(summonPicture({ id: '2040003000' }), ['qm']), 'assets/summon/qm/2040003000.png'],
      [pathFor(bossPicture({ images: ['7300553'] }), SQUARE), 'assets/enemy/s/7300553.png'],
      [pathFor(bossPicture({ questId: '305191' }), SQUARE), 'quest/assets/lobby/305191.png'],
      [pathFor(skillPicture('2516_3'), SQUARE), 'ui/icon/ability/m/2516_3.png'],
      [pathFor(statusPicture('9999-11_3')), 'ui/icon/status/x64/status_999911_3.png'],
      [pathFor(jobPicture('310601')), 'ui/icon/job/310601.png'],
      [pathFor(itemPicture('item/article/215')), 'assets/item/article/s/215.jpg'],
      [pathFor(iconPicture('total', '04_icon_ws_skill_damage_cap.png')), 'ui/icon/weapon_skill_label/04_icon_ws_skill_damage_cap.png'],
      [pathFor(iconPicture('skill', 'skill_atk_6_3')), 'ui/icon/skill/skill_atk_6_3.png'],
      [pathFor(iconPicture('augment', 'ex_skill_atk')), 'ui/icon/augment_skill/ex_skill_atk.png'],
      [pathFor(iconPicture('bonus', '1')), 'ui/icon/bonus/1.png'],
      [pathFor(iconPicture('artifact', '301010101')), 'assets/artifact/s/301010101.jpg'],
      [pathOf('background//event_82'), 'raid/bg/event_82.jpg'],
    ];
    for (const [path, expected] of paths) {
      assert.equal(path, expected);
      assert.equal(pathOf(imageKeyOf(`assets/img/sp/${path}`).key), path);
    }
    assert.equal(pathFor(characterPicture({ image: 'skin/3710178000_01_s1' }), SQUARE), 'assets/npc/s/skin/3710178000_01_s1.jpg', '皮肤多一层文件夹');
    assert.equal(pathOf('custom//自己的图'), null);
  });

  it('本机有的不去要；有的只是别的立绘时，先要想要的那张', () => {
    const index = createImageIndex(['npc/raid_normal/3040036000_02', 'quest/lobby/305191', 'status/x64/1001']);
    const pick = ask(index);
    assert.equal(pick(characterPicture({ image: '3040036000_02' }), SQUARE), 'npc/raid_normal/3040036000_02', '尺寸不一样也算有');
    assert.equal(pick(characterPicture({ id: '3040036000' }), SQUARE), 'npc/raid_normal/3040036000_02', '不知道是哪张立绘，有一张就行');
    assert.equal(pick(characterPicture({ id: '3040036000', image: '3040036000_03' }), SQUARE), 'npc/s/3040036000_03');
    assert.equal(pick(statusPicture('1001')), 'status/x64/1001');
    assert.equal(pick(bossPicture({ images: ['7300553'], questId: '305191' }), SQUARE), 'enemy/s/7300553');
  });

  it('要不到的换一张，最后才用别的立绘代替', () => {
    const index = createImageIndex(['npc/s/3040036000_01', 'quest/lobby/305191']);
    const missing = new Set();
    const pick = ask(index, missing);
    const tried = [];
    for (let key = pick(characterPicture({ image: '3040036000_03' }), SQUARE); !index.has(key); key = pick(characterPicture({ image: '3040036000_03' }), SQUARE)) missing.add(tried[tried.push(key) - 1]);
    assert.deepEqual(tried, ['npc/s/3040036000_03', 'npc/raid_normal/3040036000_03'], '最多试两种尺寸');
    missing.add('enemy/s/7300553').add('enemy/m/7300553');
    assert.equal(pick(bossPicture({ images: ['7300553'], questId: '305191' }), SQUARE), 'quest/lobby/305191');
    missing.add('status/x64/6107_2');
    assert.equal(pick(statusPicture('6107_2')), 'status/x64/6107');
    assert.equal(ask(createImageIndex(), new Set(['status/x64/6107', 'status/x64/6107_2']))(statusPicture('6107_2')), null);
  });

  it('只有编号时要第一张立绘；队员的编号不拿去要主角的图', () => {
    assert.deepEqual(keysOnServer('npc', '3040036000', SQUARE), ['npc/s/3040036000_01', 'npc/raid_normal/3040036000_01']);
    assert.deepEqual(keysOnServer('leader', '310601', SQUARE), ['leader/s/310601_01', 'leader/raid_normal/310601_01']);
    assert.deepEqual([keysOnServer('npc', '310601_sw_1_01'), keysOnServer('leader', '3040036000_01')], [[], []]);
  });

  it('奇怪的编号拼不进地址，动作图和自己的图不去要', () => {
    for (const name of ['../../x', '3040036000_01?a=1', '3040036000_01#', '//example.com/a', '304 0', '', '图', '9999-11']) assert.deepEqual(keysOnServer('status', name), [], name);
    assert.deepEqual([keysOnServer('sheet', '7300553'), keysOnServer('custom', 'a'), keysOnServer('constructor', 'a')], [[], [], []]);
  });
});
