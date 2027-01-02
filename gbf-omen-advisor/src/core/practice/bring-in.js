/**
 * 游戏里的编队 → 练习场的编队，和几句话：哪些是估计的、哪些没算进去、怎么补。
 *
 * 看过编队页的，武器、召唤石一件一件照搬，实际的等级和数值写在编号里，见 gear-ids.js。
 * 只从战斗数据里拼出来的，武器只知道主手那把，所以直接用合计。
 */
import { elementOf } from '../elements.js';
import { formatCount, formatDamage } from '../labels.js';
import { FRONT_PARTNERS, LEADER, leaderSkills } from '../party.js';
import { summonId, weaponId } from './gear-ids.js';
import { TYPICAL_LEADER } from './own.js';
import { MEMBER_SLOTS, SUMMON_SLOTS, SUPPORT, WEAPON_SLOTS } from './setup.js';

/** 前排连主角 4 个，后面是后备。 */
const FRONT = FRONT_PARTNERS + 1;
/** 主手 1 把、其他 9 把，后面是追加的。 */
const GRID = 10;
/** 预测伤害反推出来的总攻击力，和一件一件加起来的差这么多以内，差的算在主角自己身上。 */
const CLOSE = 0.1;
/** 主角自己的攻击力再低也有这么多。 */
const LEAST_ATTACK = 4_000;

const slots = (length, pick) => Array.from({ length }, (_, i) => pick(i) ?? null);

/** 资料里没有、但是填过或者反推出来的奥义倍率。 */
const caOf = ({ ca } = {}) => (ca?.potency && ['typed', 'inferred'].includes(ca.basis) ? { multiplier: ca.potency.multiplier, cap: ca.potency.cap } : null);

/* ---------- 编队 ---------- */

/** 全部召唤石的格子：自己的 5 个、好友的、只有副加护的 2 个。 */
const stonesOf = ({ summons = [], subSummons = [] }, support) => slots(SUMMON_SLOTS, (i) => (i < SUPPORT ? summons[i] : i === SUPPORT ? support : subSummons[i - SUPPORT - 1]));

/** 战斗里看到的最大 HP，连武器盘的加成都算在里面。换了武器就不对了，所以记着是看到的，见 forgetSeen。 */
const seenHp = (people) => Object.fromEntries(people.flatMap((person, slot) => (person?.hp ? [[slot, { hp: person.hp, isSeenHp: true }]] : [])));

/** 直接用合计的：每个人的攻击力按计算页填的比例。 */
function typedAttack(typed, { attack, members }) {
  const own = members.flatMap(({ power }, slot) => (attack && power !== 100 ? [[slot, { ...typed[slot], attack: Math.round((attack * power) / 100) }]] : []));
  return { ...typed, ...Object.fromEntries(own) };
}

/**
 * @typedef {object} Context
 * @property {ReturnType<typeof import('./own.js').belongingsOf>} own
 * @property {ReturnType<typeof import('../library/library.js').createLibrary>|null} library 还没读进来是 null
 * @property {Record<string, import('../pages/encounters.js').SeenSummon>} summons 战斗里见过的召唤石
 * @property {import('../party.js').Character} [leader] 见过的主角，里面有带过的和看过的技能
 * @property {import('./setup.js').Team} base 读不到的部分照它的
 * @property {(team: import('./setup.js').Team) => object[]} compose 合成每个队员，见 setup.js
 */

/**
 * @param {Partial<import('../pages/current.js').CurrentParty> & {party: import('../party.js').Party}} found 从读到的里面挑的只有 party
 * @param {ReturnType<typeof import('../damage/setup.js').composeSetups>} setups 计算页整理好的
 * @param {Context} context
 * @returns {{team: import('./setup.js').Team, notes: string[]}}
 */
export function bringIn({ party, from, isStale = false, support = null }, { now, guessed, unknown }, { own, library, summons, leader, base, compose }) {
  const { gear } = party;
  const friend = support ?? party.support;
  const isWhole = !party.isPartial && library !== null && gear.weapons.some(Boolean);
  const seats = slots(MEMBER_SLOTS, (i) => (i < FRONT ? party.members[i] : party.bench[i - FRONT]));
  const people = seats.map((seat) => (seat && own.characters.find(({ gameId }) => gameId === seat.id)) ?? null);
  const weapons = gear.weapons.map((weapon) => weapon && { weapon, ...weaponId(weapon, library) });
  const stones = stonesOf(gear, friend).map((stone) => stone && { stone, ...summonId(stone, library, summons) });
  const isFought = from === 'battle' || Boolean(party.isPartial);
  const hps = people.flatMap((person) => person?.hp ?? []);
  const { skills, missing } = leaderSkills(leader, party);

  const draft = {
    ...base,
    members: people.map((person, i) => person?.id ?? (i === 0 ? base.members[0] : null)),
    weapons: slots(WEAPON_SLOTS, (i) => (isWhole ? weapons[i]?.id : null)),
    mainHand: [weapons[0]?.isListed ? weapons[0].id : null],
    summons: stones.map((stone) => stone?.id ?? null),
    leader: { skills, ca: caOf(now.members[0]), weapon: gear.weapons[0]?.id ?? '', image: gear.leader?.image ?? '' },
    grid: isWhole ? 'weapons' : 'totals',
    totals: {
      element: elementOf(gear.weapons[0]?.element ?? '') || base.totals.element,
      attack: now.attack ?? base.totals.attack,
      hp: hps.length > 0 ? Math.round(hps.reduce((sum, hp) => sum + hp, 0) / hps.length) : base.totals.hp,
      bonuses: { ...now.weapons },
    },
    typed: isWhole ? (isFought ? seenHp(people) : {}) : typedAttack(seenHp(people), now),
  };
  const check = isWhole ? checkGrid(draft, { party, now, unknown, library, summons, compose }) : {};
  return {
    team: check.attack ? { ...draft, leader: { ...draft.leader, attack: check.attack } } : draft,
    notes: [
      ...(isWhole ? gridNotes(weapons, party) : totalsNotes(party, now, guessed, draft)),
      isStale && '后备或者召唤石和看编队页的时候不一样了，武器盘可能也换过。再打开一次编队页就会更新。',
      ...summonNotes(stones, friend),
      ...peopleNotes({ seats, people, missing, isLeaderSeen: Boolean(leader), isMeasured: isFought && isWhole }),
      ...(check.notes ?? []),
    ].filter(Boolean),
  };
}

/* ---------- 和编队页上的数字对一下 ---------- */

/** 加护合计、总攻击力，编队页上都看得出来。一件一件加起来的差得多，就是哪里没算对，写出来。 */
function checkGrid(team, { party, now, unknown, library, summons, compose }) {
  const friend = party.support && summonId(party.support, library, summons).id;
  const [unit] = compose({ ...team, typed: {}, summons: team.summons.map((id, i) => (i === SUPPORT ? friend : id)) });
  if (!unit?.leader) return {};
  const [shown, sum] = [party.aura, unit.aura].map(({ normal, magna }) => ({ normal: Math.round(normal), magna: Math.round(magna) }));
  const isShown = shown.normal > 0 || shown.magna > 0;
  const textOf = ({ normal, magna }) => `神石 ${normal}%、方阵 ${magna}%`;
  const solved = unknown.length === 0 ? now.attack : null;
  const attack = solved === null ? 0 : TYPICAL_LEADER.attack + Math.round(solved) - unit.attack;
  const isClose = solved !== null && Math.abs(solved / unit.attack - 1) <= CLOSE && attack >= LEAST_ATTACK;
  return {
    attack: isClose ? attack : undefined,
    notes: [
      isShown && (shown.normal !== sum.normal || shown.magna !== sum.magna) && `加护合计和编队页上的对不上：这里是${textOf(sum)}，游戏里是${textOf(shown)}。可能有召唤石没认对，也可能是看编队页的时候选着别的好友召唤石。`,
      solved !== null && !isClose && `按游戏的预测伤害反推，主角的总攻击力约 ${formatCount(Math.round(solved))}，这里一件一件加起来是 ${formatCount(unit.attack)}。以编队页上显示的为准，不一样的话在「合计」里改。`,
      !isClose && `主角自己的攻击力编队页上没有写，按常见的 ${formatCount(TYPICAL_LEADER.attack)} 算。`,
    ],
  };
}

/* ---------- 说明 ---------- */

const quote = (names) => names.map((name) => `「${name}」`).join('、');
const unique = (names) => [...new Set(names)];
const OPEN_PAGE = '在游戏里打开一次这支队伍的编队页，就会换成真正的武器盘。';

/** 只有合计的。 */
const totalsNotes = (party, now, guessed, { totals }) => [
  !party.isPartial && !party.gear.weapons.some(Boolean) && `编队页上没有读到武器，攻击力和加成直接用合计。`,
  guessed && `武器盘还没读到，攻击力和上限是按最近一场实战估计的：看了 ${guessed.count} 轮普攻，一下约 ${formatDamage(guessed.hit)}，当时的增益也算在里面。${OPEN_PAGE}`,
  !guessed && party.isPartial && `武器盘还没读到，攻击力先按 ${formatCount(totals.attack)} 算。${OPEN_PAGE}打过一轮普攻的话，也能按实战估计。`,
];

/** 一把一把照搬的，哪些没照实算。 */
function gridNotes(weapons, party) {
  const worn = weapons.filter(Boolean);
  const pick = (isWanted) => unique(worn.filter(isWanted).map(({ weapon }) => weapon.name));
  const unsure = worn.flatMap(({ weapon, unsure: at }) => at.map((slot) => `${weapon.name}的技能 ${slot}`));
  const isOld = worn.some(({ weapon }) => weapon.attack === undefined);
  const [unlisted, weaker, extra] = [pick(({ isListed }) => !isListed), pick((each) => each.weaker.length > 0), pick(({ weapon }) => weapon.hasExtra || weapon.odiant)];
  return [
    isOld && '这支队伍是旧版本读的，没有记下武器和召唤石的等级、数值，先按练满的算。再打开一次编队页就会换成实际的。',
    unlisted.length > 0 && `资料库里没有的武器：${quote(unlisted)}。只算了攻击力和 HP，技能没有计入。`,
    unsure.length > 0 && `认不出自己选了哪一种的：${quote(unique(unsure))}，先按第一种算。点那把武器可以换。`,
    weaker.length > 0 && `还没练满的武器：${quote(weaker)}。技能的大小按练满的算，会高一点。`,
    extra.length > 0 && `${quote(extra)}的 AX 技能、禁祸武器自己的技能没有计入。`,
    worn.some(({ weapon }) => weapon.awakening > 0) && '武器的觉醒只算了攻击力和 HP，别的效果没有计入。',
    weapons.slice(GRID).some(Boolean) && '「追加」的那几把也算进去了。打的副本没有追加格的话，把它们拿掉。',
    party.gear.weapons[0] && party.gear.leader?.job && '主角擅长什么武器，编队页上没有写，只当作擅长主手这一种。',
  ];
}

function summonNotes(stones, friend) {
  const unlisted = stones.filter((each) => each && !each.isListed).map(({ stone }) => stone.name || stone.id);
  return [
    unlisted.length > 0 && `资料库里没有的召唤石：${quote(unique(unlisted))}。加护没有计入。`,
    !friend && '还没选好友召唤石，「好友召唤」那格空着，自己挑一个放进去。',
    friend && stones[SUPPORT].isListed && '好友的召唤石看不到突破到几星，按练满的算。',
  ];
}

function peopleNotes({ seats, people, missing, isLeaderSeen, isMeasured }) {
  const partners = people.filter((person) => person && person.gameId !== LEADER);
  const namesOf = (list) => quote(list.map(({ name, gameId }) => name || gameId));
  const blank = partners.filter(({ hasSkills }) => !hasSkills);
  const rough = partners.filter((person) => !person.isMeasured);
  return [
    missing.length > 0 && isLeaderSeen && `主角的${quote(missing)}还没见过说明，没有带进来。在游戏里打开一次换主角技能的页面就知道了。`,
    !isLeaderSeen && '主角的技能还没见过。打开一次编队页，或者打过一场战斗就有了。',
    blank.length > 0 && `不知道技能的队员：${namesOf(blank)}。资料库里没有，在游戏里点开一次 TA 的详细页就会补上。`,
    rough.length > 0 && `${namesOf(rough)}自己的${isMeasured ? '攻击力' : '攻击力和 HP '}先按练满的算，加蛋、戒指、EX 强化这些不在里面。点开一次详细页就会换成实际的。`,
    seats.some((seat, i) => seat && !people[i]) && '有队员没能带进来。',
  ];
}

/* ---------- 改了之后 ---------- */

/** 战斗里看到的 HP 是带着那套武器和召唤石的，换了任何一件就改回算出来的。 @param {import('./setup.js').Team} before @param {import('./setup.js').Team} after */
export function forgetSeen(before, after) {
  const gearOf = ({ weapons, summons, grid, skillLevel }) => JSON.stringify([weapons, summons, grid, skillLevel]);
  if (gearOf(before) === gearOf(after)) return after;
  const typed = Object.entries(after.typed).map(([slot, { isSeenHp, hp, ...rest }]) => [slot, isSeenHp || hp === undefined ? rest : { ...rest, hp }]);
  return { ...after, typed: Object.fromEntries(typed.filter(([, own]) => Object.keys(own).length > 0)) };
}
