/**
 * 练习场要用的数据：自己存的编队和设置，后台读到的角色、编队、Boss，资料库、资料包和图片。
 * 后台的数据只读不写；这里只写 `practice` 这一份设置和本机的图片、资料包。
 */
import { editsFor, composeSetups } from '../core/damage/setup.js';
import { strongAgainst } from '../core/elements.js';
import { openCatalog } from '../core/motion/catalog.js';
import { characters } from '../core/pages/characters.js';
import { currentParty, listParties } from '../core/pages/current.js';
import { encounters, latestBoss } from '../core/pages/encounters.js';
import { LEADER } from '../core/party.js';
import { bringIn, forgetSeen } from '../core/practice/bring-in.js';
import { createCatalog } from '../core/practice/catalog.js';
import { createFaces } from '../core/practice/faces.js';
import { libraryFoes, packFoe } from '../core/practice/foes.js';
import { belongingsOf, dressLeader } from '../core/practice/own.js';
import { readPack } from '../core/practice/pack.js';
import { completePractice, completeTeam } from '../core/practice/settings.js';
import { composeTeam, createSetup } from '../core/practice/setup.js';
import { statusIconsIn } from '../core/practice/status-icons.js';
import { tuneFoe } from '../core/practice/tune.js';
import { SAMPLE_LEADER, SAMPLE_PACK, sampleTeam } from '../data/practice-samples.js';
import { openDatabase } from '../images/database.js';
import { openPictures } from '../images/pictures.js';
import { knownFrom, openStore } from '../panel/calculator/store.js';
import { openDownloads } from './downloads.js';

const SAMPLES = readPack(SAMPLE_PACK).pack;
/** 敌人没有属性时，示例队伍用这种。 */
const ANY_ELEMENT = 'dark';

/** 玩家填过的、游戏数据里写着的、反推出来的倍率；填了一半的不用。 */
function potencyFrom({ potencies, written, inferred }) {
  return (book, key) => {
    const exact = book === 'skills' ? written(key) : null;
    const { multiplier, cap } = { ...inferred(book, key), ...exact, ...potencies[book][key] };
    return multiplier !== undefined && cap !== undefined ? { multiplier, cap, ...(exact && { hits: exact.hits }) } : null;
  };
}

/** @param {() => void} onChange 后台读到了新东西，图片多了、少了，或者资料库读好了，要重新显示 */
export async function openPractice(onChange) {
  let app = null;
  /** 图片也可能是别的页存的，要重新看还缺哪些。 */
  const onPictures = () => {
    app?.downloads.refresh();
    onChange();
  };
  const [{ practice, encounters: met, characters: opened, statusNames }, { packs: packTable }, pictures] = await Promise.all([
    chrome.storage.local.get({ practice: {}, encounters: encounters.initial, characters: characters.initial, statusNames: {} }),
    openDatabase(),
    openPictures(onPictures),
  ]);
  const settings = completePractice(practice);
  const model = await openStore(() => {
    refresh();
    onChange();
  });
  let seen = met;
  /** 点开过详细页的角色，攻击力和 HP 照上面的。 */
  let details = opened;
  let statusIcons = statusIconsIn(statusNames);
  let packs = (await packTable.values()).map((json) => ({ json, ...readPack(json) })).filter(({ pack }) => pack);
  /** 由数据算出来的，数据变了才重算；`dressed` 还和编队里主角带的技能有关。 */
  let derived = null;
  let dressed = null;

  function refresh() {
    derived = null;
    dressed = null;
  }
  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes.statusNames) statusIcons = statusIconsIn(changes.statusNames.newValue ?? {});
    if (!changes.encounters && !changes.characters) return;
    if (changes.encounters) seen = changes.encounters.newValue ?? encounters.initial;
    if (changes.characters) details = changes.characters.newValue ?? characters.initial;
    refresh();
    onChange();
  });

  function derive() {
    const known = knownFrom(model);
    const library = model.library?.library ?? null;
    const potencies = potencyFrom(known);
    const own = belongingsOf({ roster: known.roster, summons: seen.summons, parties: listParties(model), details, library, source: known.library, matches: known.matches, known: potencies });
    const foes = [
      ...packs.flatMap(({ pack }) => pack.bosses.map((boss) => ({ id: boss.guide.id, name: boss.guide.zh, image: boss.image, build: () => packFoe(boss), isOwn: true }))),
      ...libraryFoes().map((foe) => ({ ...foe, isMet: Boolean(seen.bosses[foe.id]) })),
    ];
    /** 主角带哪些技能跟着编队走，所以每支编队有自己的一份。 */
    const dressFor = (team) => {
      const mine = dressLeader(own, team?.leader, potencies);
      return { own: mine, catalog: createCatalog({ packs: [SAMPLES, mine.pack, ...packs.map(({ pack }) => pack)], library, own: mine }) };
    };
    const context = {
      own,
      library,
      summons: seen.summons,
      leader: known.roster[LEADER],
      base: completeTeam({ members: [SAMPLE_LEADER] }),
      compose: (team) => composeTeam(team, dressFor(team).catalog.forTeam(team)).units,
    };
    /** 编队页或者战斗里读到的队伍 → 练习场的编队。 */
    const bring = (found) => {
      const { party } = found;
      const setups = composeSetups(party, editsFor(party, model.settings.edits[party.id]), known);
      return { ...found, ...bringIn(found, setups, context) };
    };
    const inUse = currentParty(model);
    return { library, foes, dressFor, bring, inUse: inUse && bring(inUse), lastMet: latestBoss(seen, foes) };
  }
  const now = () => (derived ??= derive());
  const nowDressed = () => (dressed ??= now().dressFor(settings.team ?? now().inUse?.team));

  app = {
    settings,
    pictures,
    /** 读到过的队伍，现在用的在最前面。 */
    parties: () => listParties(model),
    /** 游戏里现在用的队伍，已经换成练习场的编队；还不知道是 null。 */
    get inUse() {
      return now().inUse;
    },
    /** 最近打过的 Boss，没有是 null。 */
    get lastMet() {
      return now().lastMet;
    },
    get library() {
      return now().library;
    },
    get own() {
      return nowDressed().own;
    },
    get catalog() {
      return nowDressed().catalog;
    },
    get foes() {
      return now().foes;
    },
    /** 每次都重新找，这样导入图片、指定图片之后马上就能看到。 */
    faces: () =>
      createFaces({
        index: pictures.finder,
        chosen: settings.faces,
        own: app.own,
        library: app.library,
        bosses: seen.bosses,
        statusIcons,
        catalog: openCatalog(),
        written: (kind, id) => (kind === 'bosses' ? app.foes.find((boss) => boss.id === id) : app.catalog.find(kind, id)),
      }),
    packs: () => packs,

    /** 现在选的 Boss 和它的数值从哪来。没选过的，就用最近打过的。 */
    foe() {
      const listed = app.foes.find(({ id }) => id === settings.boss) ?? app.lastMet ?? app.foes[0];
      return tuneFoe(listed.build(), settings.tune[listed.id], seen.bosses[listed.id]);
    },
    /** 没排过编队时跟着游戏里现在用的；还没读到的话，用打这个 Boss 有利的示例队伍。 */
    team: () => settings.team ?? app.inUse?.team ?? app.sampleFor(strongAgainst(app.foe().foe.element) ?? ANY_ELEMENT),
    sampleFor: (element) => completeTeam(sampleTeam(element)),
    /** 有没有人能上场。 */
    get canStart() {
      return app.team().members.some((id) => app.catalog.find('characters', id));
    },
    /** 读到的队伍 → 练习场的编队。 */
    teamFrom: (party) => now().bring({ party }).team,
    /** @param {import('../core/practice/setup.js').Team|null} team null 是跟着游戏里现在用的 */
    useTeam(team) {
      settings.team = structuredClone(team);
      dressed = null;
      app.save();
    },
    /** @param {(team: import('../core/practice/setup.js').Team) => void} change 直接改传进去的编队 */
    editTeam(change) {
      const before = app.team();
      const team = structuredClone(before);
      change(team);
      app.useTeam(forgetSeen(before, team));
    },
    /** 用现在的编队打现在选的 Boss，就是战斗引擎要的样子。 */
    setup() {
      const team = app.team();
      const { statuses, ...catalog } = app.catalog.forTeam(team);
      return createSetup({ team, catalog, statuses, foes: [app.foe().foe], options: settings.options });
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
  /** 本地缓存库的下载。 */
  app.downloads = openDownloads(app, onChange);
  return app;
}
