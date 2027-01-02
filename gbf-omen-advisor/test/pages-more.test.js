/** 抽卡、接战、友招、肉鸽。 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dungeon, stepsFrom, viewDungeon } from '../src/core/pages/dungeon.js';
import { canSimulate, chanceOf, countPrizes, gacha, prizePicture, simulate, sumRecords } from '../src/core/pages/gacha.js';
import { supportsAsText, viewSupports } from '../src/core/pages/profile.js';
import { describeOutlook, viewWar } from '../src/core/pages/war.js';
import { browse, contentPage, DAY, gachaList, missingIn, NOON } from './page-fixtures.js';

/* ---------- 抽卡 ---------- */

const RATES = [
  { rarity: 2, category: 0, item: [{ reward_id: 1, name: 'R 剣', drop_rate: '82' }] },
  { rarity: 3, category: 2, item: [{ reward_id: 2, name: 'SR 石', drop_rate: '15' }] },
  { rarity: 4, category: 0, item: [{ reward_id: 1040000001, name: '剣', drop_rate: '2.4', character_name: '剣士' }, { reward_id: 1040000002, name: '弓', drop_rate: '0.3', incidence: 'UP' }] },
  { rarity: 4, category: 2, item: [{ reward_id: 2040000001, name: '石', drop_rate: '0.3' }] },
];
const ratesPage = (part, appear = RATES, id = 900001) => ({ endpoint: 'gachaRates', path: `/gacha/provision_ratio/legend/${id}/${part}`, response: { appear } });
/** 十连的最后一抽没有 R。 */
const GUARANTEED = [{ rarity: 3, category: 0, item: [{ reward_id: 3, name: 'SR 剣', drop_rate: '97' }] }, ...RATES.slice(2)];

describe('抽卡的概率和模拟', () => {
  const { gacha: state } = browse([{ endpoint: 'gachaList', response: gachaList() }, ratesPage(1), ratesPage(2, GUARANTEED)]);
  const { rates } = state;

  it('R 和 SR 只要合计，SSR 一个个记，概率 UP 的在前', () => {
    assert.deepEqual([state.pool.id, state.pool.start, state.pool.end], ['900001', '12/31 19:00', '1/3 18:59']);
    assert.deepEqual([rates[1].r, rates[1].sr, rates[2].r].map((rate) => Math.round(rate * 100)), [82, 15, 0]);
    assert.deepEqual(rates[1].ssr.map(({ id, name, kind, character, isPickup }) => [id, name, kind, character, isPickup]), [
      ['1040000002', '弓', 'weapon', '', true],
      ['1040000001', '剣', 'weapon', '剣士', false],
      ['2040000001', '石', 'summon', '', false],
    ]);
    assert.deepEqual(rates[1].ssr.slice(1).map(prizePicture), [{ kind: 'weapon', names: ['1040000001'] }, { kind: 'summon', names: ['2040000001'] }]);
  });

  it('换了卡池，旧的概率不再用；两种概率是同一个卡池才能模拟', () => {
    assert.equal(canSimulate(state), true);
    const { gacha: other } = browse([ratesPage(1, RATES, 900009)], { from: { gacha: state } });
    assert.deepEqual([Object.keys(other.rates), canSimulate(other)], [['1'], false]);
    assert.deepEqual(missingIn(browse([ratesPage(1, [])])).gachaRates, ['抽卡的概率']);
  });

  it('按概率抽，十连的最后一抽不会出 R', () => {
    // 每次都抽到最常见的。
    const common = simulate(rates, 1, null, () => 0.999);
    assert.deepEqual([common.draws, common.last.r, common.last.sr, common.ssr.length], [10, 9, 1, 0]);
    // 每次都抽到最前面的 SSR。
    const lucky = simulate(rates, 2, common, () => 0);
    assert.deepEqual([lucky.draws, lucky.ssr.length, lucky.last.ssr.length], [30, 20, 10]);
    assert.deepEqual(countPrizes(lucky.ssr).map(({ name, count }) => [name, count]), [['弓', 20]]);
  });

  it('长期来看和写明的概率一样', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    const { draws, ssr } = simulate(rates, 20_000, null, random);
    assert.ok(Math.abs(ssr.length / draws - 0.03) < 0.001, `${ssr.length / draws}`);
  });

  it('抽若干次至少出一个的机会', () => {
    assert.equal(chanceOf(rates, '1040000002', 0), 0);
    assert.ok(Math.abs(chanceOf(rates, '1040000002', 1) - 0.003) < 1e-12);
    assert.ok(Math.abs(chanceOf(rates, '1040000002', 300) - (1 - 0.997 ** 300)) < 1e-12);
    assert.equal(chanceOf(rates, '没有的', 300), 0);
  });
});

describe('抽到过什么', () => {
  const prize = (id, rarity, more = {}) => ({ reward_id: id, reward_name: `奖 ${id}`, reward_type: 'weapon', reward_rare_val: String(rarity), is_new: false, ...more });
  const result = (used, list, key = 'abc') => ({ endpoint: 'gachaResult', path: '/gacha/result//legend/1', response: { random_key: key, ceiling: { start: '12/31', end: '1/3', use_count: String(used) }, result: list } });

  it('同一个卡池合在一起，重新打开结果页不重复算', () => {
    const { gacha: state } = browse([result(10, [prize(1, 4, { is_new: true }), prize(2, 3)]), result(10, [prize(1, 4), prize(2, 3)]), result(20, [prize(3, 2)]), result(1, [prize(4, 4, { reward_type: 'summon' })], 'xyz')]);
    assert.deepEqual(state.records.map(({ key, draws, ssr }) => [key, draws, ssr.length]), [['xyz', 1, 1], ['abc', 3, 1]]);
    assert.deepEqual(state.records[1].ssr, [{ id: '1', name: '奖 1', kind: 'weapon', isNew: true }]);
    assert.deepEqual(sumRecords(state.records), { draws: 4, ssr: 2, rate: 0.5 });
    assert.equal(sumRecords([]).rate, null);
    assert.equal(gacha.actions.removeRecord(state, 'xyz').records.length, 1);
  });
});

/* ---------- 接战 ---------- */

describe('接战', () => {
  const HOUR = DAY / 24;
  const MINUTE = HOUR / 60;
  /** NOON 是日本时间 12 点，开打 5 小时了。 */
  const visit = (own, rival, now = NOON, number = '080') => ({
    now,
    endpoint: 'eventTop',
    path: `/teamraid${number}/top/content/index`,
    response: contentPage(`<div class="prt-battle-show"><span class="txt-guild-name">我们团</span><span class="txt-rival-name">对面团</span><span class="txt-guild-point">${own}</span><span class="txt-rival-point">${rival}</span></div>
      <div id="cnt-guild-record"><div class="prt-record-list win"><span class="txt-battle-date">1日目</span><span class="txt-rival-name">以前的对手</span><span class="txt-guild-point">1,000</span><span class="txt-rival-point">900</span><span class="txt-user-point">50</span></div></div>`, { mission_beginner_list: [{}] }),
  });
  const viewAfter = (...visits) => viewWar(browse(visits).war);

  it('从 7 点的零分开始算速度，至少隔 5 分钟的才比', () => {
    const { own, rival, number, speed, outlook, past } = viewAfter(visit('500,000,000', '1,000,000,000'));
    assert.deepEqual([own, rival, number], ['我们团', '对面团', 80]);
    assert.deepEqual(speed, { own: 100_000_000, rival: 200_000_000 });
    assert.deepEqual([outlook.lead, outlook.now, outlook.crossesAt], [-500_000_000, 'behind', null]);
    // 还有 12 小时。
    assert.deepEqual(outlook.final, { own: 1_700_000_000, rival: 3_400_000_000 });
    assert.deepEqual(past, [{ date: '1日目', rival: '以前的对手', own: 1000, rivalScore: 900, mine: '50', isWin: true }]);
    const soon = viewAfter(visit('500,000,000', '1,000,000,000'), visit('600,000,000', '1,000,000,000', NOON + 2 * MINUTE));
    // 和 2 分钟前比太近，往前找到零分那条。
    assert.ok(Math.abs(soon.speed.own - 600_000_000 / (5 + 2 / 60)) < 1);
  });

  it('落后但是更快时，算出什么时候追上；来不及的不写', () => {
    const start = visit('100,000,000', '200,000,000');
    const { outlook } = viewAfter(start, visit('200,000,000', '250,000,000', NOON + HOUR));
    // 差 5000 万，每小时追 5000 万。
    assert.equal(outlook.crossesAt, NOON + 2 * HOUR);
    assert.equal(viewAfter(start, visit('110,000,000', '201,000,000', NOON + HOUR)).outlook.crossesAt, NOON + HOUR + (91 / 9) * HOUR);
    assert.equal(viewAfter(start, visit('102,000,000', '201,000,000', NOON + HOUR)).outlook.crossesAt, null);
    assert.equal(viewAfter(start, visit('300,000,000', '300,000,000', NOON + HOUR)).outlook.now, 'even');
  });

  it('一句话说清楚形势', () => {
    const start = visit('100,000,000', '200,000,000');
    const says = (own, rival, now = NOON + HOUR) => {
      const { tone, text, advice } = describeOutlook(viewAfter(start, visit(own, rival, NOON + HOUR)), now);
      return [tone, text, advice];
    };
    assert.deepEqual(says('200,000,000', '250,000,000'), ['good', '落后 5000 万', '我方更快，照现在的速度约 1 小时后追上。']);
    assert.deepEqual(says('300,000,000', '250,000,000'), ['good', '领先 5000 万', '照现在的速度能保持到结束。']);
    assert.deepEqual(says('330,000,000', '320,000,000')[0], 'good');
    assert.deepEqual(says('100,000,000', '300,000,000'), ['bad', '落后 2 亿', '照现在的速度追不上。要在结束前追平，每小时得打 1.18 亿。']);
    assert.deepEqual(says('300,000,000', '300,000,000'), ['warn', '打平', '我方更快。']);
    // 领先，但是对方更快。
    const behind = describeOutlook(viewAfter(visit('200,000,000', '100,000,000'), visit('210,000,000', '200,000,000', NOON + HOUR)), NOON + HOUR);
    assert.deepEqual([behind.tone, behind.text, behind.advice], ['warn', '领先 1000 万', '对方更快，照现在的速度约 7 分后被追上。']);
    // 结束以后，还有只看过一次的时候。
    assert.deepEqual(says('300,000,000', '250,000,000', NOON + 13 * HOUR).slice(0, 2), ['', '最后看到的时候领先 5000 万']);
    assert.equal(describeOutlook(viewWar(browse([]).war), NOON), null);
    assert.match(describeOutlook(viewAfter(visit('1,000', '900', NOON - 5 * HOUR + MINUTE)), NOON).advice, /再打开一次/);
  });

  it('连着刷新时只留最新的一条；第二天、下一回都重新开始', () => {
    const times = [0, 20_000, 40_000, 50_000].map((passed) => visit('100', '100', NOON + passed));
    assert.equal(browse(times).war.scores.length, 3);
    assert.equal(browse(times).war.scores.at(-1).at, NOON + 50_000);
    const next = browse([...times, visit('1', '2', NOON + DAY)]).war;
    assert.deepEqual([next.day, next.scores.length, next.past.length], ['2026-01-03', 2, 1]);
    const later = browse([visit('1', '2'), { ...visit('1', '2', NOON, '081'), response: contentPage('<div>没有接战</div>', {}) }]).war;
    assert.deepEqual([later.number, later.scores, viewWar(later).outlook], [81, [], null]);
  });

  it('个人和骑空团的排名', () => {
    const ranking = (kind) => ({ endpoint: 'eventRanking', path: `/teamraid080/ranking/content/${kind}/1`, response: contentPage(`<div class="prt-my-ranking"><div class="ico-rank-digits">12,345位</div><span class="txt-name">名字</span>
      <div class="prt-point battle"><div class="txt-total">討伐数</div><div class="txt-total-record">1,234</div></div><div class="prt-point"><div class="txt-total">貢献度</div><div class="txt-total-record">5億</div></div></div>`) });
    const { war } = browse([visit('1', '2'), ranking('user')]);
    assert.deepEqual(war.ranking, { user: { rank: '12,345位', name: '名字', lines: [['討伐数', '1,234'], ['貢献度', '5億']] }, guild: null });
    assert.equal(war.scores.length, 2);
    assert.equal(browse([ranking('totalguild')]).war.ranking.guild.rank, '12,345位');
  });
});

/* ---------- 友招 ---------- */

describe('自己的资料页', () => {
  const summon = (slot, name) => `<div id="js-fix-summon${slot}" data-image-id="2040000001"></div><div id="js-fix-summon${slot}-name">${name}</div><div id="js-fix-summon${slot}-info" class="prt bless-rank2-style"></div>`;
  const page = { endpoint: 'profile', path: '/profile/content/index/12345', response: contentPage(`<img class="img-pc" data-image-name="100401"><span class="txt-user-name">我</span>${summon('00', 'Lv250 自由石')}${summon('10', 'Lv200 火石')}${summon('13', 'Lv100 火石二')}<div id="js-fix-summon20" data-image-id="empty"></div>`) };

  it('友招按属性分排，没放的不列', () => {
    const { profile } = browse([page]);
    assert.deepEqual([profile.id, profile.name, profile.image], ['12345', '我', '100401']);
    assert.deepEqual(profile.supports[1], { row: 1, column: 0, name: 'Lv200 火石', image: '2040000001', rank: 'rank2' });
    const rows = viewSupports(profile);
    assert.deepEqual(rows.map(({ label, items }) => [label, items.length]), [['自由', 1], ['火', 2]]);
    assert.deepEqual(rows[0].items[0].picture, { kind: 'summon', names: ['2040000001'] });
    assert.equal(supportsAsText(profile), '自由：Lv250 自由石\n火：Lv200 火石、Lv100 火石二');
  });

  // 照一位玩家的诊断文件里的结构写的：友招在模板里，自由四格，每种属性两格，空着的没有编号。
  it('友招整块写在模板里的也认得', () => {
    const slot = (place, name, rank) =>
      `<div id="js-fix-summon${place}" class="btn-fix-image" data-location-href="summon/${place}" data-setid="1" data-masterid="2040000001" data-quality="99" data-image-id="2040000001_02"><img class="img-fix-summon" src="x.jpg" /></div><div class="prt-fix-spec"><div id="js-fix-summon${place}-name" class="prt-fix-name">${name}</div><div id="js-fix-summon${place}-info" class="prt-fix-info bless-${rank}-style">说明<br>两行</div></div>`;
    const empty = '<div class="btn-fix-image" data-location-href="summon/list"></div><div class="prt-fix-info"></div>';
    const template = `<script type="text/template" id="tpl-summon"><div class="prt-fix-support-wrap <%=obj.summon_list.shift().viewClassName%>"><div class="prt-fix-support">${slot('00', 'Lv250 自由石', 'rank1')}${slot('03', 'Lv200 自由石四', 'rank2')}</div></div><div class="prt-fix-support-wrap <%=obj.summon_list.shift().viewClassName%>">${slot('10', 'Lv200 火石', 'rank4')}${empty}</div><div>${slot('61', 'Lv250 暗石', 'rank3')}</div></script>`;
    const { profile, pageReports } = browse([{ ...page, response: contentPage(`<img class="img-pc" data-image-name="100401"><span class="txt-user-name">我</span><div id="prt-support-summon-list"></div>${template}`) }]);
    assert.deepEqual(profile.supports, [
      { row: 0, column: 0, name: 'Lv250 自由石', image: '2040000001_02', rank: 'rank1' },
      { row: 0, column: 3, name: 'Lv200 自由石四', image: '2040000001_02', rank: 'rank2' },
      { row: 1, column: 0, name: 'Lv200 火石', image: '2040000001_02', rank: 'rank4' },
      { row: 6, column: 1, name: 'Lv250 暗石', image: '2040000001_02', rank: 'rank3' },
    ]);
    assert.deepEqual(viewSupports(profile)[0].items[0].picture, { kind: 'summon', names: ['2040000001_02'] });
    assert.ok(!pageReports.profile.missing.includes('友招'));
  });

  it('一个都没放和读不出来分得开', () => {
    const open = (html) => browse([{ ...page, response: contentPage(`<span class="txt-user-name">我</span>${html}`) }]);
    const missesSupports = (data) => (missingIn(data).profile ?? []).includes('友招');
    const empty = open('<script type="text/template" id="tpl-summon"><div class="btn-fix-image" data-location-href="summon/list"></div></script>');
    assert.deepEqual([empty.profile.supports, missesSupports(empty)], [[], false]);
    const strange = open('<script type="text/template" id="tpl-summon"><div class="lis-summon"></div></script>');
    assert.deepEqual([strange.profile.supports, viewSupports(strange.profile), missesSupports(strange)], [null, [], true]);
  });

  it('友招另外加载的，只看自己的', () => {
    const shell = { ...page, response: contentPage('<span class="txt-user-name">我</span><script type="text/template" id="tpl-summon"><div class="lis-summon"><%= name %></div></script>') };
    const list = (path, name) => ({ endpoint: 'supportSummons', path, response: contentPage(summon('00', name)) });
    const data = browse([shell, list('/profile/summon_list/99999', '别人的石头'), list('/profile/summon_list/12345/1', 'Lv250 自由石')]);
    assert.deepEqual(data.profile.supports.map(({ name }) => name), ['Lv250 自由石']);
    assert.deepEqual(data.pageReports.profile.shape.templates['#tpl-summon'], ['div.lis-summon', '<%name%>']);
  });
});

/* ---------- 肉鸽 ---------- */

describe('肉鸽', () => {
  const at = (name, more = {}) => ({ endpoint: 'dungeon', path: `/rest/arcarum3/dungeon/${name}`, ...more });
  const steps = (...list) => ({ action_scenario_list: list });
  const node = (id, type, next, incident = null) => ({ node_id: id, node_type: type, position_x: id * 100, position_y: 50, adjacent_node_ids: next, special_incident_id: incident });
  /** 1 - 2 - 3 - 4，1 - 5 */
  const MAP = { endpoint: 'dungeon', path: '/arcarum3/dungeon/content/index', response: { option: { dungeon: { current_node_id: 1, node_list: [node(1, 0, [2, 5]), node(2, 2, [1, 3]), node(3, 8, [2, 4]), node(4, 1, [3]), node(5, 10, [1], 13)] } } } };
  const book = (id, name, rarity = 1, num = undefined) => ({ status_id: id, name, rarity, num });
  const after = (...events) => browse([MAP, ...events]).dungeon;
  const typeOf = (state, id) => state.nodes.find((item) => item.id === id).type;

  it('地图：每种格子还有几个，最近的要走几步', () => {
    const view = viewDungeon(after());
    assert.deepEqual(view.kinds, [
      { label: 'Boss', type: 1, count: 1, nearest: 3 },
      { label: '战斗', type: 2, count: 1, nearest: 1 },
      { label: '商店', type: 8, count: 1, nearest: 2 },
      { label: '铁匠铺', type: 10, count: 1, nearest: 1 },
    ]);
    assert.deepEqual(view.nodes.filter(({ isCurrent }) => isCurrent).map(({ id, label }) => [id, label]), [[1, '已经走完']]);
    assert.deepEqual([...stepsFrom(after().nodes, 99)], []);
    assert.equal(viewDungeon(dungeon.initial), null);
  });

  it('走路、传送、走完的格子、新出现的特殊事件', () => {
    const party = [{ attribute: 1, image_id: 'x', max_hp: 100, hp: '40' }];
    const moved = after(at('move_node', { response: { after_current_node_id: 2, ...steps({ action_type: 1, after_party_status: party }) } }));
    assert.deepEqual([moved.current, moved.party], [2, [{ element: '火', image: 'x', hp: 40, hpMax: 100 }]]);
    const faces = viewDungeon({ ...moved, party: [{ image: '100401_sw_0_01' }, { image: '3040036000_01' }] }).party.map(({ picture }) => picture);
    assert.deepEqual(faces, [{ kind: 'leader', names: ['100401_sw_0_01'] }, { kind: 'npc', names: ['3040036000_01'] }], '第一个是主角');
    const warped = after(at('proceed_node_event', { response: steps({ action_type: 5, warp_node_id: 4, delete_node_ids: [1, 2] }) }));
    assert.deepEqual([warped.current, typeOf(warped, 2)], [4, 0]);
    const done = browse([at('finish_node_event', { response: { is_delete_node: true, special_incident_appearance_info: [{ appearance_list: [{ node_id: 3, special_incident_id: 1 }] }] } })], { from: { dungeon: moved } }).dungeon;
    assert.deepEqual([typeOf(done, 2), typeOf(done, 3)], [0, 10]);
    assert.ok(viewDungeon(done).kinds.some(({ label }) => label === '邪教主'));
    assert.equal(typeOf(after(at('incident_choose', { response: steps({ action_type: 7, delete_node_ids: [5] }) })), 5), 0);
  });

  it('导本：拿到、选择、失去、在商店买；选的时候返回里写了获得就不重复加', () => {
    const offer = { action_type: 401, status_list: [book(31, '弱点@@攻撃', 3), book(24, '加護', 2)] };
    const picked = at('proceed_node_event_spacebook_status_add', { request: { status_ids: [31] }, response: steps() });
    const books = (...events) => viewDungeon(after(...events)).books.map(({ name, count }) => [name, count]);
    assert.deepEqual(books(at('proceed_node_event', { response: steps(offer) }), picked), [['弱点攻撃', 1]]);
    assert.deepEqual(books({ ...picked, response: steps({ action_type: 400, status_list: [book(31, '弱点攻撃', 3)] }) }), [['弱点攻撃', 1]]);
    assert.deepEqual(books(picked, at('proceed_node_event_spacebook_status_remove', { response: steps({ action_type: 402, status_list: [{ status_id: 31 }] }) })), []);
    const shop = at('dungeon_shop_lineup/1', { response: { item_list: [{ lineup_id: 7, status_id: 24, comment: '加護', price: '300', can_purchase: true }, { lineup_id: 8, item_comment: '回復', price: 50, can_purchase: false }] } });
    const bought = after(shop, at('purchase_dungeon_shop_item', { request: { lineup_id: 7 } }));
    assert.deepEqual([bought.books, bought.shop.map(({ isSold }) => isSold)], [{ 24: 1 }, [true, true]]);
  });

  it('清单以游戏里的为准；关键的导本单独列；打赢也会拿到', () => {
    const list = at('spacebook_status_list', { response: { status_list: [book(24, '加護', 2, 2), book(900, '呪い', 99, 1), book(31, '弱点', 3, 1)] } });
    const win = { endpoint: 'result', path: '/resultmulti/content/index/1', response: { option: { result_data: { arcarum3: { reward_list: [{ reward_type: 4, detail: [{ status_id: 79 }] }, { reward_type: 1, detail: [{ status_id: 5 }] }] } } } } };
    const view = viewDungeon(after(list, win));
    assert.deepEqual(view.books.map(({ name, count, rarity }) => [name, count, rarity]), [['弱点', 1, 3], ['加護', 2, 2], ['呪い', 1, 99], ['导本 79', 1, 0]]);
    const keys = Object.fromEntries(view.keys.map(({ label, amount, text }) => [label, [amount, text]]));
    assert.deepEqual([keys['加护'], keys['攻击算有利属性'], keys['必定命中']], [[300, '+300%'], [1, ''], [0, '']]);
    // 图鉴里没有数量，只用来认名字。
    const atlas = after(list, at('spacebook_status_list', { response: { status_list: [book(5, '図鑑')] } }));
    assert.deepEqual([Object.keys(atlas.books).length, atlas.known[5].name], [3, '図鑑']);
  });

  it('标星的排最前；开始新的一局清空，但记得名字和标星', () => {
    const list = at('spacebook_status_list', { response: { status_list: [book(31, '弱点', 3, 1), book(5, '普通', 1, 1)] } });
    const starred = dungeon.actions.toggleStar(after(list), 5);
    assert.deepEqual(viewDungeon(starred).books.map(({ name }) => name), ['普通', '弱点']);
    const fresh = browse([{ endpoint: 'dungeon', path: '/rest/arcarum3/start_dungeon', response: {} }], { from: { dungeon: starred } }).dungeon;
    assert.deepEqual([fresh.books, fresh.nodes, fresh.starred, fresh.known[31].name], [{}, [], [5], '弱点']);
    assert.deepEqual(dungeon.actions.toggleStar(fresh, 5).starred, []);
  });
});
