/**
 * 练习场要用的数据：自己存的编队和设置，后台读到的角色、编队、Boss，资料库、资料包和图片。
 * 后台的数据只读不写；这里只写 `practice` 这一份设置和本机的图片、资料包。
 */
import { editsFor, composeSetups } from '../core/damage/setup.js';
import { strongAgainst } from '../core/elements.js';
import { encounters } from '../core/pages/encounters.js';
import { createCatalog } from '../core/practice/catalog.js';
import { createFaces } from '../core/practice/faces.js';
import { libraryFoes, packFoe } from '../core/practice/foes.js';
import { belongingsOf, teamFrom } from '../core/practice/own.js';
import { readPack } from '../core/practice/pack.js';
import { completePractice, completeTeam } from '../core/practice/settings.js';
import { statusIconsIn } from '../core/practice/status-icons.js';
import { tuneFoe } from '../core/practice/tune.js';
import { SAMPLE_PACK, sampleTeam } from '../data/practice-samples.js';
import { openDatabase } from '../images/database.js';
import { openPictures } from '../images/pictures.js';
import { knownFrom, openStore } from '../panel/calculator/store.js';

const SAMPLES = readPack(SAMPLE_PACK).pack;
/** 敌人没有属性时，示例队伍用这种。 */
const ANY_ELEMENT = 'dark';

/** 玩家填过的、反推出来的倍率；填了一半的不用。 */
function potencyFrom({ potencies, inferred }) {
  return (book, key) => {
    const { multiplier, cap } = { ...inferred(book, key), ...potencies[book][key] };
    return multiplier !== undefined && cap !== undefined ? { multiplier, cap } : null;
  };
}

/** @param {() => void} onChange 后台读到了新东西，或者资料库读好了 */
export async function openPractice(onChange) {
  const [{ practice, encounters: met, statusNames }, { packs: packTable }, pictures] = await Promise.all([
    chrome.storage.local.get({ practice: {}, encounters: encounters.initial, statusNames: {} }),
    openDatabase(),
    openPictures(onChange),
  ]);
  const settings = completePractice(practice);
  const model = await openStore(() => {
    refresh();
    onChange();
  });
  let seen = met;
  let statusIcons = statusIconsIn(statusNames);
  let packs = (await packTable.values()).map((json) => ({ json, ...readPack(json) })).filter(({ pack }) => pack);
  let derived = null;

  function refresh() {
    derived = null;
  }
  chrome.storage.local.onChanged.addListener(({ encounters: changed, statusNames: names }) => {
    if (names) statusIcons = statusIconsIn(names.newValue ?? {});
    if (!changed) return;
    seen = changed.newValue ?? encounters.initial;
    refresh();
    onChange();
  });

  /** 由数据算出来的，变了才重算。 */
  function derive() {
    const known = knownFrom(model);
    const library = model.library?.library ?? null;
    const own = belongingsOf({ roster: model.roster, summons: seen.summons, library, source: known.library, matches: known.matches, known: potencyFrom(known) });
    const catalog = createCatalog({ packs: [SAMPLES, own.pack, ...packs.map(({ pack }) => pack)], library });
    const foes = [
      ...packs.flatMap(({ pack }) => pack.bosses.map((boss) => ({ id: boss.guide.id, name: boss.guide.zh, image: boss.image, build: () => packFoe(boss), isOwn: true }))),
      ...libraryFoes().map((foe) => ({ ...foe, isMet: Boolean(seen.bosses[foe.id]) })),
    ];
    return { known, library, own, catalog, foes };
  }
  const now = () => (derived ??= derive());

  const app = {
    settings,
    pictures,
    parties: () => model.parties,
    get library() {
      return now().library;
    },
    get own() {
      return now().own;
    },
    get catalog() {
      return now().catalog;
    },
    get foes() {
      return now().foes;
    },
    /** 每次都重新找，这样导入图片、指定图片之后马上就能看到。 */
    faces: () =>
      createFaces({
        index: pictures.index,
        chosen: settings.faces,
        own: now().own,
        library: now().library,
        bosses: seen.bosses,
        statusIcons,
        written: (kind, id) => (kind === 'bosses' ? now().foes.find((boss) => boss.id === id) : now().catalog.find(kind, id)),
      }),
    packs: () => packs,

    /** 现在选的 Boss 和它的数值从哪来。 */
    foe() {
      const listed = now().foes.find(({ id }) => id === settings.boss) ?? now().foes[0];
      return tuneFoe(listed.build(), settings.tune[listed.id], seen.bosses[listed.id]);
    },
    /** 还没排过编队时，用打这个 Boss 有利的示例队伍。 */
    team: () => settings.team ?? completeTeam(sampleTeam(strongAgainst(app.foe().foe.element) ?? ANY_ELEMENT)),
    sampleFor: (element) => completeTeam(sampleTeam(element)),
    /** @param {(team: import('../core/practice/setup.js').Team) => void} change 直接改传进去的编队 */
    editTeam(change) {
      settings.team = structuredClone(app.team());
      change(settings.team);
      app.save();
    },
    /** 编队页读到的队伍 → 练习场的编队。 */
    teamFrom(party) {
      const { now: setup } = composeSetups(party, editsFor(party, model.settings.edits[party.id]), now().known);
      return teamFrom(party, setup, now().own, app.team());
    },
    save: () => chrome.storage.local.set({ practice: settings }),

    /** @param {unknown} json @returns {Promise<string[]>} 有问题时说明哪里不对，没问题是空的 */
    async addPack(json) {
      const { pack, problems } = readPack(json);
      if (!pack) return problems;
      const key = pack.name;
      await packTable.put([[key, json]]);
      packs = [...packs.filter(({ pack: other }) => other.name !== key), { json, pack, problems }];
      refresh();
      return [];
    },
    async removePack(name) {
      await packTable.remove(name);
      packs = packs.filter(({ pack }) => pack.name !== name);
      refresh();
    },
  };
  return app;
}
