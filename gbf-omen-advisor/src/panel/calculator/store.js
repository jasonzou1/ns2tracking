/**
 * 计算器用的数据。队伍、角色和实战记录由后台写入，这里只读；玩家填的数值由面板保存。
 */
import { BOSS_DEFENSE, DEFAULT_DEFENSE } from '../../data/boss-defense.js';
import { LIBRARY } from '../../data/library.js';
import { choicesOf, composeSetups, editsFor } from '../../core/damage/setup.js';
import { createLearned } from '../../core/learner.js';

const defaultSettings = () => ({
  /** 选中的队伍，空的是最近看过的那支。 */
  selected: null,
  /** 队伍 id → 玩家对它的改动，见 setup.js 的 Edits。 */
  edits: {},
  icons: {},
  traits: {},
  /** 高难战斗里防御 DOWN 基本都会叠满，所以默认按满的算。 */
  enemy: { id: '', matchup: 'strong', defenseDown: 50 },
  buffs: {},
  turns: 5,
  hpPercent: 100,
  skillLevel: 15,
});

const WATCHED = { parties: [], roster: {}, learned: createLearned() };

/** @param {(changed: string[]) => void} onChange 后台写入了新的数据 */
export async function openStore(onChange) {
  const { calculator, ...model } = await chrome.storage.local.get({ ...WATCHED, calculator: {} });
  model.settings = { ...defaultSettings(), ...calculator };
  chrome.storage.local.onChanged.addListener((changes) => {
    const changed = Object.keys(WATCHED).filter((key) => changes[key]);
    if (changed.length === 0) return;
    for (const key of changed) model[key] = changes[key].newValue ?? WATCHED[key];
    onChange(changed);
  });
  return model;
}

export const save = ({ settings }) => chrome.storage.local.set({ calculator: settings });

/** 存下玩家填的数值；清空就删掉，恢复成自动的。 */
export function put(book, key, value) {
  if (value === undefined) delete book[key];
  else book[key] = value;
}

/** 由数据算出界面要用的东西。 */
export function derive({ parties, roster, learned, settings }) {
  const { selected, edits, icons, traits, enemy, buffs, turns, hpPercent, skillLevel } = settings;
  const choices = choicesOf(parties);
  const party = choices.find(({ id }) => id === selected) ?? choices[0];
  const known = { icons, traits, roster, learned };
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
    /** 各队对比用：每支队伍都用改动之前的样子，选中的这支用改动之后的。 */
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
