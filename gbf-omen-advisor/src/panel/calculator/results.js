/**
 * 计算器的结果部分。只负责显示，数字由 report.js 算好。
 */
import { SKILL_LEVELS } from '../../core/damage/weapon-skills.js';
import { card, foldable, h, table } from '../dom.js';
import { withImages } from '../game-image.js';
import { select } from './fields.js';

const TREND_CLASS = { up: 'good', down: 'bad', same: 'muted' };
const trend = (change, prefix = '') => change && h('span', { className: TREND_CLASS[change.trend] }, prefix, change.text);

/** 顶上一直看得到的那一行。 @param {{turns: number, isGuessed: boolean, isPartial?: boolean}} team isPartial 是武器盘还没读到 */
export function renderSummary(result, { turns, isGuessed, isPartial }) {
  if (!result && isPartial) return [h('strong', {}, '武器盘还没读到'), h('span', { className: 'muted' }, '在游戏里打开一次这支队伍的编队页，或者先打一轮普攻，就能算')];
  if (!result) return [h('strong', {}, '填上主角攻击力就能算'), h('span', { className: 'muted' }, '在下面「武器盘」里填，或者在游戏里打开编队页')];
  return [
    h('strong', {}, result.damage),
    trend(result.change, result.change?.trend === 'same' ? '改动后' : '改动后 '),
    h('span', { className: 'muted' }, [`${turns} 回合`, turns > 1 && `每回合 ${result.perTurn}`, result.hpShare && `Boss 总 HP 的 ${result.hpShare}`, isGuessed && '按实战估计'].filter(Boolean).join(' · ')),
  ];
}

const capped = (value, isCapped) => (isCapped ? [value, h('span', { className: 'cap', title: '已经到上限' }, '满')] : value);

function renderRecords(records) {
  if (records.length === 0) return h('p', { className: 'detail' }, '这几个人还没有实战记录。');
  const cell = ({ calculated, recorded }) => [calculated, h('br', {}), h('span', { className: 'muted' }, recorded ? `${recorded.damage}（${recorded.count} 次）` : '没有记录')];
  return [
    h('p', { className: 'detail' }, '上面是算的，下面是实战平均。实战的数字带着当时的敌人和增益，差得多时先检查条件填得对不对。'),
    table(['角色', '普攻一轮', '奥义一次'], records.map(({ name, round, ca }) => [name, cell(round), cell(ca)])),
  ];
}

function renderTeams(teams) {
  const rows = teams.map(({ name, isCurrent, damage, change }) => [isCurrent ? h('strong', {}, name) : name, damage ?? '缺攻击力', trend(change) ?? '']);
  return table(['队伍', '总伤害', '比现在这队'], rows);
}

const renderChanges = (changes, ui) =>
  h(
    'div',
    { className: 'changes' },
    h('p', {}, `改成：${changes.join('、')}`),
    h('button', { type: 'button', dataset: { focusKey: 'calc-clear' }, onclick: ui.clearChanges }, '取消改动'),
  );

const renderSkills = (skills) =>
  table(['技能', '用一次'], skills.map(({ owner, name, damage, isCapped }) => [[h('span', { className: 'muted' }, owner), ' ', name], capped(damage, isCapped)]));

/** `records` 和 `teams` 只在展开时才算，没展开时是 null。 */
export function renderDetails(result, { records, teams, canCompare }, ui) {
  const { range, members, skills, chain, advice, missing, changes } = result;
  const names = withImages(members);
  const rows = members.map(({ hit, isCapped, ca, isCaCapped, total, share }, i) => [names[i], capped(hit, isCapped), capped(ca, isCaCapped), total, share]);
  if (chain) rows.push(['奥义连锁', '', '', chain.total, chain.share]);
  return card(
    'details',
    h('h2', {}, '每个人打多少'),
    h('p', { className: 'detail' }, `八成的情况落在 ${range}`),
    changes.length > 0 && renderChanges(changes, ui),
    // 放不下时在 <wbr> 的地方折成两行。
    table(['角色', ['普攻', h('wbr', {}), '一下'], ['奥义', h('wbr', {}), '一次'], '合计', '占比'], rows, { className: 'counts' }),
    h('p', { className: 'advice' }, advice),
    missing.map((text) => h('p', { className: 'note' }, text)),
    skills.length > 0 && foldable(ui, 'calc-skills', '每个技能打多少', renderSkills(skills)),
    foldable(ui, 'calc-records', '和实战对照', records && renderRecords(records)),
    canCompare && foldable(ui, 'calc-teams', '和别的队伍比', teams && renderTeams(teams)),
  );
}

const LEVEL_OPTIONS = SKILL_LEVELS.map((level) => ({ value: String(level), label: `技能等级 ${level}` }));

function renderSkillGain({ id, label, amounts, hp, gain }, ui) {
  const button = (text, action, sign) =>
    h(
      'button',
      {
        type: 'button',
        ariaLabel: `${action}一个${label}`,
        dataset: { focusKey: `calc-${action}:${id}` },
        onclick: () => ui.adjust(Object.fromEntries(Object.entries(amounts).map(([key, value]) => [key, value * sign]))),
      },
      text,
    );
  const name = h('span', {}, label, hp !== 0 && h('small', { className: 'muted' }, ` HP ${hp > 0 ? '+' : ''}${Math.round(hp)}%`));
  return h('li', {}, name, h('strong', { className: 'good' }, gain), button('＋', '加上', 1), button('－', '去掉', -1));
}

/** 再加一个武器技能能涨多少。 @param {number} unknownCount 还有几项合计不知道是什么 */
export function renderRanking({ useful, useless }, { level, hpPercent }, unknownCount, ui) {
  return card(
    'ranking',
    h('h2', {}, '再加一个武器技能'),
    h('p', { className: 'detail' }, '各加一个之后总伤害能涨多少，没算武器自身攻击力的差别。点 ＋ 加上、点 － 去掉，可以试着换。'),
    unknownCount > 0 && h('p', { className: 'warn' }, `还有 ${unknownCount} 项合计没指定是什么，现在的数字会偏高。`),
    h(
      'div',
      { className: 'controls' },
      select(LEVEL_OPTIONS, {
        value: String(level),
        ariaLabel: '技能等级',
        focusKey: 'calc-level',
        onchange: (value) => ui.update(({ settings }) => (settings.skillLevel = Number(value))),
      }),
      select(
        [100, 75, 50, 25, 1].map((value) => ({ value: String(value), label: `剩余 HP ${value}%` })),
        {
          value: String(hpPercent),
          ariaLabel: '剩余 HP，影响浑身和背水',
          focusKey: 'calc-hp',
          onchange: (value) => ui.update(({ settings }) => (settings.hpPercent = Number(value))),
        },
      ),
    ),
    h('ul', { className: 'gains-list' }, useful.map((skill) => renderSkillGain(skill, ui))),
    useless && h('p', { className: 'note' }, `没有效果的：${useless}。`),
  );
}

/* ---------- 倍率记录 ---------- */

/** 读到的、从实战反推出来的倍率，每个角色一个折叠区。没展开的 `rows` 是 null。 */
export function renderKnown(characters, ui) {
  const rowsOf = (rows) => rows.map(({ name, multiplier, cap, basis }) => [[name, h('br', {}), h('span', { className: 'muted' }, basis)], multiplier, cap]);
  return card(
    'known',
    h('h2', {}, '倍率记录'),
    h(
      'p',
      { className: 'detail' },
      '在游戏里点开一次角色的详细页，技能的倍率就照游戏数据里写着的记下来。没点开过的、还有奥义，用战斗里打出的伤害反推：打过普攻，再放一次奥义或用一次技能就有。',
    ),
    characters.length === 0 && h('p', { className: 'note' }, '现在还没有记录。'),
    characters.map(({ id, name, titles, rows }) =>
      foldable(
        ui,
        `calc-known:${id}`,
        h('span', {}, h('strong', {}, name), ' ', h('span', { className: 'muted' }, titles)),
        rows && table(['', '倍率', '上限'], rowsOf(rows), { className: 'strengths' }),
      ),
    ),
    characters.some(({ rows }) => rows?.some(({ isRough }) => isRough)) &&
      h('p', { className: 'warn' }, '「武器盘没认全」的倍率会偏高，因为武器技能的加成也混在里面。在「武器盘」里指定那几项合计是什么，就会重新算。'),
    h('p', { className: 'note' }, '反推的时候，伤害离上限越远，倍率看得越清楚；一直打满的话只看得出上限。想测准一个角色，可以带弱一点的武器盘打训练木人。'),
  );
}
