import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { childrenOf, find, findAll, hasClass, parseHtml, parseTemplate, textOf } from '../src/core/pages/html.js';
import { completePages, editPages, emptyPages, readPage, REPORTS_KEY, STORES } from '../src/core/pages/index.js';
import { durationIn, gameDay, japanClock, japanTime, nameOf, pageOf, pastMoment, quotaIn, toNumber, toQuota } from '../src/core/pages/read.js';
import { outline } from '../src/core/pages/shape.js';

describe('读页面的 HTML', () => {
  const PAGE = `
    <!-- <div class="old">不要</div> -->
    <div id="top" class="prt-box is-on" data-num='12'>
      <img src="a.png" alt=物品><br>
      <p>一 &amp; 二<br/>三</p>
      <ul><li class="lis">甲<li class="lis new">乙</ul>
    </div>
    <script type="text/template" id="tpl-pop"><div class="txt">1,234/5,000</div></script>
    <div class="after">后面</div>`;
  const page = parseHtml(PAGE);

  it('按标签、编号、类名、属性找', () => {
    assert.equal(find(page, '.old'), null, '注释里的不算');
    assert.equal(find(page, 'div#top.is-on[data-num]').attributes['data-num'], '12');
    assert.equal(find(page, 'img').attributes.alt, '物品');
    assert.deepEqual(findAll(page, 'li.lis').map((li) => textOf(li)), ['甲乙', '乙'], '没写结束标签时，后一个在前一个里面');
    assert.ok(hasClass(find(page, '.new'), 'lis'));
    assert.equal(childrenOf(page).length, 3);
  });

  it('文字合并空白、还原符号', () => {
    assert.equal(textOf(find(page, 'p')), '一 & 二 三');
    assert.equal(textOf(null), '');
    assert.equal(textOf(find(page, '.after')), '后面', '模板后面的内容照常');
  });

  it('弹窗模板里的内容要另外读', () => {
    assert.equal(find(page, '.txt'), null);
    assert.equal(textOf(find(parseTemplate(find(page, '#tpl-pop')), '.txt')), '1,234/5,000');
    assert.deepEqual(parseTemplate(null).children, []);
  });

  it('残缺的 HTML 不会出错，也不会卡住', () => {
    for (const text of ['', '<', '<div', '<div class="a', '</p></div>', '<script>没有结束', '<a href=">">x</a>', '<'.repeat(20_000), '<div>'.repeat(3_000)]) assert.ok(parseHtml(text));
    assert.equal(textOf(parseHtml('3 < 5 <b>对</b>')), '3 < 5 对');
  });
});

describe('读页面的小工具', () => {
  it('数字和「现在/上限」', () => {
    assert.deepEqual(['1,234', '1234枚', '', '无', null, 7, '１２'].map(toNumber), [1234, 1234, null, null, null, 7, 12]);
    assert.deepEqual(quotaIn(' 1,200 / 5,000 '), { count: 1200, limit: 5000 });
    assert.equal(quotaIn('1,200'), null);
    assert.equal(toQuota('5', undefined), null);
  });

  it('内容页的 HTML 可能编过码', () => {
    assert.equal(textOf(pageOf({ data: encodeURIComponent('<p>100%</p>') })), '100%');
    assert.equal(textOf(pageOf({ data: '<p>100% 对</p>' })), '100% 对');
    assert.equal(pageOf({}), null);
    assert.equal(pageOf(null), null);
  });

  it('名字可能是一个字符串，也可能日英各一份', () => {
    assert.deepEqual([nameOf('あ<br>い'), nameOf({ ja: 'あ', en: 'a' }), nameOf({ en: 'a' }), nameOf(null)], ['あ\nい', 'あ', 'a', '']);
  });

  it('游戏的一天从日本时间早上 5 点开始', () => {
    const at = Date.parse('2026-01-01T19:59:00Z');
    assert.deepEqual(japanTime(at), { date: '2026-01-02', time: '04:59' });
    assert.equal(gameDay(at), '2026-01-01');
    assert.equal(gameDay(at + 60_000), '2026-01-02');
    assert.equal(japanClock('2026-01-02', 7), Date.parse('2026-01-01T22:00:00Z'));
  });

  it('剩余时间和没写年份的日期', () => {
    assert.equal(durationIn('01:02:03'), 3_723_000);
    assert.equal(durationIn('1:2'), null);
    const now = Date.parse('2026-01-01T03:00:00Z');
    assert.equal(pastMoment('12/31 23:00', now), Date.parse('2025-12-31T14:00:00Z'), '去年的');
    assert.equal(pastMoment('1/1 11:30', now), Date.parse('2026-01-01T02:30:00Z'));
    assert.equal(pastMoment('?', now), null);
  });
});

describe('格式的样子', () => {
  it('只有字段名和类型，没有内容', () => {
    const shape = outline({ option: { name: '秘密', list: [{ id: 12345678 }], byId: { 10_001: { n: 1 }, 10_002: { n: 2 } }, none: null } });
    assert.deepEqual(shape, { option: { name: 'string', list: [{ id: 'number' }], byId: { '#': { n: 'number' } }, none: 'null' } });
    const page = outline({ data: '<div class="prt-user-123456" data-id="9">秘密</div><p></p><p></p>', option: {} });
    assert.deepEqual(page, { option: {}, data: ['div.prt-user-#[data-id]', 'p'] });
  });
});

describe('资料的更新', () => {
  /** 临时加两块假的资料。 */
  function withStores(stores, run) {
    Object.assign(STORES, stores);
    try {
      run();
    } finally {
      for (const key of Object.keys(stores)) delete STORES[key];
    }
  }
  const event = (endpoint, response = {}) => ({ endpoint, path: `/x/content/12345678`, request: null, response });

  it('只返回变了的部分；一块出错不影响另一块', () => {
    const good = { initial: { n: 0 }, on: { fake: (state, { response }) => (response.n === state.n ? state : { n: response.n }) } };
    const bad = { initial: {}, on: { fake: () => { throw new Error('格式不对'); } } };
    withStores({ good, bad }, () => {
      const data = emptyPages();
      const changes = readPage(data, event('fake', { n: 3 }), 1000);
      assert.deepEqual(changes.good, { n: 3 });
      assert.ok(!('bad' in changes));
      assert.deepEqual(changes[REPORTS_KEY].fake, { at: 1000, missing: ['bad：格式不对'], path: '/x/content/#', shape: { n: 'number' } });
      assert.deepEqual(data, emptyPages(), '原来的数据没有改动');
      assert.deepEqual(readPage(data, event('other'), 1000), { [REPORTS_KEY]: { other: { at: 1000, missing: [] } } });
    });
  });

  it('读得顺利的页面，一分钟内不重复记时间', () => {
    withStores({ good: { initial: 0, on: { fake: (state) => state } } }, () => {
      const data = { ...emptyPages(), ...readPage(emptyPages(), event('fake'), 1000) };
      assert.deepEqual(readPage(data, event('fake'), 50_000), {});
      assert.equal(readPage(data, event('fake'), 70_000)[REPORTS_KEY].fake.at, 70_000);
    });
  });

  it('更新扩展以后新增的项目补上默认值', () => {
    withStores({ good: { initial: { a: 1, b: 2 }, on: {} }, list: { initial: [], on: {} } }, () => {
      const pages = completePages({ good: { a: 5 }, 别的: 1 });
      assert.deepEqual([pages.good, pages.list], [{ a: 5, b: 2 }, []]);
      assert.ok(!('别的' in pages));
    });
  });

  it('面板上的操作', () => {
    const list = { initial: [], on: {}, actions: { add: (state, item, now) => [...state, { item, now }], same: (state) => state } };
    withStores({ list }, () => {
      const data = emptyPages();
      assert.deepEqual(editPages(data, { store: 'list', action: 'add', payload: 'x' }, 5), { list: [{ item: 'x', now: 5 }] });
      assert.deepEqual(editPages(data, { store: 'list', action: 'same' }, 5), {});
    });
  });
});
