/**
 * 把计算结果整理成面板上显示的文字和数字。
 */
import { measure } from '../contribution.js';
import { formatCount, formatDamage } from '../labels.js';
import { average, samplesOf } from '../learner.js';
import { LEADER, traitsKey } from '../party.js';
import { BONUSES } from './bonuses.js';
import { assumedDamage, calculate, rankSkills } from './calculator.js';

const DAMAGE = { kind: 'damage', source: 'any' };
const DIGITS = 4;
const show = (value) => formatDamage(value, DIGITS);
const percent = (ratio, digits = 1) => `${(ratio * 100).toFixed(digits)}%`;
const list = (names) => names.join('、');

/** 相差多少，带正负号；看不出差别时是「没有变化」。 */
function describeChange(after, before) {
  const text = percent(after / before - 1);
  if (/^-?0\.0%$/.test(text)) return { text: '没有变化', trend: 'same' };
  return after > before ? { text: `+${text}`, trend: 'up' } : { text, trend: 'down' };
}

/* ---------- 总伤害和每个人的份 ---------- */

/** 还有没有必要加攻击力，是配武器盘时最要紧的判断。 */
function describeReach(members, namesOf) {
  const capped = members.filter(({ hitReach }) => hitReach >= 1);
  if (capped.length === members.length) return '普攻都到上限了，再加攻击力几乎没用，要加上限、与伤或连击。';
  if (capped.length > 0) return `${namesOf(capped)}的普攻已经到上限，其他人还没有。`;
  const short = 1 / Math.max(...members.map(({ hitReach }) => hitReach));
  return `普攻还没到上限，攻击力${short < 2 ? `再提高 ${percent(short - 1, 0)}` : `要到现在的 ${short.toFixed(1)} 倍`}才到。`;
}

/** 有哪些伤害没算进去，或者是猜的。 */
function describeMissing(members) {
  const strangers = members.filter(({ skills }) => skills.length === 0).map(({ name }) => name);
  const guessed = members.flatMap(({ name, skills }) => skills.filter(({ basis }) => basis === 'typical').map((skill) => `${name}「${skill.name}」`));
  return [
    strangers.length > 0 && `还不知道${list(strangers)}有什么技能，只算了普攻和奥义。带进战斗一次，或者选好「资料里是」哪个角色，就能算上。`,
    guessed.length > 0 && `还没用过${list(guessed)}，先按常见的倍率算。`,
  ].filter(Boolean);
}

/** 一项加成的数值怎么写，`attack` 是主角攻击力。 */
export const amountOf = (key, value = 0) => (key === 'attack' || BONUSES[key].isFlat ? formatCount(value) : `${Math.round(value * 10) / 10}%`);

/** 「改成」那一列和现在有哪些不同。 */
function listChanges(now, next) {
  const changes = Object.keys(next.weapons).filter((key) => (next.weapons[key] ?? 0) !== (now.weapons[key] ?? 0));
  return [
    next.attack !== now.attack && `主角攻击力 ${amountOf('attack', now.attack)} → ${amountOf('attack', next.attack)}`,
    ...changes.map((key) => `${BONUSES[key].label} ${amountOf(key, now.weapons[key])} → ${amountOf(key, next.weapons[key])}`),
  ].filter(Boolean);
}

/**
 * @param {ReturnType<typeof import('./setup.js').composeSetups>} setups
 * @param {import('./calculator.js').Conditions} conditions
 * @param {number|null} hpMax 敌人的总 HP，不知道就是 null
 */
export function viewResult({ now, next, isChanged }, conditions, hpMax) {
  const { total, members, chain, turns } = calculate(next, conditions);
  const ownerOf = (member) => next.members[members.indexOf(member)];
  const nameOf = (member) => ownerOf(member).name;
  const dealt = ({ attack, ca, skill }) => attack + ca + skill;
  return {
    damage: show(total.average),
    range: `${show(total.low)}～${show(total.high)}`,
    perTurn: show(total.average / turns),
    hpShare: hpMax ? percent(total.average / hpMax) : '',
    change: isChanged ? describeChange(total.average, calculate(now, conditions).total.average) : null,
    changes: listChanges(now, next),
    members: members.map((member) => ({
      name: nameOf(member),
      picture: ownerOf(member).picture,
      hit: show(member.hit),
      isCapped: member.hitReach >= 1,
      ca: show(member.caHit),
      isCaCapped: member.caReach >= 1,
      total: show(dealt(member)),
      share: percent(dealt(member) / total.average, 0),
    })),
    skills: members.flatMap((member, i) =>
      member.skillUses.flatMap(({ damage, reach }, slot) =>
        damage > 0 ? { owner: nameOf(member), name: next.members[i].skills[slot].name, damage: show(damage), isCapped: reach >= 1 } : [],
      ),
    ),
    chain: chain > 0 ? { total: show(chain), share: percent(chain / total.average, 0) } : null,
    advice: describeReach(members, (some) => list(some.map(nameOf))),
    missing: describeMissing(next.members),
  };
}

/* ---------- 倍率 ---------- */

/** 反推有多可信：看过几次实战、倍率在什么范围、上限是打到过还是猜的。 */
const describeFound = ({ count, low, high, isCapped, isRough }) =>
  [`${count} 次实战反推`, `${Math.round(low)}～${Math.round(high)}%`, isCapped ? '打满过上限' : '上限是猜的', isRough && '武器盘没认全'].filter(Boolean).join(' · ');

/** 资料里除了主要那一下还打什么。 */
const describeExtra = ({ multiplier, hits, more = [], flat = 0 }) =>
  [multiplier === 0 && flat === 0 && '不打伤害', hits > 1 && `打 ${hits} 下`, ...more.map((part) => `另加 ${part.multiplier}%${part.hits > 1 ? ` × ${part.hits}` : ''}`), flat > 0 && `另加固定 ${formatCount(flat)}`].filter(Boolean);

const BASIS_TEXT = { measured: '用实战里的平均伤害', typical: '没有实战记录，按常见的猜', none: '不打伤害' };

/** 角色详细页的数据里写着的。 */
const WRITTEN = '游戏数据里写着的';

/** 倍率和上限是怎么知道的。 @param {{basis: import('./setup.js').Basis, found: import('./potency.js').Found|null}} strength */
export function describeBasis({ basis, found, potency }) {
  const checked = found ? `反推是 ${found.multiplier}%` : null;
  if (basis === 'typed') return ['自己填的', checked].filter(Boolean).join(' · ');
  if (basis === 'written' || basis === 'library') return [basis === 'written' ? WRITTEN : '资料', ...describeExtra(potency), checked].filter(Boolean).join(' · ');
  return basis === 'inferred' ? describeFound(found) : BASIS_TEXT[basis];
}

/**
 * 反推过倍率的、在游戏数据里读到倍率的角色，最近的排前面。
 * @param {object} data 队伍、见过的角色、线索、反推的结果和读到的倍率
 * @param {(id: string) => boolean} isOpen 展开了的才去算倍率
 */
export function viewKnown({ parties, roster, evidence, inferred, written = () => null }, isOpen) {
  const exactOf = ({ book, key }) => (book === 'skills' ? written(key) : null);
  const chargeAttacks = (id) =>
    id === LEADER ? parties.map((party) => ({ book: 'cas', key: traitsKey(id, party), name: `奥义（${party.name}）` })) : [{ book: 'cas', key: id, name: '奥义' }];
  return Object.entries(roster)
    .map(([id, { name, skills, at }]) => {
      const entries = [...chargeAttacks(id), ...skills.map((skill) => ({ book: 'skills', key: skill.id, name: skill.name }))].filter((entry) => evidence[entry.book][entry.key] || exactOf(entry));
      return { id, name, entries, at: Math.max(...entries.map(({ book, key }) => evidence[book][key]?.at ?? at)) };
    })
    .filter(({ entries }) => entries.length > 0)
    .sort((a, b) => b.at - a.at)
    .map(({ id, name, entries }) => ({
      id,
      name,
      titles: list(entries.map((entry) => entry.name)),
      rows: isOpen(id)
        ? entries.map((entry) => {
            const [exact, found] = [exactOf(entry), inferred(entry.book, entry.key)];
            const { multiplier, cap, hits } = exact ?? found;
            const times = hits > 1 ? ` × ${Math.round(hits * 10) / 10}` : '';
            return {
              name: entry.name,
              multiplier: `${multiplier}%${times}`,
              cap: show(cap),
              basis: exact ? describeBasis({ basis: 'written', found, potency: { ...exact, hits: 1 } }) : describeFound(found),
              isRough: !exact && found.isRough,
            };
          })
        : null,
    }));
}

/* ---------- 和实战对照 ---------- */

/** 实战记录和计算结果放在一起，好检查填的数值对不对。没有记录的角色不列。 */
export function viewRecords(setup, conditions, learned) {
  const { members } = calculate(setup, conditions);
  const recorded = (kind, pid) => {
    const samples = samplesOf(learned[kind], pid);
    return samples.length > 0 ? { damage: show(average(samples, (sample) => measure(DAMAGE, sample))), count: samples.length } : null;
  };
  return setup.members.flatMap(({ name, pid }, i) => {
    const [round, ca] = [recorded('attacks', pid), recorded('cas', pid)];
    if (!round && !ca) return [];
    return { name, round: { calculated: show(members[i].round), recorded: round }, ca: { calculated: show(members[i].caHit), recorded: ca } };
  });
}

/** 算出来的预测伤害和编成页显示的差在这个范围内，就算对得上。 */
const MATCH_TOLERANCE = 0.01;

/** 玩家自己填了攻击力时，用编成页的预测伤害检查填得对不对。没有可比的数字时是 null。 */
export function viewCheck(setup, { strong, even }) {
  if (!setup.attack || !(strong > 0 && even > 0)) return null;
  const [mine, shown] = [assumedDamage(setup, 'strong'), strong];
  const isMatch = [mine / shown, assumedDamage(setup, 'even') / even].every((ratio) => Math.abs(ratio - 1) <= MATCH_TOLERANCE);
  return { isMatch, mine: formatCount(mine), shown: formatCount(shown) };
}

/* ---------- 比较 ---------- */

/** 提升不到这么多（百分之几）就当作没有效果。 */
const NEGLIGIBLE_GAIN = 0.05;

/** 再加一个武器技能能涨多少：有用的按提升排好，没用的只列名字。 */
export function viewRanking(setup, conditions, situation) {
  const ranking = rankSkills(setup, conditions, situation);
  const isUseful = ({ gain }) => gain >= NEGLIGIBLE_GAIN;
  return {
    useful: ranking.filter(isUseful).map(({ gain, ...skill }) => ({ ...skill, gain: `+${gain.toFixed(1)}%` })),
    useless: list(ranking.filter((skill) => !isUseful(skill)).map(({ label }) => label)),
  };
}

/**
 * 同样的条件下，各支队伍能打多少。
 * @param {{name: string, setup: import('./calculator.js').Setup, isCurrent: boolean}[]} teams
 */
export function viewTeams(teams, conditions) {
  const totals = teams.map(({ setup }) => (setup.attack ? calculate(setup, conditions).total.average : null));
  const current = totals[teams.findIndex(({ isCurrent }) => isCurrent)];
  return teams.map(({ name, isCurrent }, i) => ({
    name,
    isCurrent,
    damage: totals[i] === null ? null : show(totals[i]),
    change: isCurrent || totals[i] === null || !current ? null : describeChange(totals[i], current),
  }));
}
