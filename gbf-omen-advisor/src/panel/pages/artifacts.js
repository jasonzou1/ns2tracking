/**
 * 神器：按自己定的规则看哪些值得留、哪些可以清理。要锁定还是分解，由玩家自己在游戏里点。
 */
import { ARTIFACT_SKILLS } from '../../data/artifact-skills.js';
import { readRules, rulesAsText, VERDICTS, viewArtifacts } from '../../core/pages/artifacts.js';
import { foldable, h } from '../dom.js';
import { gameImage, gameImages } from '../game-image.js';
import { button, choose, controls, copyButton, detail, note, segments, titled, toggle, waiting, wide } from './parts.js';

/** 第几格能出哪些技能。 */
const PARTS = { 1: '第 1、2 格', 2: '第 3 格', 3: '第 4 格' };
const skillsIn = (part) => ARTIFACT_SKILLS.filter((skill) => skill.part === Number(part));
const MARKS = { good: ['✓', 'good'], bad: ['✗', 'bad'], keep: ['★', 'keep'] };
/** 可以清理要有几个没用的技能。 */
const LIMITS = [1, 2, 3, 4];

/* ---------- 一件神器 ---------- */

function skillLine({ zh, name, level, quality, value, verdict, isPopular }, icon) {
  const [mark, className] = MARKS[verdict] ?? ['·', 'muted'];
  const notes = [`Lv${level}`, quality !== null && `品质 ${quality}/5`, value].filter(Boolean).join(' · ');
  return h(
    'li',
    {},
    h(
      'span',
      { className: 'named', title: name },
      h('span', { className, ariaLabel: VERDICTS[verdict] ?? '还没有评价' }, mark),
      icon,
      h('span', {}, zh || name, isPopular && h('span', { className: 'cap', title: '正在看的角色，别的玩家常用这个技能' }, '常用')),
    ),
    h('span', { className: 'muted' }, notes),
  );
}

function artifactItem({ row, column, name, element, weapon, isLocked, isUnneeded, owner, skills, verdict, picture, ownerPicture }) {
  const tags = [element, weapon, isLocked && '已锁定', isUnneeded && '标了不要', owner && `${owner}装备中`].filter(Boolean).join(' · ');
  const images = [gameImage(picture, name), owner && gameImage(ownerPicture, owner)].filter(Boolean);
  const text = [h('strong', {}, `第 ${row} 行第 ${column} 个`), ' ', h('span', { className: 'muted' }, [name, tags].filter(Boolean).join(' · '))];
  const icons = gameImages(skills, { className: 'symbol' });
  return h(
    'li',
    { className: 'artifact' },
    h(
      'div',
      { className: 'title' },
      images.length > 0 ? h('span', { className: 'named' }, images, h('span', {}, text)) : h('span', {}, text),
      verdict === 'bad' ? h('span', { className: 'level must' }, '可以清理') : verdict === 'keep' && h('span', { className: 'keep' }, '★ 必留'),
    ),
    skills.length > 0 ? h('ul', { className: 'rows' }, skills.map((skill, i) => skillLine(skill, icons[i]))) : detail('还没鉴定，看不到技能。'),
  );
}

/* ---------- 列表和筛选 ---------- */

function filterChips(groups, ui) {
  const change = (group) => ui.set({ groups: groups.includes(group) ? groups.filter((other) => other !== group) : [...groups, group] });
  return Object.entries(PARTS).map(([part, label]) => [
    h('h3', { className: 'section' }, label),
    h('div', { className: 'chips' }, skillsIn(part).map(({ group, zh }) => toggle(zh, `want:${group}`, groups.includes(group), () => change(group), { className: 'chip' }))),
  ]);
}

function listCard({ artifacts }, ui) {
  const { groups = [], isAll = false, isBadOnly = false } = ui.local;
  const view = viewArtifacts(artifacts, { groups, isAll, isBadOnly });
  if (!view) return waiting('还没有神器', '在游戏里打开神器列表，这里会列出正在看的那一页。翻页、换筛选之后跟着更新。');
  const isFiltered = groups.length > 0 || isBadOnly;
  return wide(
    `神器列表 · 第 ${view.page} 页`,
    view.at,
    ui.now,
    detail(`这一页 ${view.total} 件${view.bad > 0 ? `，${view.bad} 件可以清理` : ''}${isFiltered ? `，符合的 ${view.items.length} 件` : ''}`),
    controls(
      toggle('只看可以清理的', 'bad-only', isBadOnly, () => ui.set({ isBadOnly: !isBadOnly })),
      groups.length > 1 && toggle('技能要全部都有', 'match-all', isAll, () => ui.set({ isAll: !isAll })),
      isFiltered && button('取消筛选', 'clear-filter', () => ui.set({ groups: [], isBadOnly: false })),
    ),
    foldable(ui, 'artifact-filter', `按技能找${groups.length > 0 ? `（选了 ${groups.length} 种）` : ''}`, filterChips(groups, ui)),
    h('ul', { className: 'artifacts' }, view.items.map(artifactItem)),
    view.items.length === 0 && detail('这一页没有符合的。'),
  );
}

/* ---------- 别人常用的技能 ---------- */

function popularCard({ artifacts: { popular } }, { now, edit }) {
  if (!popular) return null;
  const names = popular.map((group) => ARTIFACT_SKILLS.find((skill) => skill.group === group)?.zh).filter(Boolean);
  return titled('别的玩家常用的技能', null, now, detail(names.join('、')), note('是游戏给的使用率，来自刚才在游戏里看的那个角色。上面的列表里标着「常用」。'), controls(button('不用标了', 'forget-popular', () => edit('artifacts', 'forgetPopular'))));
}

/* ---------- 规则 ---------- */

function ruleRow({ group, zh, ja }, rules, edit) {
  const verdict = rules[group] ?? null;
  const options = Object.entries(VERDICTS);
  // 再点一次同样的就取消。
  return h('li', {}, h('span', { title: ja }, zh), segments(`「${zh}」的评价`, `rule:${group}`, options, verdict, (next) => edit('artifacts', 'setRule', { group, verdict: next === verdict ? null : next })));
}

function rulesCard({ artifacts: { rules, limit } }, ui) {
  const load = (text) => {
    const read = readRules(text);
    if (read) ui.edit('artifacts', 'load', read);
    ui.set({ message: read ? `换上了 ${Object.keys(read.rules).length} 条规则。` : '这段文字不是规则，什么都没有改。' });
  };
  const countIn = (part) => skillsIn(part).filter(({ group }) => rules[group]).length;
  return titled(
    '规则',
    null,
    ui.now,
    detail('给每种技能定个评价：有一个「必留」的就留着；「没用」的够多就算可以清理。'),
    h('label', { className: 'inline goal-field' }, '没用的技能有', choose('几个没用的技能', 'artifact-limit', LIMITS.map((count) => [String(count), `${count} 个`]), String(limit), (value) => ui.edit('artifacts', 'setLimit', value)), '以上就可以清理'),
    Object.entries(PARTS).map(([part, label]) =>
      foldable(ui, `rules:${part}`, `${label}（定了 ${countIn(part)}/${skillsIn(part).length} 种）`, h('ul', { className: 'rows order' }, skillsIn(part).map((skill) => ruleRow(skill, rules, ui.edit)))),
    ),
    foldable(
      ui,
      'paste-rules',
      '换上别处复制来的规则',
      h('textarea', { rows: 3, ariaLabel: '规则的文字', placeholder: '把规则的文字贴在这里，再点一下别处', dataset: { focusKey: 'rules-text' }, onchange: ({ target }) => load(target.value) }),
    ),
    controls(copyButton('复制规则', 'copy-rules', () => rulesAsText({ rules, limit }))),
    ui.local.message && h('p', { className: 'note', role: 'status' }, ui.local.message),
    note('这里只做标记，不会替你锁定或分解。'),
  );
}

/** @type {import('./host.js').Page} */
export const artifacts = {
  id: 'artifacts',
  keys: ['artifacts'],
  render: (data, ui) => [listCard(data, ui), popularCard(data, ui), rulesCard(data, ui)],
};
