import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appendLog, isLogged, sanitize } from '../src/background/event-log.js';
import { deckResponse, omen, startResponse } from './fixtures.js';

describe('诊断记录', () => {
  it('去掉账号、昵称和其他玩家的信息，保留战斗数据', () => {
    const event = {
      endpoint: 'start',
      request: { raid_id: 90001, turn: 1 },
      response: {
        ...startResponse({ special_skill_indicate: [omen(['敵に30回ダメージ'])] }),
        multi_raid_member_info: [{ nickname: '别人' }],
        scenario: [{ cmd: 'battlelog', details: '别人参战了' }, { cmd: 'attack', from: 'player', pos: 0 }],
      },
    };
    const text = JSON.stringify(sanitize(event));
    // 主角的名字就是玩家的昵称。
    for (const secret of ['90001', '12345678', 'テスト騎空士', '别人', '"name":"剣士"']) assert.ok(!text.includes(secret), secret);
    for (const kept of ['敵に30回ダメージ', '試練の竜', '五連斬', '"cmd":"attack"', '"name":"術士"']) assert.ok(text.includes(kept), kept);
  });

  it('编队页的数据只留最近一次', () => {
    const deck = { endpoint: 'deck', response: deckResponse() };
    const attack = { endpoint: 'normal_attack_result', response: {} };
    const log = [deck, attack, deck].reduce((lines, event, i) => appendLog(lines, event, i + 1), []);
    assert.deepEqual(log.map((line) => JSON.parse(line)).map(({ at, endpoint }) => [at, endpoint]), [[2, 'normal_attack_result'], [3, 'deck']]);
  });

  it('只记战斗和编队页的，地址和掉落不记', () => {
    for (const endpoint of ['start', 'ability_result', 'guard_setting', 'deck', 'result']) assert.ok(isLogged(endpoint), endpoint);
    for (const endpoint of ['mypage', 'gachaResult', 'artifacts', 'profile', 'get_select_if']) assert.ok(!isLogged(endpoint), endpoint);
    const [line] = appendLog([], { endpoint: 'result', path: '/resultmulti/content/index/90001', request: null, response: { option: { result_data: { rewards: {} } } } }, 1);
    assert.deepEqual(JSON.parse(line), { at: 1, endpoint: 'result' });
  });

  it('超出容量时丢掉最早的记录', () => {
    const big = { endpoint: 'x', response: { text: 'あ'.repeat(1_200_000) } };
    let log = [];
    for (let at = 1; at <= 4; at += 1) log = appendLog(log, big, at);
    assert.deepEqual(log.map((line) => JSON.parse(line).at), [3, 4]);
  });
});
