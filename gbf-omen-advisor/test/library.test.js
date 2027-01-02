import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeHurt, describeNeed, describeTrigger } from '../src/core/labels.js';
import { LEVELS } from '../src/core/levels.js';
import { KINDS } from '../src/core/omen-parser.js';
import { statusLabel } from '../src/core/statuses.js';
import { nameKey } from '../src/core/text.js';
import { LIBRARY } from '../src/data/library.js';

const all = LIBRARY.flatMap((boss) => boss.omens.map((omen) => ({ boss, omen, where: `${boss.id}「${omen.zh}」` })));
const HAN = /\p{Script=Han}/u;
const KANA = /[\u3040-\u30ff]/;
const isPercent = (value) => value >= 0 && value <= 100;

describe('策略库', () => {
  it('敌人的编号不重复，名字、译名、总 HP 齐全', () => {
    assert.equal(new Set(LIBRARY.map(({ id }) => id)).size, LIBRARY.length);
    for (const { id, names, zh, hp, omens } of LIBRARY) {
      assert.ok(names.length > 0 && names.every((name) => nameKey(name).length > 0), id);
      assert.ok(HAN.test(zh) && !KANA.test(zh), `${id} 的译名：${zh}`);
      assert.ok(hp.length > 0 && hp.every((value) => value >= 1e6 && value <= 1e12), `${id} 的 HP`);
      assert.ok(omens.length > 0, `${id} 没有技能`);
    }
  });

  it('说明文字都翻译成了中文', () => {
    for (const { omen, where } of all) {
      assert.ok(HAN.test(omen.zh) && !KANA.test(omen.zh), `${where} 的译名`);
      for (const text of [omen.effect, omen.why]) assert.doesNotMatch(text, KANA, where);
    }
    for (const { id, tips } of LIBRARY) for (const tip of tips) assert.doesNotMatch(tip, KANA, id);
  });

  it('同一个原名在哪里都译成同一个名字', () => {
    const first = new Map();
    for (const { omen, where } of all) {
      const name = nameKey(omen.names[0]);
      if (!first.has(name)) first.set(name, { zh: omen.zh, where });
      assert.equal(omen.zh, first.get(name).zh, `${name}：${first.get(name).where}、${where}`);
    }
  });

  it('解除条件都是求解器认识的，而且写得出来', () => {
    for (const { omen, where } of all) {
      for (const condition of omen.variants.flat()) {
        assert.ok(Object.hasOwn(KINDS, condition.kind) && condition.kind !== 'unknown', `${where}：${condition.kind}`);
        assert.ok(Number.isInteger(condition.need) && condition.need > 0, `${where} 的数量`);
        assert.equal(condition.need >= 10_000, Boolean(KINDS[condition.kind].amount), `${where}：次数和伤害量弄反了`);
        for (const id of condition.statuses ?? []) assert.notEqual(statusLabel(id), id, `${where}：${id}`);
        assert.ok(describeNeed(condition), where);
      }
    }
  });

  it('出现时机都算得出来，「接在某个技能后面」指得到那个技能', () => {
    for (const { boss, omen, where } of all) {
      assert.ok(omen.when.length > 0, where);
      for (const trigger of omen.when) {
        const { percents = [], from = 100, to = 0, prior } = trigger;
        assert.ok([...percents, from, to].every(isPercent) && from >= to, `${where}：${JSON.stringify(trigger)}`);
        if (trigger.type === 'after') assert.ok(boss.omens.indexOf(prior) < boss.omens.indexOf(omen) && prior, where);
        assert.ok(describeTrigger(trigger), where);
      }
    }
  });

  it('伤害写得出来，数值在合理范围内', () => {
    for (const { omen, where } of all) {
      for (const part of omen.hurt) {
        const amounts = [part.times, part.amount, part.maxHp, part.currentHp].filter((value) => value !== undefined);
        assert.equal(amounts.length, 1, `${where}：一份伤害只有一种算法`);
        assert.ok((part.times ?? 0) <= 300 && (part.amount ?? 0) <= 100_000 && isPercent(part.maxHp ?? 0), where);
        assert.ok(part.target === 'all' || part.count > 0, where);
        assert.ok(describeHurt(part), where);
      }
    }
  });

  it('敌人什么时候打不进去：写了的都说得出是什么、几回合', () => {
    const covered = all.filter(({ omen }) => omen.cover);
    assert.ok(covered.length > 0);
    for (const { omen: { cover }, where } of covered) {
      assert.ok(['now', 'fired'].includes(cover.from) && HAN.test(cover.name), where);
      assert.ok(cover.turns === null ? cover.from === 'fired' : Number.isInteger(cover.turns) && cover.turns > 0, `${where} 的回合数`);
    }
  });

  it('说明里写了敌人会得到无敌、幻影的，都标了出来', () => {
    for (const { omen, where } of all) if (/敌人无敌|获得[^，。]*(?:无敌|幻影|回避)|不掉血/.test(`${omen.effect}${omen.why}`)) assert.ok(omen.cover, `${where}：${omen.effect}`);
  });

  it('能解除的都写明了重要程度，不能解除的没有', () => {
    for (const { omen, where } of all) {
      if (omen.variants.length > 0) assert.ok(Object.hasOwn(LEVELS, omen.level), where);
      else assert.equal(omen.level, undefined, where);
    }
  });
});
