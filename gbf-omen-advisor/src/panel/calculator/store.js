/**
 * 计算器用的数据。队伍、角色和实战记录由后台写入，这里只读；玩家填的数值由面板保存。
 */
import { BOSS_DEFENSE, DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { LIBRARY } from '../../data/library.js';
import { createEvidence } from '../../core/damage/observe.js';
import { createInference } from '../../core/damage/potency.js';
import { choicesOf, composeSetups, editsFor } from '../../core/damage/setup.js';
import { createLearned } from '../../core/learner.js';
import { upgradeKnowledge } from '../../core/upgrade.js';
import { openLibrary } from '../library.js';

const defaultSettings = () => ({
  /** 选中的队伍，空的是最近看过的那支。 */
  selected: null,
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

const WATCHED = { parties: [], roster: {}, learned: createLearned(), evidence: createEvidence() };

/**
 * @param {(changed: string[]) => void} onChange 后台写入了新的数据，或者资料库读好了
 * @param {typeof openLibrary} [open]
 */
export async function openStore(onChange, open = openLibrary) {
  const { calculator, ...model } = upgradeKnowledge(await chrome.storage.local.get({ ...WATCHED, calculator: {} }));
  model.settings = { ...defaultSettings(), ...calculator };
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
  const caps = { caEternal: 2_020_000, caTranscended: 2_320_000 };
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
export function knownFrom({ roster, learned, evidence, infer, library, settings: { icons, traits, potencies, matches } }) {
  return { icons, traits, potencies, roster, learned, inferred: infer(evidence, icons), library: library?.source ?? null, matches };
}

/** 由数据算出界面要用的东西。 */
export function derive(model) {
  const { parties, library, settings } = model;
  const { selected, edits, enemy, buffs, turns, hpPercent, skillLevel } = settings;
  const choices = choicesOf(parties);
  const party = choices.find(({ id }) => id === selected) ?? choices[0];
  const known = knownFrom(model);
  const { inferred } = known;
  const setupsOf = (choice) => composeSetups(choice, editsFor(choice, edits[choice.id]), known);
  const setups = setupsOf(party);
  const boss = LIBRARY.find(({ id }) => id === enemy.id) ?? null;
  const defense = BOSS_DEFENSE[enemy.id];
  return {
    choices,
    party,
    setups,
    boss,
    defense,
    conditions: {
      matchup: enemy.matchup,
      defense: enemy.defense ?? defense?.value ?? DEFAULT_DEFENSE,
      defenseDown: enemy.defenseDown,
      buffs,
      turns,
    },
    situation: { level: skillLevel, hpPercent, aura: party.aura },
    inferred,
    canCompare: parties.some((other) => other !== party),
    /** 各队对比用：每支队伍都用改动之前的样子，选中的这支用改动之后的。每队都要反推倍率，展开了才算。 */
    listTeams: () =>
      choices
        .filter((choice) => choice === party || parties.includes(choice))
        .map((choice) => ({ name: choice.name, setup: choice === party ? setups.next : setupsOf(choice).now, isCurrent: choice === party })),
  };
}

/** 选中的队伍的改动记录，没有就建一份。武器盘变过的话，旧的合计在这里丢掉。 */
export function editsOf({ settings }, party) {
  settings.edits[party.id] = editsFor(party, settings.edits[party.id]);
  return settings.edits[party.id];
}
