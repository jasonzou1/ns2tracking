/**
 * 计算器用的数据。队伍、角色和实战记录由后台写入，这里只读；玩家填的数值由面板保存。
 */
import { BOSS_CEILING, DEFAULT_CEILING } from '../../data/boss-ceiling.js';
import { BOSS_DEFENSE, DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { LIBRARY } from '../../data/library.js';
import { createEvidence } from '../../core/damage/observe.js';
import { createInference } from '../../core/damage/potency.js';
import { choicesOf, composeSetups, editsFor } from '../../core/damage/setup.js';
import { createLearned } from '../../core/learner.js';
import { abilities, completeRoster, writtenPotencies } from '../../core/pages/abilities.js';
import { current, currentParty, listParties } from '../../core/pages/current.js';
import { upgradeKnowledge } from '../../core/upgrade.js';
import { openLibrary } from '../library.js';

const defaultSettings = () => ({
  /** 队伍 id → 玩家对它的改动，见 setup.js 的 Edits。 */
  edits: {},
  icons: {},
  traits: {},
  /** 奥义和技能的倍率、上限。 */
  potencies: { cas: {}, skills: {} },
  /** 玩家选过的：角色 id → 资料库里的编号和奥义版本。 */
  matches: {},
  /** 高难战斗里防御 DOWN 基本都会叠满，所以默认按满的算。 */
  enemy: { id: '', matchup: 'strong', defenseDown: 50 },
  buffs: {},
  turns: 5,
  hpPercent: 100,
  skillLevel: 15,
});

const WATCHED = { parties: [], current: current.initial, roster: {}, abilities: abilities.initial, learned: createLearned(), evidence: createEvidence() };

/**
 * @param {(changed: string[]) => void} onChange 后台写入了新的数据，或者资料库读好了
 * @param {typeof openLibrary} [open]
 */
export async function openStore(onChange, open = openLibrary) {
  const { calculator, ...model } = upgradeKnowledge(await chrome.storage.local.get({ ...WATCHED, calculator: {} }));
  // 以前把选中的队伍也存下来，换了队伍就对不上了。
  const { selected: _, ...saved } = calculator;
  model.settings = { ...defaultSettings(), ...saved };
  /** 选中的队伍，空的就跟着现在用的那支走。只在这次打开面板时有用，不存。 */
  model.selected = '';
  moveChargeAttacks(model.settings);
  model.infer = createInference();
  model.library = null;
  // 资料库有几 MB，读进来之后再把倍率换成资料里的。
  open().then((opened) => {
    model.library = opened;
    onChange(['library']);
  });
  chrome.storage.local.onChanged.addListener((changes) => {
    const changed = Object.keys(WATCHED).filter((key) => changes[key]);
    if (changed.length === 0) return;
    for (const key of changed) model[key] = changes[key].newValue ?? WATCHED[key];
    onChange(changed);
  });
  return model;
}

/** 0.3.0 把奥义的倍率和上限跟攻击力、连击率记在一起，搬到现在的地方。 */
function moveChargeAttacks({ traits, potencies }) {
  const caps = { caEternal: 2_020_000, caTranscended: 2_305_000 };
  for (const [key, { caMultiplier, caCurve, ...others }] of Object.entries(traits)) {
    if (caMultiplier) putPotency(potencies.cas, key, 'multiplier', caMultiplier);
    if (caps[caCurve]) putPotency(potencies.cas, key, 'cap', caps[caCurve]);
    traits[key] = others;
  }
}

export const save = ({ settings }) => chrome.storage.local.set({ calculator: settings });

/** 存下玩家填的数值；清空就删掉，恢复成自动的。 */
export function put(book, key, value) {
  if (value === undefined) delete book[key];
  else book[key] = value;
}

/** 存下玩家填的倍率或上限。两个都清空才算没填过。 */
export function putPotency(book, key, field, value) {
  const typed = { ...book[key] };
  put(typed, field, value);
  put(book, key, Object.keys(typed).length > 0 ? typed : undefined);
}

/** 拼一支队伍时要知道的东西，见 setup.js 的 Known。 */
export function knownFrom({ roster, abilities: pages, learned, evidence, infer, library, settings: { icons, traits, potencies, matches } }) {
  return {
    icons,
    traits,
    potencies,
    roster: completeRoster(roster, pages),
    written: writtenPotencies(pages),
    learned,
    inferred: infer(evidence, icons),
    library: library?.source ?? null,
    matches,
    battle: evidence.battle,
  };
}

/** 由数据算出界面要用的东西。 */
export function derive(model) {
  const { edits, enemy, buffs, turns, hpPercent, skillLevel } = model.settings;
  const parties = listParties(model);
  const choices = choicesOf(parties);
  const party = choices.find(({ id }) => id === model.selected) ?? choices[0];
  const known = knownFrom(model);
  const { inferred, written, roster } = known;
  const setupsOf = (choice) => composeSetups(choice, editsFor(choice, edits[choice.id]), known);
  const setups = setupsOf(party);
  const boss = LIBRARY.find(({ id }) => id === enemy.id) ?? null;
  const [defense, ceiling] = [BOSS_DEFENSE[enemy.id], BOSS_CEILING[enemy.id]];
  return {
    /** 现在用的队伍，不知道是 null。 */
    inUse: currentParty(model),
    /** 读到过的队伍，现在用的在最前面。 */
    parties,
    choices,
    party,
    setups,
    boss,
    defense,
    ceiling,
    conditions: {
      matchup: enemy.matchup,
      defense: enemy.defense ?? defense?.value ?? DEFAULT_DEFENSE,
      defenseDown: enemy.defenseDown,
      taken: enemy.taken ?? 0,
      ceiling: enemy.ceiling ?? ceiling ?? DEFAULT_CEILING,
      // 按实战估计的，当时的增益已经算在里面了。
      buffs: party.isPartial ? {} : buffs,
      turns,
    },
    situation: { level: skillLevel, hpPercent, aura: party.aura },
    inferred,
    written,
    /** 见过的角色，连同只看过详细页的。 */
    roster,
    // 按实战估计的带着当时的增益，和按武器盘算的放在一起比不公平。
    canCompare: !party.isPartial && parties.some((other) => other !== party && !other.isPartial),
    /** 各队对比用：每支队伍都用改动之前的样子，选中的这支用改动之后的。每队都要反推倍率，展开了才算。 */
    listTeams: () =>
      choices
        .filter((choice) => choice === party || (parties.includes(choice) && !choice.isPartial))
        .map((choice) => ({ name: choice.name, setup: choice === party ? setups.next : setupsOf(choice).now, isCurrent: choice === party })),
  };
}

/** 选中的队伍的改动记录，没有就建一份。武器盘变过的话，旧的合计在这里丢掉。 */
export function editsOf({ settings }, party) {
  settings.edits[party.id] = editsFor(party, settings.edits[party.id]);
  return settings.edits[party.id];
}
