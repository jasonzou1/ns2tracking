/**
 * 把读到的队伍整理成看得懂的样子：每个人的养成、武器盘、加成的合计，还有两支队伍差在哪里。
 */
import { formatMoment } from './clock.js';
import { effectLabel } from './damage/icons.js';
import { formatCount } from './labels.js';
import { lookupName } from './pages/names.js';
import { characterPicture, iconPicture, summonPicture, weaponPicture } from './pictures.js';

/** 主手 1 把、其他 9 把，后面是追加的。 */
export const GRID_SIZE = 10;
const weaponLabel = (slot) => (slot === 0 ? '主手' : slot < GRID_SIZE ? String(slot + 1) : `追加 ${slot - GRID_SIZE + 1}`);
const summonLabel = (slot) => (slot === 0 ? '主召唤' : `副 ${slot}`);

/** `12` → 第 1 组第 2 队 */
export const placeLabel = (place) => (/^\d{2,}$/.test(place) ? `第 ${place.slice(0, -1)} 组第 ${place.slice(-1)} 队` : '');

const awakeningOf = ({ awakening, awakeningName }) => awakeningName || (awakening > 0 ? `种类 ${awakening}` : '');

/**
 * @typedef {object} MemberView
 * @property {string} id
 * @property {string} name
 * @property {import('./pictures.js').Picture|null} picture
 * @property {'leader'|'front'|'bench'} role
 * @property {string[]} tags
 * @property {boolean[]} autos 每个技能全自动时放不放，没点开过详细页时是空的
 * @property {{title: string, items: {name: string, value: string}[]}[]} details EX 强化、耳环、神器；主角是带的技能
 * @property {number|null} at 详细页是什么时候看的
 */

const viewLeader = ({ id, name }, { leader }) => ({
  id,
  name,
  picture: characterPicture(leader, true),
  role: 'leader',
  tags: [leader.job].filter(Boolean),
  autos: [],
  details: leader.skills.length > 0 ? [{ title: '带的技能', items: leader.skills.map((skill) => ({ name: skill.name, value: '' })) }] : [],
  at: null,
});

/** 觉醒和指环在编队页上就有，详细页看得更早的以编队页为准。 */
function viewPartner(partner, role, characters) {
  const own = characters[partner.own];
  const artifact = own?.artifact.map(({ name, level, value }) => ({ name: `${name} Lv${level}`, value })) ?? [];
  return {
    id: partner.id,
    name: partner.name,
    picture: characterPicture(partner),
    role,
    tags: [partner.element, partner.awakening && `${partner.awakening}觉醒`, partner.hasRing && '久远的指环'].filter(Boolean),
    autos: own?.skills.map(({ isAuto }) => isAuto) ?? [],
    details: [...(own?.bonuses ?? []), ...(artifact.length > 0 ? [{ title: '神器', items: artifact }] : [])],
    at: own?.at ?? null,
  };
}

const viewWeapon = (names) => (weapon, slot) =>
  weapon && {
    slot,
    label: weaponLabel(slot),
    name: weapon.name || lookupName(names, 'weapon', weapon.id) || `武器 ${weapon.id}`,
    picture: weaponPicture(weapon),
    element: weapon.element,
    level: weapon.level,
    notes: [weapon.key, awakeningOf(weapon) && `觉醒：${awakeningOf(weapon)}`, weapon.odiant && '禁祸'].filter(Boolean),
    skills: weapon.skills.map(({ name, text, icon }) => ({ name, text, picture: iconPicture('skill', icon) })),
  };

/** @param {import('./party.js').Party} party @param {Record<string, string>} icons 见 readEffects */
export const viewTotals = ({ effects }, icons) => effects.map(({ icon, value, text, isMax }) => ({ icon, label: effectLabel(icon, icons), picture: iconPicture('total', icon), value, text: text || String(value), isMax }));

/**
 * @param {import('./party.js').Party} party
 * @param {{characters?: Record<string, import('./pages/characters.js').OwnCharacter>, names: typeof import('./pages/names.js').names.initial, icons?: Record<string, string>}} known
 */
export function viewParty(party, { characters = {}, names, icons = {} }) {
  const { members, bench, gear, support, estimate, aura } = party;
  const [leader, ...front] = members;
  const summon = (item, label) => item && { label, name: item.name || lookupName(names, 'summon', item.id) || `召唤石 ${item.id}`, picture: summonPicture(item), isQuick: item.isQuick ?? false };
  return {
    id: party.id,
    name: party.name,
    place: placeLabel(party.place),
    at: party.at,
    estimate,
    aura,
    members: [viewLeader(leader, gear), ...front.map((partner) => viewPartner(partner, 'front', characters)), ...bench.map((partner) => viewPartner(partner, 'bench', characters))],
    weapons: gear.weapons.map(viewWeapon(names)).filter(Boolean),
    summons: [...gear.summons.map((item, i) => summon(item, summonLabel(i))), ...gear.subSummons.map((item, i) => summon(item, `只算数值 ${i + 1}`)), summon(support, '好友')].filter(Boolean),
    totals: viewTotals(party, icons),
    isPartial: party.isPartial ?? false,
  };
}

const weaponText = ({ name, level, notes }) => `${name}${level ? ` Lv${level}` : ''}${notes.length > 0 ? `（${notes.join('，')}）` : ''}`;

/** 写成文字，方便贴到别处。 @param {ReturnType<typeof viewParty>} view */
export function partyAsText({ name, place, estimate, members, weapons, summons, totals, isPartial }) {
  const people = (list) => list.map((member) => `${member.name}${member.tags.length > 0 ? `（${member.tags.join('，')}）` : ''}`).join('、');
  const lines = [
    [`${name}${place && `（${place}）`}`],
    ['预测伤害', estimate.strong > 0 && `对有利属性 ${formatCount(estimate.strong)}，对普通属性 ${formatCount(estimate.even)}`],
    ['前排', people(members.filter(({ role }) => role !== 'bench'))],
    ['主角的技能', members[0].details.flatMap(({ items }) => items.map((item) => item.name)).join('、')],
    ['后备', people(members.filter(({ role }) => role === 'bench'))],
    ['武器', [...weapons.map((weapon) => `${weapon.label} ${weaponText(weapon)}`), ...(isPartial ? ['其他的还没读到'] : [])].join('、')],
    ['召唤石', summons.map((summon) => `${summon.label} ${summon.name}`).join('、')],
    ['合计', totals.map(({ label, text }) => `${label} ${text}`).join('、')],
  ];
  return lines.filter(([, content]) => content !== '' && content !== false).map((line) => line.join('：')).join('\n');
}

/* ---------- 比较 ---------- */

/**
 * 能拿来比较的：看过的队伍、每支队伍上一次改动之前的样子、自己存下来的。
 * @param {import('./party.js').Party[]} parties
 * @param {typeof import('./pages/snapshots.js').snapshots.initial} snapshots
 */
export const comparables = (parties, snapshots, now) =>
  [
    ...parties.flatMap((party) => [
      { key: `now:${party.id}`, label: party.name, party },
      party.before && { key: `before:${party.id}`, label: `${party.before.name}（改之前）`, party: party.before },
    ]),
    ...snapshots.map(({ key, at, party }) => ({ key: `saved:${key}`, label: `${party.name}（${formatMoment(at, now)} 存的）`, party })),
  ].filter((choice) => choice?.party.gear);

/** 没选过时比哪两个：刚改过的和改之前的，没有改过的就拿最近看过的两支。 @param {ReturnType<typeof comparables>} choices @returns {[string, string]|null} */
export function usualPair(choices) {
  if (choices.length < 2) return null;
  const [latest, ...others] = choices;
  return [(others.find(({ key }) => key === latest.key.replace('now:', 'before:')) ?? others[0]).key, latest.key];
}

/** 换下了什么、换上了什么。同样的有好几个时按个数算。 @param {import('./pictures.js').Person[]} before @param {import('./pictures.js').Person[]} after */
function swaps(before, after) {
  const countIn = (list) => list.reduce((counts, { name, picture = null }) => counts.set(name, { picture, count: (counts.get(name)?.count ?? 0) + 1 }), new Map());
  const [had, has] = [countIn(before), countIn(after)];
  const extra = (from, other) => [...from].map(([name, { picture, count }]) => ({ name, picture, count: count - (other.get(name)?.count ?? 0) })).filter(({ count }) => count > 0);
  return { removed: extra(had, has), added: extra(has, had) };
}

const difference = (label, before, after, more = {}) => ({ label, before, after, diff: Math.round((after - before) * 100) / 100, ...more });

/** 两边都写成同一种单位；只有一边有的，另一边是 0。 */
function compareTotals(before, after) {
  const labels = [...new Set([...before, ...after].map(({ icon }) => icon))];
  return labels
    .map((icon) => {
      const [old, now] = [before, after].map((list) => list.find((item) => item.icon === icon));
      const { label, text, picture } = now ?? old;
      return { ...difference(label, old?.value ?? 0, now?.value ?? 0), picture, unit: text.endsWith('%') ? '%' : '', isMax: now?.isMax ?? false };
    })
    .sort((a, b) => Number(b.diff !== 0) - Number(a.diff !== 0));
}

/**
 * @param {import('./party.js').Party} before
 * @param {import('./party.js').Party} after
 * @param {Parameters<typeof viewParty>[1]} known
 */
export function compareParties(before, after, known) {
  const [old, now] = [viewParty(before, known), viewParty(after, known)];
  const changesOf = (pick) => swaps(pick(old), pick(now));
  return {
    estimate: [difference('对有利属性', before.estimate.strong, after.estimate.strong), difference('对普通属性', before.estimate.even, after.estimate.even)],
    totals: compareTotals(old.totals, now.totals),
    swaps: [
      { label: '武器', ...changesOf(({ weapons }) => weapons.map((weapon) => ({ name: weaponText(weapon), picture: weapon.picture }))) },
      { label: '召唤石', ...changesOf(({ summons }) => summons) },
      { label: '队员', ...changesOf(({ members }) => members) },
      { label: '主角的技能', ...changesOf(({ members: [leader] }) => leader.details.flatMap(({ items }) => items)) },
    ].filter(({ removed, added }) => removed.length + added.length > 0),
  };
}
