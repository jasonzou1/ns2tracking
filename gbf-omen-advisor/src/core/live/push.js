/**
 * 服务器推给战斗页面的消息：Boss 还剩多少、贡献排名、谁进来了、谁打完了。
 * 一条消息里可以同时有好几样。每一样叫什么名字、里面有哪些字段，是从别的开源工具的代码里知道的，
 * 所以读的时候多留个心眼：缺了什么就当没有，认不出的交给 probe.js 记下格式。
 */
import { isOn, listOf, toNumber } from '../pages/read.js';
import { readPlayer } from '../record/room.js';
import { normalizeText } from '../text.js';

/**
 * @typedef {object} BossNews
 * @property {number} pos       第几个敌人，从 0 开始
 * @property {number|null} hp
 * @property {number|null} hpMax
 * @property {object|null} condition 身上的状态，格式和战斗接口里的一样
 *
 * @typedef {object} Push
 * @property {BossNews[]} bosses
 * @property {{id: string, points: number}[]} ranking  贡献排名。游戏不一定把所有人都报出来
 * @property {import('../record/room.js').Player|null} joined
 * @property {{by: string, value: number|null, added: number|null}|null} gauge 有的副本有大家一起攒的计量
 * @property {{by: string}|null} finished
 * @property {{by: string, name: string, text: string, isStamp: boolean}|null} chat
 */

/** 认得的名字。除此之外的都算没见过。 */
export const KNOWN_NEWS = ['bossUpdate', 'mvpUpdate', 'memberJoin', 'uniqueGaugeUp', 'battleFinish', 'chatAdd', 'raidPost', 'raidGet'];

const idOf = (value) => (value === null || value === undefined ? '' : String(value));

/** `boss1_hp`、`boss2_condition` 这样的字段，编号从 1 开始。 */
const BOSS_FIELD = /^boss(\d)_(hp|hpmax|condition)$/;

/** @returns {BossNews[]} */
function readBosses(param) {
  const bosses = new Map();
  for (const [key, value] of Object.entries(param ?? {})) {
    const [, number, field] = BOSS_FIELD.exec(key) ?? [];
    if (!field) continue;
    const pos = Number(number) - 1;
    if (!bosses.has(pos)) bosses.set(pos, { pos, hp: null, hpMax: null, condition: null });
    const boss = bosses.get(pos);
    if (field === 'condition') boss.condition = value !== null && typeof value === 'object' ? value : null;
    else boss[field === 'hp' ? 'hp' : 'hpMax'] = toNumber(value);
  }
  return [...bosses.values()];
}

/** @returns {Push['ranking']} 格式不对的是空的 */
export const readRanking = (list) =>
  listOf(list).flatMap((entry) => {
    const [id, points] = [idOf(entry?.user_id), toNumber(entry?.point)];
    return id && points !== null ? [{ id, points }] : [];
  });

/** 聊天和贴图。日服和国际服的写法不一样。 */
function readChat({ chatAdd, raidPost }) {
  if (chatAdd) {
    const { isStamp, content } = chatAdd.commentData ?? {};
    return { by: idOf(chatAdd.userId), name: normalizeText(chatAdd.nickname), text: normalizeText(content), isStamp: isOn(isStamp) };
  }
  if (!raidPost) return null;
  const { is_stamp: isStamp, text } = raidPost.user_comment ?? {};
  return { by: idOf(raidPost.user_id), name: normalizeText(raidPost.user_name), text: normalizeText(text), isStamp: isOn(isStamp) };
}

/** @param {any} body 一条消息的内容 @returns {Push|null} 里面没有认得的东西时是 null */
export function readPush(body) {
  if (body === null || typeof body !== 'object') return null;
  const { bossUpdate, mvpUpdate, memberJoin, uniqueGaugeUp, battleFinish } = body;
  const player = memberJoin?.member ? readPlayer(memberJoin.member) : null;
  const push = {
    bosses: readBosses(bossUpdate?.param),
    ranking: readRanking(mvpUpdate?.mvpList ?? memberJoin?.mvpList),
    joined: player?.id ? player : null,
    gauge: uniqueGaugeUp ? { by: idOf(uniqueGaugeUp.user_id), value: toNumber(uniqueGaugeUp.param?.after_gauge), added: toNumber(uniqueGaugeUp.param?.up_value) } : null,
    finished: battleFinish ? { by: idOf(battleFinish.user_id) } : null,
    chat: readChat(body),
  };
  const isEmpty = push.bosses.length === 0 && push.ranking.length === 0 && !push.joined && !push.gauge && !push.finished && !push.chat;
  return isEmpty ? null : push;
}

/** 进战斗时的数据里如果也有排名，就先用着。不知道它放在哪个字段里，看格式认。 */
export const rankingIn = (response) =>
  Object.values(response ?? {})
    .map((value) => (Array.isArray(value) ? readRanking(value) : []))
    .find(({ length }) => length > 0) ?? [];
