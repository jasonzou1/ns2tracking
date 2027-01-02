/**
 * 计算器的输入部分：打谁、武器盘、角色、增益。
 */
import { BATTLE_BUFFS, BONUSES, GROUPS, IRRELEVANT } from '../../core/damage/bonuses.js';
import { CEILING_LABELS } from '../../core/damage/curves.js';
import { iconName, recognizeIcon } from '../../core/damage/icons.js';
import { amountOf, describeBasis, viewCheck } from '../../core/damage/report.js';
import { TYPICAL_TRAITS } from '../../core/damage/setup.js';
import { listedId } from '../../core/library/listed.js';
import { ELEMENTS } from '../../core/elements.js';
import { baseName } from '../../core/library/match.js';
import { NO_MATCH } from '../../core/library/source.js';
import { formatDamage } from '../../core/labels.js';
import { SOURCES } from '../../core/pages/current.js';
import { LEADER, traitsKey } from '../../core/party.js';
import { iconPicture } from '../../core/pictures.js';
import { JAPANESE_NAMES } from '../../data/japanese-names.js';
import { LIBRARY } from '../../data/library.js';
import { card, foldable, h, table } from '../dom.js';
import { gameImages, named } from '../game-image.js';
import { labeled, numberInput, select } from './fields.js';
import { editsOf, put, putPotency } from './store.js';

/* ---------- 队伍与敌人 ---------- */

const MATCHUP_OPTIONS = [
  { value: 'strong', label: '有利' },
  { value: 'even', label: '普通' },
  { value: 'weak', label: '不利' },
  { value: 'plain', label: '敌人无属性' },
];
const CEILING_OPTIONS = Object.entries(CEILING_LABELS).map(([value, label]) => ({ value, label }));
const BOSS_OPTIONS = [{ value: '', label: '自己填' }, ...LIBRARY.map(({ id, zh, hp }) => ({ value: id, label: `${zh}（HP ${formatDamage(hp[0])}）` }))];

function partyLabel({ id, name, estimate }, inUse) {
  const notes = [id === inUse?.party.id && '现在用的', estimate.strong > 0 && `预测伤害 ${formatDamage(estimate.strong)}`].filter(Boolean);
  return notes.length > 0 ? `${name}（${notes.join('，')}）` : name;
}

/** 选了 Boss 之后，哪些数值没查到，先按什么算。 */
function describeBoss({ boss, defense, ceiling, conditions }) {
  if (!boss) return '';
  const unknown = [!defense && `防御值按 ${conditions.defense}`, !ceiling && `单次伤害封顶按 ${CEILING_LABELS[conditions.ceiling]}`].filter(Boolean);
  const notes = [defense?.note && `防御值：${defense.note}。`, unknown.length > 0 && `${boss.zh}没查到的先这样算：${unknown.join('，')}。知道的话可以改。`];
  return notes.filter(Boolean).join('');
}

export function renderTarget(current, ui) {
  const { choices, party, boss, inUse } = current;
  const bossNote = describeBoss(current);
  const enemyField = (label, key, options) =>
    labeled(label, numberInput({ write: ({ settings }, value) => put(settings.enemy, key, value), ...options }, ui));
  return card(
    'target',
    h('h2', {}, '队伍与敌人'),
    choices.length === 1 && h('p', { className: 'detail' }, '在游戏里打开编队页，或者进一场战斗，那支队伍会自动出现在这里。也可以全部自己填。'),
    party === inUse?.party && h('p', { className: 'detail' }, `正在跟着现在用的队伍走：${SOURCES[inUse.from]}。`),
    h(
      'div',
      { className: 'fields' },
      labeled(
        '队伍',
        select(choices.map((choice) => ({ value: choice.id, label: partyLabel(choice, inUse) })), {
          value: party.id,
          focusKey: 'calc-party',
          onchange: (id) => ui.rebuild((model) => (model.selected = id === inUse?.party.id ? '' : id)),
        }),
        { className: 'wide' },
      ),
      labeled(
        '敌人',
        select(BOSS_OPTIONS, {
          value: boss?.id ?? '',
          focusKey: 'calc-boss',
          onchange: (id) => ui.rebuild(({ settings }) => (settings.enemy = { ...settings.enemy, id, defense: undefined, ceiling: undefined })),
        }),
        { className: 'wide' },
      ),
      labeled(
        '属性相性',
        select(MATCHUP_OPTIONS, {
          value: current.conditions.matchup,
          focusKey: 'calc-matchup',
          onchange: (value) => ui.update(({ settings }) => (settings.enemy.matchup = value)),
        }),
      ),
      enemyField('防御值', 'defense', { read: ({ conditions }) => conditions.defense }),
      enemyField('防御 DOWN %', 'defenseDown', {
        read: ({ conditions }) => conditions.defenseDown,
        write: ({ settings }, value = 0) => (settings.enemy.defenseDown = value),
        max: 50,
      }),
      enemyField('受到的伤害 UP %', 'taken', { read: ({ conditions }) => conditions.taken }),
      labeled(
        '单次伤害封顶',
        select(CEILING_OPTIONS, {
          value: current.conditions.ceiling,
          focusKey: 'calc-ceiling',
          onchange: (value) => ui.rebuild(({ settings }) => (settings.enemy.ceiling = value)),
        }),
        { hint: '与伤提升、与伤加算都算完之后的第二道上限。方阵、六龙是 660 万，九柱神、列万斯和更难的是 1310 万' },
      ),
      labeled(
        '打几回合',
        numberInput({ read: ({ conditions }) => conditions.turns, write: ({ settings }, value = 1) => (settings.turns = Math.max(1, Math.round(value))), max: 30 }, ui),
      ),
    ),
    bossNote && h('p', { className: 'note' }, bossNote),
  );
}

/* ---------- 武器盘 ---------- */

const unitOf = ({ isFlat }) => (isFlat ? '' : ' %');
const nameCell = (bonus) => h('span', { title: [bonus.original, bonus.hint].filter(Boolean).join('。') }, bonus.label, unitOf(bonus));

/** 一行：现在的数值、想改成的数值。 */
function weaponRow(key, ui) {
  const bonus = BONUSES[key];
  return [
    nameCell(bonus),
    numberInput(
      {
        ariaLabel: `${bonus.label}，现在`,
        read: ({ setups }) => setups.now.weapons[key],
        write: (model, value, { party }) => put(editsOf(model, party).now.weapons, key, value),
      },
      ui,
    ),
    numberInput(
      {
        ariaLabel: `${bonus.label}，改成`,
        hint: () => '不变',
        read: ({ setups: { now, next } }) => (next.weapons[key] === now.weapons[key] ? undefined : next.weapons[key]),
        write: (model, value, { party }) => put(editsOf(model, party).next.weapons, key, value),
      },
      ui,
    ),
  ];
}

const attackRow = (ui) => [
  h('span', { title: '编成页上主角的攻击力' }, '主角攻击力'),
  numberInput(
    {
      ariaLabel: '主角攻击力，现在',
      hint: () => '必填',
      read: ({ setups }) => setups.now.attack,
      write: (model, value, { party }) => put(editsOf(model, party).now, 'attack', value),
    },
    ui,
  ),
  numberInput(
    {
      ariaLabel: '主角攻击力，改成',
      hint: () => '不变',
      read: ({ setups: { now, next } }) => (next.attack === now.attack ? undefined : next.attack),
      write: (model, value, { party }) => put(editsOf(model, party).next, 'attack', value),
    },
    ui,
  ),
];

const COLUMNS = ['', '现在', '改成'];

/** 折叠起来也能看到里面填了什么。 @param {(current: object) => object} read 从哪里取各项加成 */
function digestTitle(title, keys, read, ui) {
  const digest = h('span', { className: 'muted' });
  ui.track((current) => {
    const totals = read(current);
    const filled = keys.filter((key) => totals[key] > 0);
    digest.textContent = filled.map((key) => `${BONUSES[key].label} ${amountOf(key, totals[key])}`).join('、');
  });
  return h('span', {}, h('strong', {}, title), ' ', digest);
}

const MEANINGS = [
  { value: IRRELEVANT, label: '不用算（和伤害无关，或者已经算在攻刃里）' },
  ...Object.entries(BONUSES).map(([value, { label, original }]) => ({ value, label: `${label}（${original}）` })),
];

/** 第一个选项是自动认出来的结果。 */
function iconOptions(icon) {
  const key = recognizeIcon(icon);
  const found = key === IRRELEVANT ? '不用算' : BONUSES[key]?.label;
  return [{ value: '', label: found ? `自动：${found}` : '请指定' }, ...MEANINGS];
}

/** 游戏只给了图标的文件名和数值，照文件名认，认不出来或者认错的由玩家指定。 */
function renderIcons({ party, setups: { unknown } }, icons, ui) {
  if (party.effects.length === 0) return null;
  const images = gameImages(party.effects.map(({ icon }) => ({ name: iconName(icon), picture: iconPicture('total', icon) })), { className: 'ribbon', isLabel: true });
  const rows = party.effects.map(({ icon, value }, i) => [
    images[i] ? h('span', { className: 'named', title: icon }, `${i + 1}.`, images[i]) : h('span', { title: icon }, `${i + 1}. ${iconName(icon)}`),
    String(value),
    select(iconOptions(icon), {
      value: icons[icon] ?? '',
      ariaLabel: `第 ${i + 1} 项 ${iconName(icon)} 是什么`,
      focusKey: `calc-icon:${icon}`,
      onchange: (key) => ui.rebuild(({ settings }) => put(settings.icons, icon, key || undefined)),
    }),
  ]);
  return h(
    'div',
    { className: 'icons' },
    unknown.length > 0 &&
      h(
        'p',
        { className: 'warn' },
        `有 ${unknown.length} 项武器技能合计认不出来。在游戏的武器编成画面点右下角的「i」，对照「スキル効果量」里的顺序和数值指定一次，以后就记住了。`,
      ),
    foldable(
      ui,
      'calc-icons',
      `读到的 ${party.effects.length} 项合计`,
      h('p', { className: 'note' }, '顺序和游戏里的「スキル効果量」一样。是什么是照图标的文件名认的，认错了可以改。'),
      table(['图标', '数值', '是什么'], rows),
    ),
  );
}

export function renderWeapons(current, icons, ui) {
  const source = h('p', { className: 'note' });
  ui.track(({ setups, party }) => (source.textContent = describeSource(setups, party)));
  return card(
    'weapons',
    h('h2', {}, '武器盘'),
    h('p', { className: 'detail' }, '左边填现在的合计，右边填想换成的，就能看到伤害差多少。'),
    renderIcons(current, icons, ui),
    table(COLUMNS, [attackRow(ui)]),
    source,
    Object.keys(GROUPS).map((group) => {
      const keys = Object.keys(BONUSES).filter((key) => BONUSES[key].group === group);
      return foldable(ui, `calc-${group}`, digestTitle(GROUPS[group], keys, ({ setups }) => setups.next.weapons, ui), table(COLUMNS, keys.map((key) => weaponRow(key, ui))));
    }),
  );
}

/** 只从战斗里知道队员的队伍，没有武器盘可以填，说明数字是怎么来的。 */
export function renderUnknownWeapons(ui) {
  const source = h('p', { className: 'detail' });
  ui.track(({ setups: { guessed } }) => {
    source.textContent = guessed
      ? `现在是按最近一场实战估计的：看了 ${guessed.count} 轮普攻，一下约 ${formatDamage(guessed.hit)}；放过的奥义和技能用实战里的平均伤害。当时的增益已经算在里面。`
      : '打过一轮普攻之后，会先按实战里的数字估计。';
  });
  return card('weapons', h('h2', {}, '武器盘'), h('p', {}, '还没读到。在游戏里打开一次这支队伍的编队页，就会换成真正的数值，也能试着换武器技能。'), source);
}

/** 说明攻击力是怎么来的、填的数值对不对。 */
function describeSource({ now, isSolved }, { estimate }) {
  if (isSolved) return '攻击力是从编成页的预测伤害反推的。和页面上显示的不一样，说明有加成没填全：伤害仍然是准的，但「再加一个武器技能」会偏高。';
  const check = viewCheck(now, estimate);
  if (check?.isMatch) return '按这些数值算出的预测伤害和编成页对得上。';
  if (check) return `按这些数值算，编成页对有利属性应该显示 ${check.mine}，实际是 ${check.shown}，可能还有加成没填对。`;
  return estimate.even > 0 ? '预测伤害已经到上限，反推不出攻击力，请照编成页填上攻击力和各项合计。' : '';
}

/* ---------- 角色 ---------- */

const TRAITS = [
  { key: 'power', label: '攻击力是主角的 %' },
  { key: 'charge', label: '开始时奥义槽 %', max: 100 },
  { key: 'da', label: '自己的二连率 %', max: 100 },
  { key: 'ta', label: '自己的三连率 %', max: 100 },
];

/** 上限用「万」做单位，和玩家平时说的一样。 */
const CAP_UNIT = 10_000;

/**
 * 一行：奥义或一个技能的倍率和上限，下面写着是怎么知道的。
 * @param {{title: string, book: 'cas'|'skills', key: string}} item
 * @param {(current: import('./fields.js').Current) => object} find 在现在的队伍里找到它
 */
function potencyRow({ title, book, key }, owner, find, ui) {
  const basis = h('span', { className: 'muted' });
  ui.track((current) => (basis.textContent = describeBasis(find(current))));
  const field = (name, label, unit) =>
    numberInput(
      {
        ariaLabel: `${owner}「${title}」的${label}`,
        hint: () => '自动',
        read: (current) => (find(current).potency?.[name] ?? 0) / unit,
        write: ({ settings }, value) => putPotency(settings.potencies[book], key, name, value === undefined ? undefined : value * unit),
      },
      ui,
    );
  return [[title, h('br', {}), basis], field('multiplier', '倍率', 1), field('cap', '上限', CAP_UNIT)];
}

const AUTO = 'auto';

/** 这个角色用资料库里的哪一条。认不准的时候，让玩家从可能的几个里选。 */
function matchRow({ id, name, listed }, ui) {
  if (!listed || (listed.choices.length === 0 && !listed.isChosen)) return null;
  const { id: found, isChosen, choices } = listed;
  const options = found && !choices.some((choice) => choice.id === found) ? [{ id: found, name: listed.name }, ...choices] : choices;
  const auto = isChosen ? '自动' : found ? `自动：${listed.name}` : '请选择是哪个版本';
  return labeled(
    '资料里是',
    select([{ value: AUTO, label: auto }, ...options.map((choice) => ({ value: choice.id, label: choice.name })), { value: NO_MATCH, label: '不用资料' }], {
      value: isChosen ? (found ?? NO_MATCH) : AUTO,
      ariaLabel: `${name}，资料里是`,
      focusKey: `calc-match:${id}`,
      onchange: (value) => ui.rebuild(({ settings }) => put(settings.matches, id, value === AUTO ? undefined : { entry: value })),
    }),
    { className: 'wide' },
  );
}

/** 资料里的奥义有几个版本时，选现在是哪个。 */
function versionRow({ id, name, listed }, ui) {
  if (!listed || listed.versions.length === 0) return null;
  return labeled(
    '奥义版本',
    select(
      listed.versions.map((version) => ({ value: version.id, label: version.label })),
      {
        value: listed.version,
        ariaLabel: `${name}，奥义版本`,
        focusKey: `calc-version:${id}`,
        onchange: (value) => ui.rebuild(({ settings }) => put(settings.matches, id, { ...settings.matches[id], version: value })),
      },
    ),
    { className: 'wide' },
  );
}

const LIBRARY_NAMES = 'calc-library-names';
/** 资料库里全部角色的名字，给输入框做提示。 */
function libraryNames(library) {
  const { entries } = library.search('characters', '', { limit: Infinity });
  const labelOf = ({ name, element }) => [JAPANESE_NAMES[baseName(name)], ELEMENTS[element]?.label].filter(Boolean).join(' · ');
  return h('datalist', { id: LIBRARY_NAMES }, entries.map((entry) => h('option', { value: entry.name, label: labelOf(entry) })));
}

/** 换上资料库里的角色，没有的也能试。 */
function libraryInput(slot, party, library, ui) {
  const input = h('input', {
    type: 'search',
    placeholder: '英文名或日文名',
    ariaLabel: `第 ${slot + 1} 个位置，从资料里找`,
    dataset: { focusKey: `calc-library:${slot}` },
    onchange() {
      const { entries } = library.search('characters', input.value);
      const found = entries.find(({ name }) => name === input.value) ?? (entries.length === 1 ? entries[0] : null);
      input.setCustomValidity(found || input.value === '' ? '' : entries.length === 0 ? '资料里没有这个名字' : `有 ${entries.length} 个，请从列表里选一个`);
      input.reportValidity();
      if (found) ui.rebuild((model) => put(editsOf(model, party).lineup, slot, listedId(found.id)));
    },
  });
  input.setAttribute('list', LIBRARY_NAMES);
  return labeled('从资料里找', input, { className: 'wide' });
}

function renderMember(slot, face, current, { library }, ui) {
  const { party, setups, roster } = current;
  const member = setups.now.members[slot];
  const original = party.members[slot];
  const key = traitsKey(member.id, party);
  const traitsOf = ({ settings }) => (settings.traits[key] ??= {});
  const digest = h('span', { className: 'muted' });
  ui.track(({ setups: { now } }) => {
    const { power, da, ta, ca } = now.members[slot];
    digest.textContent = `攻击力 ${power}% · 二连 ${da}% · 三连 ${ta}% · 奥义 ${ca.potency ? `${ca.potency.multiplier}%` : formatDamage(ca.damage)}`;
  });
  const strengths = [
    potencyRow({ title: '奥义', book: 'cas', key }, member.name, ({ setups: { now } }) => now.members[slot].ca, ui),
    ...member.skills.flatMap(({ id, name, basis }, i) =>
      basis === 'none' ? [] : [potencyRow({ title: name, book: 'skills', key: id }, member.name, ({ setups: { now } }) => now.members[slot].skills[i], ui)],
    ),
  ];
  const others = Object.entries(roster)
    .filter(([id]) => id !== LEADER && !setups.now.members.some((used, i) => i !== slot && used.id === id) && id !== original.id)
    .map(([value, { name }]) => ({ value, label: name }));
  const isListed = member.id !== original.id && !roster[member.id];
  if (isListed) others.unshift({ value: member.id, label: member.name });
  return foldable(
    ui,
    `calc-member-${slot}`,
    named(face, h('strong', {}, member.name), ' ', digest),
    h(
      'div',
      { className: 'fields' },
      slot > 0 &&
        others.length > 0 &&
        labeled(
          '换成',
          select([{ value: '', label: original.name }, ...others], {
            value: member.id === original.id ? '' : member.id,
            ariaLabel: `第 ${slot + 1} 个位置，换成`,
            focusKey: `calc-lineup:${slot}`,
            onchange: (id) => ui.rebuild((model) => put(editsOf(model, party).lineup, slot, id || undefined)),
          }),
          { className: 'wide' },
        ),
      slot > 0 && library && libraryInput(slot, party, library.library, ui),
      !isListed && matchRow(member, ui),
      versionRow(member, ui),
      TRAITS.map(({ key, label, max }) =>
        labeled(
          label,
          numberInput(
            {
              max,
              ariaLabel: `${member.name}，${label}`,
              hint: () => String(member.listed?.traits[key] ?? TYPICAL_TRAITS[key]),
              read: ({ setups: { now } }) => now.members[slot][key],
              write: (model, value) => put(traitsOf(model), key, value),
            },
            ui,
          ),
        ),
      ),
    ),
    table(['奥义和技能', '倍率 %', '上限（万）'], strengths, { className: 'strengths' }),
  );
}

export function renderLineup(current, model, ui) {
  const faces = gameImages(current.setups.now.members);
  return card(
    'lineup',
    h('h2', {}, '角色'),
    h(
      'p',
      { className: 'detail' },
      '在游戏里点开过详细页的角色，技能的倍率用游戏数据里写着的，最准。其他的用资料库里的，资料库里没有的从实战里反推。自己填了就用自己填的，清空恢复自动。有条件才变强的部分没有算进去。',
    ),
    model.library && libraryNames(model.library.library),
    faces.map((face, slot) => renderMember(slot, face, current, model, ui)),
  );
}

/* ---------- 增益 ---------- */

export function renderBuffs(ui) {
  const field = (key) => {
    const { label, hint, isFlat } = BONUSES[key];
    const text = key === 'normal' ? '攻击 UP %' : `${label}${isFlat ? '' : ' %'}`;
    return labeled(text, numberInput({ read: ({ conditions }) => conditions.buffs[key], write: ({ settings }, value) => put(settings.buffs, key, value) }, ui), { hint });
  };
  const echoHits = labeled(
    '追击分几下',
    numberInput({ hint: () => '1', max: 9, read: ({ conditions }) => conditions.buffs.echoHits, write: ({ settings }, value) => put(settings.buffs, 'echoHits', value) }, ui),
    { hint: '每个来源的追击各打一下，每一下都另外加上「与伤加算」。武器盘的追击不用算在里面' },
  );
  return card(
    'buffs',
    h('h2', {}, '战斗中的增益'),
    h('p', { className: 'detail' }, '技能和召唤石给的强化不会自动算进去，基本一直挂着的那些填在这里。'),
    foldable(ui, 'calc-buffs', digestTitle('增益数值', BATTLE_BUFFS, ({ conditions }) => conditions.buffs, ui), h('div', { className: 'fields' }, BATTLE_BUFFS.flatMap((key) => (key === 'echo' ? [field(key), echoHits] : field(key))))),
  );
}
