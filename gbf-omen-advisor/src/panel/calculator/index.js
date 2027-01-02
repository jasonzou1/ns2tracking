/**
 * 「伤害计算」页：把数据、输入控件和结果接在一起。
 */
import { adjust } from '../../core/damage/bonuses.js';
import { viewKnown, viewRanking, viewRecords, viewResult, viewTeams } from '../../core/damage/report.js';
import { watchColumns } from '../columns.js';
import { h, keepFocus, replaceContent } from '../dom.js';
import { renderBuffs, renderLineup, renderTarget, renderUnknownWeapons, renderWeapons } from './form.js';
import { renderDetails, renderKnown, renderRanking, renderSummary } from './results.js';
import { derive, editsOf, openStore, put, save } from './store.js';

/** 停止输入多久之后重新计算。排序要算很多遍，再晚一点，不打断输入。 */
const RESULT_DELAY_MS = 120;
const RANKING_DELAY_MS = 400;

let opened = null;

/** 每次切到这一页时调用，第一次才会建立。 @param {HTMLElement} root */
export async function openCalculator(root) {
  opened ??= start(root);
  const { catchUp } = await opened;
  catchUp();
}

/** 数据没变，但要重新显示，例如导入了图片。没打开过就不用管。 */
export const redrawCalculator = async () => (await opened)?.redraw();

async function start(root) {
  const summary = h('div', { className: 'summary', role: 'status' });
  const [target, details, settings, ranking, known] = Array.from({ length: 5 }, () => h('div', {}));
  /** 窄的时候从上往下排；拉宽之后左边填，右边马上看到结果。 */
  function place() {
    const isWide = columnsNow() > 1;
    const parts = isWide ? [h('div', { className: 'columns' }, h('div', {}, target, settings), h('div', {}, details, ranking, known))] : [target, details, settings, ranking, known];
    keepFocus(root, () => root.replaceChildren(summary, ...parts));
  }
  const columnsNow = watchColumns(place);
  place();

  /** 后台写入新数据之后要做的更新。战斗中每次行动都会写，切到别的页时先记着，不去拖慢那一页。 */
  let pending = null;
  const model = await openStore((changed) => {
    const isRebuild = pending === build || ['parties', 'current', 'roster', 'abilities', 'library'].some((key) => changed.includes(key));
    pending = isRebuild ? build : refresh;
    if (!root.hidden) catchUp();
  });
  let current = derive(model);
  let syncs = [];
  let timers = [];

  const ui = {
    openSections: new Set(['calc-power']),
    onToggle: () => showResult(),
    track(sync) {
      syncs.push(sync);
      sync(current);
    },
    update(change) {
      change(model, current);
      save(model);
      refresh();
    },
    rebuild(change) {
      change(model, current);
      save(model);
      build();
    },
    /** 把几项加成加进「改成」那一列，数值为负就是去掉。 */
    adjust(amounts) {
      const { now, next } = current.setups;
      const changed = adjust(next.weapons, amounts);
      ui.update(() => {
        const { weapons } = editsOf(model, current.party).next;
        for (const key of Object.keys(amounts)) put(weapons, key, changed[key] === (now.weapons[key] ?? 0) ? undefined : changed[key]);
      });
    },
    clearChanges() {
      ui.update(() => (editsOf(model, current.party).next = { weapons: {} }));
    },
  };
  // 有没指定过含义的合计时，直接展开给玩家填。
  if (current.setups.unknown.length > 0) ui.openSections.add('calc-icons');

  /** 重新显示所有控件。 */
  function build() {
    current = derive(model);
    syncs = [];
    replaceContent(target, renderTarget(current, ui));
    // 没读到武器盘时没有什么可以填的：要照着填的编队页一打开，就自动读到了。
    const inputs = current.party.isPartial ? [renderUnknownWeapons(ui)] : [renderBuffs(ui), renderWeapons(current, model.settings.icons, ui)];
    replaceContent(settings, renderLineup(current, model, ui), ...inputs);

    refresh();
  }

  /** 控件不动，只更新显示的数值，稍后重新计算。 */
  function refresh() {
    current = derive(model);
    for (const sync of syncs) sync(current);
    timers.forEach(clearTimeout);
    timers = [setTimeout(showResult, RESULT_DELAY_MS), setTimeout(showRanking, RANKING_DELAY_MS)];
  }

  function showResult() {
    const { party, parties, setups, conditions, boss, inferred, written, roster, canCompare, listTeams } = current;
    const isOpen = (id) => ui.openSections.has(id);
    replaceContent(known, renderKnown(viewKnown({ parties, roster, evidence: model.evidence, inferred, written }, (id) => isOpen(`calc-known:${id}`)), ui));
    const result = setups.next.attack ? viewResult(setups, conditions, boss?.hp[0] ?? null) : null;
    replaceContent(summary, ...renderSummary(result, { turns: conditions.turns, isGuessed: setups.guessed !== null, isPartial: party.isPartial }).filter(Boolean));
    if (!result) return details.replaceChildren();
    const extras = {
      records: isOpen('calc-records') ? viewRecords(setups.next, conditions, model.learned) : null,
      teams: isOpen('calc-teams') ? viewTeams(listTeams(), conditions) : null,
      canCompare,
    };
    replaceContent(details, renderDetails(result, extras, ui));
  }

  function showRanking() {
    const { setups, conditions, situation } = current;
    // 按实战估计的队伍不知道武器盘里有什么，排出来会偏高很多。
    if (!setups.next.attack || setups.guessed) return ranking.replaceChildren();
    replaceContent(ranking, renderRanking(viewRanking(setups.next, conditions, situation), situation, setups.unknown.length, ui));
  }

  function catchUp() {
    const update = pending;
    pending = null;
    update?.();
  }

  function redraw() {
    pending = build;
    if (!root.hidden) catchUp();
  }

  build();
  return { catchUp, redraw };
}
