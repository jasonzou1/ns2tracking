# 练习场的资料包怎么写

[← 回到说明](../README.md)

资料库里没有的角色、武器、召唤石、Boss，或者想改成别的数值，写成一个 JSON 文件，在练习场的「素材和资料」里导入。那里还能下载一份更长的示例。

- 写错了会逐条告诉你是哪一处，改好之前不会导入。
- 除了标明「必填」的，都可以不写。
- `id` 是编号，自己起，同一类里不能重复。
- `image` 填游戏图片的编号（例如 `3040036000_01`），导入过那张图就会显示。

## 例子

```json
{
  "format": "gbf-practice-pack",
  "version": 1,
  "name": "我的资料包",
  "characters": [
    {
      "id": "my-striker",
      "name": "自己写的角色",
      "element": "fire",
      "kinds": ["sword"],
      "attack": 9500,
      "hp": 1800,
      "da": 10,
      "ta": 5,
      "image": "3040036000_01",
      "ca": { "name": "奥义的名字", "multiplier": 450, "cap": 1685000, "effects": [{ "type": "charge", "target": "others", "amount": 10 }] },
      "skills": [
        {
          "name": "十连斩",
          "type": "damage",
          "recast": 6,
          "effects": [
            { "type": "damage", "multiplier": 100, "cap": 90000, "hits": 10 },
            { "type": "status", "status": "defDown", "target": "foe", "value": 25, "turns": 9 }
          ]
        },
        { "name": "只抄了说明的", "type": "buff", "recast": 7, "text": "我方全体攻击UP/奥义槽20%UP" }
      ],
      "passives": [{ "name": "乘胜追击", "on": "ta", "limit": { "perTurn": 1 }, "effects": [{ "type": "charge", "target": "self", "amount": 10 }] }],
      "traits": [{ "name": "火力全开", "when": { "hpAbove": 75 }, "mods": { "attack": 30 } }]
    }
  ],
  "weapons": [
    {
      "id": "my-sword",
      "name": "自己写的武器",
      "element": "fire",
      "kind": "sword",
      "attack": 2900,
      "hp": 260,
      "skills": [{ "use": "normal-might-big", "level": 15 }, { "name": "奥义上限", "mods": { "caCap": 10 } }]
    }
  ],
  "summons": [
    {
      "id": "my-stone",
      "name": "自己写的召唤石",
      "element": "fire",
      "attack": 3000,
      "hp": 1000,
      "aura": [{ "element": "fire", "normal": 150 }],
      "call": { "recast": 9, "effects": [{ "type": "damage", "target": "foes", "multiplier": 900, "cap": 800000 }] }
    }
  ],
  "bosses": [
    {
      "id": "my-boss",
      "name": "自己写的 Boss",
      "element": "wind",
      "hp": 300000000,
      "attack": 3500,
      "ct": 3,
      "normal": { "target": "single", "hits": 2 },
      "omens": [
        {
          "name": "半血大招",
          "when": { "type": "hp", "percents": [50] },
          "cancel": [{ "kind": "hits", "need": 20 }, { "kind": "damage", "need": 5000000 }],
          "hurt": [{ "target": "all", "times": 8 }],
          "effects": [{ "type": "dispel", "target": "hit", "count": 2 }]
        },
        { "name": "CT 技", "when": { "type": "ct" }, "cancel": [{ "kind": "debuff", "need": 2 }], "hurt": [{ "target": "random", "times": 6, "count": 4 }] }
      ]
    }
  ]
}
```

## 角色

| 项目 | 意思 |
| --- | --- |
| `id`、`name` | 必填 |
| `element` | `fire` 火、`water` 水、`earth` 土、`wind` 风、`light` 光、`dark` 暗；`any` 是跟着主手武器变，不写就是它 |
| `leader` | `true` 是主角，只能放在第一格 |
| `kinds` | 擅长的武器：`sword` 剑、`dagger` 短剑、`spear` 枪、`axe` 斧、`staff` 杖、`gun` 铳、`melee` 格斗、`bow` 弓、`harp` 琴、`katana` 刀 |
| `race` | 种族：`human` 人族、`erune` 兽耳族、`draph` 角族、`harvin` 小人族、`primal` 星晶兽、`unknown` 种族不明 |
| `attack`、`hp`、`da`、`ta` | 攻击力、HP、二连率、三连率 |
| `chargeMax`、`caCost` | 奥义槽最多多少、放一次要多少，平常都是 100 |
| `ca` | 奥义：`name`、`multiplier`、`cap`、`hits`、`effects` |
| `caNeeds` | 满足这些[条件](#条件)才能放奥义 |
| `skills` | 技能，见下面 |
| `passives` | 某件事之后发动的被动：`on` 写什么时候，`effects` 写发生什么，`limit` 写一回合（`perTurn`）、一场（`total`）最多几次，`where` 写站在前排（`front`）、后备（`back`）还是都行（`both`） |
| `traits` | 一直有的被动：`mods` 改[数值](#数值)，`target` 填 `self`、`others` 或 `party` |

被动的 `on`：`battleStart` 战斗开始、`turnStart` 每回合开始、`turnEnd` 每回合结束、`attack` 自己普攻之后、`ta` 自己三连击之后、`ca` 自己放奥义之后、`allyCa` 队友放奥义之后、`chain` 奥义连锁之后、`fatalChain` 用 FC 之后、`skill` 自己用技能之后、`damaged` 自己受到伤害之后、`dodged` 自己回避之后、`foeSpecial` 敌人放特殊技之后、`omenCancelled` 解除预兆之后、`down` 有队员倒下之后。

### 技能

| 项目 | 意思 |
| --- | --- |
| `name` | 必填 |
| `type` | 颜色：`damage` 红、`heal` 绿、`buff` 黄、`debuff` 蓝 |
| `recast`、`opening`、`uses` | 间隔几回合、开场要等几回合、一场最多用几次 |
| `effects` | 依次发生的[效果](#效果) |
| `text` | 不写 `effects` 时，按这段说明文字推测 |
| `needs` | 满足这些[条件](#条件)才能用 |
| `reuse` | 用过的回合还能再用几次：`[{ "when": …, "times": 1 }]` |
| `choices` | 按下去之后从里面选一种，每种有自己的 `name` 和 `effects` |
| `states` | 会变的技能：写了 `when` 的满足条件时是它；都没写就是用过之后依次变 |
| `linked` | 同样写着 `linked` 的技能共用间隔 |

## 武器和召唤石

| 项目 | 意思 |
| --- | --- |
| `id`、`name`、`element` | 必填 |
| `attack`、`hp`、`kind` | 攻击力、HP、武器种类 |
| 武器的 `skills` | `use` 填现成的武器技能（见[最后](#武器技能的编号)），`level` 是技能等级：10、15、20 或 25；或者用 `mods` 自己写加多少，`aura` 写受哪种加护增强（`normal` 神石、`magna` 方阵、`odious` 禁祸） |
| 武器的 `ca` | 拿在主手时主角的奥义 |
| 召唤石的 `aura`、`subAura` | 主召唤、副召唤的加护：`element` 对哪种属性，`normal`、`magna`、`odious` 是增强那一系武器技能百分之几，`mods` 是直接加多少 |
| 召唤石的 `call` | 召唤：`recast`（`null` 是一场一次）、`opening`、`effects` |

## Boss

| 项目 | 意思 |
| --- | --- |
| `id`、`name`、`hp` | 必填 |
| `element` | 属性，`none` 是无属性 |
| `attack` | 普攻一下打在有利属性的角色身上是多少，不写按 4,000 算 |
| `defense`、`resist`、`immune` | 防御值、弱体耐性（%）、免疫哪些状态 |
| `ceiling` | 我方一下最多打多少：`low` 是 660 万、`high` 是 1310 万、`none` 不封顶；不写按 1310 万算 |
| `ct` | 几格，`null` 是没有 |
| `normal` | 普攻：`target` 填 `single`、`random` 或 `all`，`hits` 几下，`da`、`ta` 连击率；`null` 是不普攻 |
| `phases` | HP 降到 `below` 以下之后改成什么样 |
| `omens` | 特殊技，见下面 |
| `marks` | 有名字的计数，例如层数、形态：`start`、`max`、`perLevel`（每级改多少[数值](#数值)）、`reach`（到了几级发生什么） |
| `rules` | 别的机制：`on` 写什么时候，`effects` 写发生什么 |
| `locks` | 某个预兆结束之前 HP 不会低于多少：`[{ "at": 10, "until": "预兆的名字" }]` |
| `tips`、`notes` | 打法提示、哪些数值是假设的 |

`rules` 的 `on`：`battleStart` 战斗开始、`turnEnd` 每回合结束、`special` 放了特殊技、`missed` CT 预兆没解掉、`cancelled` 预兆被解除、`hp` HP 降到这些百分比、`each` 我方每累计这么多、`skill` 我方用技能、`fatalChain` 我方用 FC。

### 特殊技（预兆）

| 项目 | 意思 |
| --- | --- |
| `name`、`when`、`cancel` | 必填。`cancel: null` 是解不掉；写几条就要全部满足 |
| `hurt` | 伤害：`target` 填 `all`、`random` 或 `single`；`times` 是普攻的几倍（`random` 时是 `count` 下加起来的），`amount` 是固定数值，`maxHp`、`currentHp` 是 HP 的百分比，`ko` 是直接倒下；`count` 是打几下 |
| `effects`、`effect` | 附加的效果；只写文字（`effect`）时按文字推测 |
| `once` | 只出现一次 |
| `strike` | `ignoresCut` 无视减伤、`ignoresDefense` 无视防御、`sureHit` 不能回避等 |
| `lasting` | 持续几回合的预兆 |

什么时候出（`when` 的 `type`）：

| `type` | 什么时候 | 要填的 |
| --- | --- | --- |
| `hp` | HP 降到这些百分比 | `percents: [75, 50]` |
| `ct` | CT 满了 | `from`、`to`：只在这段 HP 里 |
| `turn` | 第几回合 | `turn` |
| `every` | 每几回合 | `turns`、`offset` |
| `past` | 过了第几回合之后 | `turn` |
| `after` | 接在另一个预兆后面 | `name`；`missed: true` 是没解掉时才接 |
| `dealt` | 我方累计打出多少 | `anyOf`，写法同解除条件 |
| `hurt` | 全队一回合受到多少伤害 | `amount` |
| `level` | 计数到了几级 | `name`、`at` |
| `missed` | 漏掉几次 CT 预兆 | `count` |
| `early` | 攻击之前就解掉 CT 预兆时，有几率出现 | `chance` |
| `opening` | 一开战直接发动 |  |
| `special` | 没法自动判断，在 Boss 资料里手动点 | `text` |

解除条件的 `kind`：`hits` 命中、`damage` 伤害、`debuff` 弱体命中、`status` 指定弱体、`dispel` 驱散强化、`caCount` 发动奥义、`skillUse` 使用技能、`ta` 三连击、`attackAction` 攻击行动、`elements` 不同属性的伤害、`chainBurst` 奥义连锁、`fatalChain` FC、`summon` 召唤、`heal` 回复。`need` 是要多少；`source` 可以限定只算普攻（`attack`）、技能（`skill`）、奥义（`ca`）或无属性伤害（`plain`）；`status` 这种要在 `statuses` 里写是哪些状态。

## 效果

每个效果都可以加 `target`（对谁）、`among`（只对哪种属性、武器、种族的人）和 `when`（[条件](#条件)）。

`target`：`self` 自身、`party` 我方全体、`others` 其他队员、`next` 后一位队员、`beside` 前后两位队员、`ally` 选择的 1 名队员、`lowestHp` HP 最低的队员、`highestHp` HP 最高的队员、`leader` 主角、`random` 随机队员、`hit` 被打中的队员、`back` 后备队员、`everyone` 全队（连后备）、`foe` 敌人、`foes` 敌方全体。

| `type` | 作用 | 不写 `target` 时 | 要填的 |
| --- | --- | --- | --- |
| `damage` | 伤害 | 敌人 | `multiplier` `cap` `hits` `element` `plain` `amount` `maxHp` `currentHp` `variants` `grow` `most` `isGuess`<br>`multiplier` 是一下的倍率（450 就是普攻的 450%），`cap` 是一下的上限；不写按常见的算。不看攻击力的写 `amount`（固定数值）、`maxHp` 或 `currentHp`（百分比）。`variants` 是满足条件时改成别的数值，`grow` 是按状态的级数增加 |
| `status` | 附加状态 | 自身 | `status` `value` `amount` `least` `percent` `hits` `gain` `turns` `seconds` `uses` `element` `stack` `levels` `lane` `rate` `fixed` `fragile`<br>`status` 填下面「状态」里的编号；`value` 是强度；`turns` 是几回合，`null` 是一直有；`uses` 是用几次就没；`stack` 是能叠几级，`levels` 是一次加几级；`rate` 是基础成功率；`fixed` 是不能清除 |
| `randomStatus` | 随机状态 | 我方全体 | `side` `count` `turns` `fixed`<br>`side` 填 `good` 或 `bad`，`count` 是几个 |
| `heal` | 回复 HP | 我方全体 | `percent` `cap` `amount` `ofDealt`<br>`percent` 是最大 HP 的百分之几，`cap` 是最多多少；或者 `amount` 写固定数值；`ofDealt` 是刚才造成的伤害的百分之几 |
| `revive` | 复活 | 我方全体 | `percent`<br>`percent` 是复活后的 HP |
| `charge` | 奥义槽 | 我方全体 | `amount` `fixed` `exact`<br>`amount` 可以是负数。`fixed` 是直接到这么多，`exact` 是不受「上升量」影响 |
| `recast` | 技能间隔 | 自身 | `amount` `skill` `kind` `others` `random`<br>`amount: -99` 是立刻可用。`skill` 只管第几个，`kind` 只管哪一类，`others` 不算自己这一个，`random` 随机挑一个 |
| `dispel` | 驱散强化 | 敌人 | `count`<br>`count: 99` 是全部 |
| `cleanse` | 清除弱体 | 我方全体 | `count`<br>`count: 99` 是全部 |
| `shorten` | 强化缩短 | 我方全体 | `turns` `perHit`<br>`perHit` 是每被打中一次都缩短 |
| `extend` | 延长 | 自身 | `turns` `status` `side` `longOnly`<br>`side` 或 `status` 写明是哪些；负数是缩短；`longOnly` 是只剩 1 回合的除外 |
| `spend` | 消耗状态 | 自身 | `status` `element` `count`<br>自己身上够这么多级才会消耗 |
| `attack` | 追加普攻 | 自身 | 不消耗回合 |
| `cast` | 发动技能 | 自身 | `skill`<br>`skill` 是第几个 |
| `encore` | 再发动 | — | `times`<br>前面写的效果再来 `times` 遍 |
| `group` | 一组效果 | — | `title` `effects`<br>里面的 `effects` 共用一个条件 |
| `oneOf` | 随机一种 | — | `count` `effects`<br>从 `effects` 里随机挑 `count` 种 |
| `potion` | 药水 | — | `kind` `count`<br>`kind` 填 `green` 或 `blue` |
| `gauge` | FC 槽 | — | `amount` |
| `ct` | 敌人 CT | 敌人 | `amount`<br>`99` 是直接满 |
| `summonRecast` | 召唤间隔 | — | `amount`<br>正数是多等几回合 |
| `level` | 计数 | — | `name` `amount` `set`<br>Boss 的计数，`amount` 是加减，`set` 是直接变成 |
| `down` | 倒下 | 随机队员 |  |
| `shuffle` | 打乱站位 | — |  |
| `retreat` | 换下场 | 被打中的队员 |  |
| `remove` | 去掉状态 | 自身 | `status`<br>去掉自己或对方身上的某个状态 |
| `repeat` | 每回合 | — | `turns` `effects`<br>接下来 `turns` 回合，每回合结束时来一次；`null` 是一直 |
| `cancelOmen` | 解除预兆 | — |  |
| `modeCut` | 削减 OD 槽 | 敌人 | `amount`<br>没有模拟，只显示说明 |
| `auto` | 自动发动 | — | `on`<br>只是写明会自动发动，真正发动的写成被动 |
| `remark` | 附注 | — | `text`<br>补充说明 |
| `note` | 没模拟 | — | `text`<br>写明哪里没模拟 |

## 条件

写在 `when` 里，写了几条就要同时满足；`needs` 是一串这样的条件。

| 项目 | 意思 |
| --- | --- |
| `hpBelow`、`hpAbove` | 自己的 HP 在百分之几以下、以上 |
| `targetHpBelow` | 只对 HP 在百分之几以下的人有效 |
| `status`、`level` | 自己身上有这个状态，`level: { "min": 3 }` 是要有几级，`{ "max": 0 }` 是没有 |
| `foeStatus`、`foeLevel`、`foeDebuffs` | 敌人身上有这个状态、有几级、至少几个弱体 |
| `buffs`、`chargeAbove` | 自己至少几个强化、奥义槽至少多少 |
| `chains` | 这回合放过至少几次奥义 |
| `cast` | 第几次用这个技能起 |
| `spend` | 消耗这么多级才发生：`{ "status": "crest", "count": 1 }` |
| `from`、`every` | 第几回合起、每几回合一次 |
| `chance` | 百分之几的机会 |
| `success` | 前面的效果成功了（`last`）、真的驱散了强化（`dispel`） |
| `unhurt`、`idle` | 自己这回合没受伤、没攻击 |
| `unless` | 只有 Boss 的机制能用：这回合我方没做到某件事，写法同解除条件 |
| `text` | 没法判断的条件，永远不满足，只显示文字 |

## 数值

`mods` 里能写的，写 30 就是 +30%，减少写负数。名字里有「加算」的和「每下受到的伤害」是固定的伤害，「敌对心」是点数：`attack` 攻击、`defense` 防御、`taken` 受到的伤害、`cut` 减伤、`elementTaken` 受到的属性伤害、`hp` 最大 HP、`healing` 回复量、`chargeGain` 奥义槽上升量、`resist` 弱体耐性、`success` 弱体成功率、`hostility` 敌对心、`miss` 普攻打空的机会、`specialMiss` 特殊技打空的机会、`evade` 回避率、`healingCap` 回复上限、`special` 特殊技伤害、`critSupplement` 暴击时的与伤加算、`critAmplify` 暴击时的与伤、`strongAmplify` 打有利属性时的与伤、`thirdEcho` 三连击第三下的追击、`caEcho` 奥义追击、`attackCut` 普攻减伤、`skillCut` 技能减伤、`caCut` 奥义减伤、`takenSupplement` 每下受到的伤害、`skillTakenSupplement` 每下受到的技能伤害、`gaugeMax` FC 槽上限、`fatalDamage` FC 伤害、`fatalTurns` FC 让敌人多受伤害、`normal` 通常攻刃、`magna` 方阵攻刃、`odious` 禁祸攻刃、`ex` EX 攻刃、`element` 属性攻击、`others` 其他独立乘区、`ignoreDefense` 无视防御、`normalStamina` 通常浑身、`normalEnmity` 通常背水、`magnaStamina` 方阵浑身、`magnaEnmity` 方阵背水、`odiousStamina` 禁祸浑身、`odiousEnmity` 禁祸背水、`exStamina` EX 浑身、`exEnmity` EX 背水、`da` 二连率、`ta` 三连率、`crit` 暴击率、`echo` 追击、`cap` 伤害上限、`specialCap` 特殊伤害上限、`attackCap` 普攻上限、`amplify` 与伤提升、`attackAmplify` 普攻与伤提升、`supplement` 与伤加算、`attackSupplement` 普攻与伤加算、`caDamage` 奥义伤害、`caCap` 奥义上限、`specialCaCap` 特殊奥义上限、`caAmplify` 奥义与伤提升、`caSupplement` 奥义与伤加算、`chainAmplify` 奥义连锁的与伤、`chainDamage` 连锁伤害、`chainCap` 连锁上限、`skillDamage` 技能伤害、`skillCap` 技能上限、`skillAmplify` 技能与伤提升、`skillSupplement` 技能与伤加算。

## 状态

`status` 填这里的编号。没写数值、回合数时按表里的算。表里没有的，可以在资料包最外面的 `statuses` 里自己定义：`"statuses": { "my-buff": { "label": "名字", "side": "good", "turns": 3, "mods": { "attack": 1 } } }`，`mods` 里写的是 `value` 的几倍。

### 强化

| 编号 | 名字 | 没写数值时 | 没写回合时 |
| --- | --- | --- | --- |
| `atkUp` | 攻击 UP | 20% | 3 回合 |
| `othersUp` | 攻击 UP（独立乘区） | 20% | 3 回合 |
| `perpetuity` | 攻击 UP（Perpetuity 乘区） | 20% | 3 回合 |
| `exAtkUp` | 攻击 UP（EX 乘区） | 10% | 3 回合 |
| `sharp` | 攻击大幅 UP | 50% | 3 回合，用 1 次 |
| `stamina` | 浑身 | 20% | 3 回合 |
| `enmity` | 背水 | 80% | 3 回合 |
| `hype` | 亢奋 | 每次 +1 级，最多 4 级 | 3 回合 |
| `elementAtkUp` | 属性攻击 UP | 30% | 3 回合 |
| `daUp` | 二连率 UP | 30% | 3 回合 |
| `taUp` | 三连率 UP | 30% | 3 回合 |
| `multiUp` | 连击率 UP | 30% | 3 回合 |
| `critUp` | 暴击率 UP | 70% | 3 回合 |
| `echo` | 追击 | 30% | 3 回合 |
| `caEcho` | 奥义追击 | 20% | 3 回合 |
| `capUp` | 伤害上限 UP | 15% | 3 回合 |
| `attackCapUp` | 普攻上限 UP | 10% | 3 回合 |
| `amplify` | 与伤提升 | 10% | 3 回合 |
| `attackAmplify` | 普攻与伤提升 | 10% | 3 回合 |
| `skillAmplify` | 技能与伤提升 | 10% | 3 回合 |
| `caAmplify` | 奥义与伤提升 | 10% | 3 回合 |
| `supplement` | 与伤加算 | 30000 | 3 回合 |
| `attackSupplement` | 普攻与伤加算 | 50000 | 3 回合 |
| `skillSupplement` | 技能与伤加算 | 10000 | 3 回合 |
| `caSupplement` | 奥义与伤加算 | 60000 | 3 回合 |
| `keen` | 暴击附带与伤加算 | 50000 | 3 回合 |
| `caDamageUp` | 奥义伤害 UP | 50% | 3 回合 |
| `caCapUp` | 奥义上限 UP | 20% | 3 回合 |
| `specialCaCapUp` | 奥义特殊上限 UP | 30% | 3 回合 |
| `chainDamageUp` | 连锁伤害 UP | 30% | 3 回合 |
| `chainCapUp` | 连锁上限 UP | 20% | 3 回合 |
| `skillDamageUp` | 技能伤害 UP | 30% | 3 回合 |
| `skillCapUp` | 技能上限 UP | 10% | 3 回合 |
| `successUp` | 弱体成功率 UP | 20% | 3 回合 |
| `sureDa` | 必定二连击 |  | 1 回合 |
| `sureTa` | 必定三连击 |  | 1 回合 |
| `again` | 再行动 |  | 1 回合 |
| `thrice` | 攻击三轮 |  | 1 回合 |
| `fourfold` | 攻击四轮 |  | 1 回合 |
| `moreRounds` | 多攻击一轮 |  | 1 回合 |
| `flurry` | 乱击 | 3 段 | 1 回合 |
| `attackAll` | 普攻打全体 |  | 3 回合 |
| `caAgain` | 奥义再发动 |  | 用 1 次 |
| `drainUp` | 攻击吸收 HP | 1000 | 3 回合 |
| `caReady` | 立即奥义 |  | 1 回合，用 1 次 |
| `chargeGainUp` | 奥义槽上升量 UP | 20% | 3 回合 |
| `chargeRegen` | 每回合奥义槽上升 | 10% | 3 回合 |
| `recasts` | 技能再使用 |  | 1 回合 |
| `crest` | 属性刻印 |  | 一直 |
| `defUp` | 防御 UP | 50% | 3 回合 |
| `cut` | 全属性减伤 | 50% | 1 回合 |
| `elementCut` | 属性减伤 | 50% | 1 回合 |
| `elementResist` | 属性伤害减轻 | 30% | 3 回合 |
| `armored` | 有几率减伤 | 100% | 3 回合 |
| `mitigation` | 每下伤害减少 | 3000 | 3 回合 |
| `absorb` | 吸收伤害 | 30% | 1 回合 |
| `repel` | 减伤并反射 | 30% | 3 回合，用 3 次 |
| `dodgeUp` | 回避率 UP | 30% | 3 回合 |
| `counter` | 反击 | 200% | 3 回合，用 3 次 |
| `resistUp` | 弱体耐性 UP | 50% | 3 回合 |
| `hpUp` | 最大 HP UP | 20% | 3 回合 |
| `healingUp` | 回复量 UP | 20% | 3 回合 |
| `healingCapUp` | 回复上限 UP | 20% | 3 回合 |
| `hostilityUp` | 敌对心 UP | 50 | 3 回合 |
| `hostilityDown` | 敌对心 DOWN | 5 | 3 回合 |
| `fullHostility` | 单体攻击集中 |  | 1 回合 |
| `regen` | 再生 | 800 | 3 回合 |
| `revitalize` | 活性 | 500 | 3 回合 |
| `nullify` | 伤害无效 |  | 1 回合 |
| `dodge` | 完全回避 |  | 1 回合 |
| `mirror` | 幻影 |  | 用 1 次 |
| `shield` | 护盾 | 3000 | 一直 |
| `endure` | 免死 |  | 3 回合，用 1 次 |
| `undying` | 不死 |  | 用 1 次 |
| `revive` | 自动复活 | 50% | 用 1 次 |
| `cover` | 援护 |  | 1 回合 |
| `coverAll` | 全体援护 |  | 1 回合 |
| `immune` | 弱体无效 |  | 用 1 次 |
| `immuneAll` | 弱体完全无效 |  | 1 回合 |
| `vaccine` | 弱体净化 |  | 1 回合 |
| `deathGrace` | 死之恩惠 |  | 3 回合 |
| `dispelGuard` | 驱散无效 |  | 用 1 次 |
| `haste` | 高扬 |  | 3 回合 |
| `reflect` | 反射伤害 | 1000 | 3 回合 |
| `takenCap` | 限制受到的伤害 | 100000 | 3 回合 |
| `takenFixed` | 受到的伤害固定 | 10000 | 3 回合 |
| `overdrive` | OD |  | 3 回合 |
| `attackCut` | 普攻减伤 | 30% | 3 回合 |
| `skillCut` | 技能减伤 | 30% | 3 回合 |
| `caCut` | 奥义减伤 | 30% | 3 回合 |
| `converts` | 属性变转 |  | 3 回合 |
| `sureHit` | 必中 |  | 一直 |
| `piercing` | 无视减伤 |  | 一直 |
| `exploits` | 弱点攻击 |  | 一直 |
| `strips` | 普攻附带驱散 |  | 一直 |
| `innate` | 被动 |  | 一直 |

### 弱体

| 编号 | 名字 | 没写数值时 | 没写回合时 |
| --- | --- | --- | --- |
| `atkDown` | 攻击下降 | 25% | 3 回合 |
| `defDown` | 防御下降 | 25% | 3 回合 |
| `elementAtkDown` | 属性攻击下降 | 15% | 3 回合 |
| `elementDefDown` | 属性防御下降 | 20% | 3 回合 |
| `forfeit` | 与伤下降、被伤上升 | 10% | 3 回合 |
| `multiDown` | 连击率下降 | 50% | 3 回合 |
| `daDown` | 二连率下降 | 50% | 3 回合 |
| `taDown` | 三连率下降 | 50% | 3 回合 |
| `specialDown` | 特殊技伤害下降 | 20% | 3 回合 |
| `resistDown` | 弱体耐性下降 | 10% | 3 回合 |
| `healingDown` | 回复量下降 | 50% | 3 回合 |
| `chargeGainDown` | 奥义槽上升量下降 | 50% | 3 回合 |
| `takenUp` | 受到的伤害增加 | 30% | 3 回合 |
| `takenSupplement` | 受到的伤害附加固定值 | 30000 | 3 回合 |
| `skillTakenSupplement` | 受到的技能伤害附加固定值 | 30000 | 3 回合 |
| `fatal` | FC：受到的伤害增加 | 20% | 1 回合 |
| `hpDown` | 最大 HP 下降 | 30% | 3 回合 |
| `maxHpFixed` | 最大 HP 固定 | 20000 | 一直 |
| `burn` | 灼热 | 5% | 3 回合 |
| `drain` | 每回合掉 HP | 2000 | 3 回合 |
| `poison` | 毒 | 5% | 3 回合 |
| `venom` | 猛毒 | 30% | 3 回合 |
| `decay` | 腐败 | 5% | 3 回合 |
| `laceration` | 裂伤 | 10% | 3 回合 |
| `suffocation` | 窒息 | 10% | 3 回合 |
| `waterPrison` | 水牢 | 10% | 3 回合 |
| `doom` | 绝命 |  | 2 回合 |
| `corrosion` | 侵蚀 | 5% | 3 回合 |
| `singed` | 灼伤等级 | 每次 +1 级，最多 10 级 | 3 回合 |
| `toxicosis` | 中毒等级 | 每次 +1 级，最多 10 级 | 3 回合 |
| `tune` | 调律等级 | 每次 +1 级，最多 10 级 | 3 回合 |
| `glaciate` | 冰冻等级 | 每次 +1 级，最多 10 级 | 3 回合 |
| `thunderstruck` | 感电等级 | 每次 +1 级，最多 10 级 | 3 回合 |
| `foxflame` | 狐火 | 1% | 3 回合 |
| `blind` | 暗闇 | 50% | 3 回合 |
| `accuracyDown` | 命中下降 | 50% | 3 回合 |
| `charm` | 魅了 | 30% | 3 回合 |
| `confusion` | 错乱 | 30% | 3 回合 |
| `sleep` | 睡眠 |  | 3 回合 |
| `comatose` | 昏睡 |  | 3 回合 |
| `paralyze` | 麻痹 |  | 2 回合 |
| `petrify` | 石化 |  | 2 回合 |
| `stone` | 石像化 |  | 2 回合 |
| `icePrison` | 冰牢 |  | 2 回合 |
| `stun` | 气绝 |  | 1 回合 |
| `weaken` | 衰弱 |  | 2 回合 |
| `shadow` | 影缚 |  | 2 回合 |
| `terror` | 恐惧 |  | 2 回合 |
| `freeze` | 冰结 | 20% | 3 回合 |
| `noSkill` | 技能封印 |  | 2 回合 |
| `noCa` | 奥义封印 |  | 2 回合 |
| `noSummon` | 不能召唤 |  | 2 回合 |
| `noGuard` | 不能防御 |  | 2 回合 |
| `noCharge` | 奥义槽不再上升 |  | 2 回合 |
| `exhaustion` | 虚脱 | -20% | 3 回合 |
| `noHeal` | 强压 |  | 3 回合 |
| `curse` | 诅咒 |  | 3 回合 |
| `undead` | 不死族 |  | 3 回合 |
| `buffBlock` | 强化无效 |  | 用 5 次 |
| `fear` | 恐惧 |  | 2 回合 |
| `staredStiff` | 蛇瞪 |  | 2 回合 |
| `onslaught` | 视为 BREAK |  | 3 回合 |
| `confrontation` | 视为 OD |  | 3 回合 |
| `bounty` | 掉落率 UP | 每次 +1 级，最多 10 级 | 一直 |
| `slow` | 减速 | 1 格 CT | 1 回合 |
| `gravity` | 最大 CT 增加 | 1 | 3 回合 |

## 武器技能的编号

`use` 填这里的编号。名字里的「通常」受神石加护增强，「方阵」受方阵加护增强，「EX」不受影响。

`normal-abandon` 通常 Abandon、`magna-abandon` 方阵 Abandon、`normal-aegis-small` 通常守护（小）、`normal-aegis-medium` 通常守护（中）、`normal-aegis-big` 通常守护（大）、`normal-aegis-big-ii` 通常守护（大 II）、`magna-aegis-small` 方阵守护（小）、`magna-aegis-medium` 方阵守护（中）、`ex-aegis-small` 守护（小）、`ex-aegis-medium` 守护（中）、`ex-aegis-big` 守护（大）、`normal-apotheosis-big` 通常 Apotheosis（大）、`magna-apotheosis-big` 方阵 Apotheosis（大）、`arts` 技能上限、`normal-auspice-small` 通常 Auspice（小）、`magna-auspice-small` 方阵 Auspice（小）、`normal-auspice-medium` 通常 Auspice（中）、`magna-auspice-medium` 方阵 Auspice（中）、`odious-auspice-medium` 禁祸 Auspice（中）、`odious-bastion-big` 禁祸 Bastion（大）、`beast-essence` Beast Essence、`normal-betrayal` 通常 Betrayal、`magna-betrayal` 方阵 Betrayal、`normal-bladeshield-small` 通常 Bladeshield（小）、`normal-bloodrage-medium` 通常 Bloodrage（中）、`normal-bloodshed-big` 通常 Bloodshed（大）、`magna-bloodshed-big` 方阵 Bloodshed（大）、`normal-celere-small` 通常刹那（小）、`magna-celere-small` 方阵刹那（小）、`normal-celere-medium` 通常刹那（中）、`magna-celere-medium` 方阵刹那（中）、`normal-celere-big` 通常刹那（大）、`magna-celere-big` 方阵刹那（大）、`normal-celere-big-ii` 通常刹那（大 II）、`magna-celere-big-ii` 方阵刹那（大 II）、`odious-celere-medium` 禁祸刹那（中）、`chain-force` Chain Force、`normal-crux-big` 通常 Crux（大）、`odious-crux-big` 禁祸 Crux（大）、`normal-deathstrike-medium` 通常袭刃（中）、`normal-deathstrike-big` 通常袭刃（大）、`normal-demolishment-big` 通常 Demolishment（大）、`magna-devastation-small` 方阵 Devastation（小）、`normal-dual-edge-small` 通常二手（小）、`normal-dual-edge-medium` 通常二手（中）、`normal-dual-edge-big` 通常二手（大）、`odious-empowerment-big` 禁祸 Empowerment（大）、`magna-encouragement-medium` 方阵 Encouragement（中）、`normal-enmity-small` 通常背水（小）、`magna-enmity-small` 方阵背水（小）、`normal-enmity-medium` 通常背水（中）、`magna-enmity-medium` 方阵背水（中）、`normal-enmity-big` 通常背水（大）、`magna-enmity-big` 方阵背水（大）、`normal-enmity-massive` 通常背水（特大）、`magna-enmity-massive` 方阵背水（特大）、`odious-enmity-small` 禁祸背水（小）、`normal-essence-medium` 通常 Essence（中）、`magna-essence-medium` 方阵 Essence（中）、`excelsior` 奥义上限、`normal-fandango-small` 通常 Fandango（小）、`magna-fandango-small` 方阵 Fandango（小）、`normal-fandango-medium` 通常 Fandango（中）、`magna-fandango-medium` 方阵 Fandango（中）、`normal-fandango-big` 通常 Fandango（大）、`magna-fandango-big` 方阵 Fandango（大）、`odious-fandango-medium` 禁祸 Fandango（中）、`odious-fandango-big` 禁祸 Fandango（大）、`normal-garrison-small` 通常坚守（小）、`magna-garrison-small` 方阵坚守（小）、`normal-garrison-medium` 通常坚守（中）、`magna-garrison-medium` 方阵坚守（中）、`normal-garrison-big` 通常坚守（大）、`magna-garrison-big` 方阵坚守（大）、`odious-garrison-big` 禁祸坚守（大）、`normal-glory-medium` 通常 Glory（中）、`magna-glory-medium` 方阵 Glory（中）、`normal-glory-big` 通常 Glory（大）、`magna-glory-big` 方阵 Glory（大）、`odious-glory-medium` 禁祸 Glory（中）、`normal-grace-small` 通常 Grace（小）、`magna-grace-small` 方阵 Grace（小）、`normal-grace-medium` 通常 Grace（中）、`magna-grace-medium` 方阵 Grace（中）、`normal-haunt-medium` 通常 Haunt（中）、`magna-haunt-medium` 方阵 Haunt（中）、`normal-healing-small` 通常 Healing（小）、`magna-healing-small` 方阵 Healing（小）、`normal-healing-medium` 通常 Healing（中）、`magna-healing-medium` 方阵 Healing（中）、`normal-healing-big` 通常 Healing（大）、`magna-healing-big` 方阵 Healing（大）、`magna-heroism-medium` 方阵 Heroism（中）、`normal-impalement-big` 通常 Impalement（大）、`normal-insignia-big` 通常 Insignia（大）、`magna-insignia-big` 方阵 Insignia（大）、`normal-majesty-small` 通常神威（小）、`magna-majesty-small` 方阵神威（小）、`normal-majesty-medium` 通常神威（中）、`magna-majesty-medium` 方阵神威（中）、`normal-majesty-big` 通常神威（大）、`magna-majesty-big` 方阵神威（大）、`normal-majesty-big-ii` 通常神威（大 II）、`magna-majesty-big-ii` 方阵神威（大 II）、`odious-majesty-big-ii` 禁祸神威（大 II）、`normal-might-small` 通常攻刃（小）、`normal-might-medium` 通常攻刃（中）、`normal-might-big` 通常攻刃（大）、`normal-might-big-ii` 通常攻刃（大 II）、`normal-might-massive` 通常攻刃（特大）、`normal-might-ancestral` 通常攻刃（六龙特大）、`magna-might-small` 方阵攻刃（小）、`magna-might-medium` 方阵攻刃（中）、`magna-might-big` 方阵攻刃（大）、`ex-might-small` EX 攻刃（小）、`ex-might-medium` EX 攻刃（中）、`ex-might-big` EX 攻刃（大）、`ex-might-massive` EX 攻刃（特大）、`ex-might-unworldly` EX 攻刃（极大）、`normal-mystery-small` 通常 Mystery（小）、`normal-mystery-medium` 通常 Mystery（中）、`normal-mystery-big` 通常 Mystery（大）、`normal-mystery-massive` 通常 Mystery（特大）、`normal-onslaught-big` 通常 Onslaught（大）、`odious-pact-big` 禁祸 Pact（大）、`normal-precocity-medium` 通常 Precocity（中）、`magna-precocity-medium` 方阵 Precocity（中）、`normal-precocity-big` 通常 Precocity（大）、`magna-precocity-big` 方阵 Precocity（大）、`odious-precocity-medium` 禁祸 Precocity（中）、`preemptive-barrier` Preemptive Barrier、`preemptive-blade` Preemptive Blade、`preemptive-wall` Preemptive Wall、`normal-primacy-medium` 通常 Primacy（中）、`magna-primacy-medium` 方阵 Primacy（中）、`normal-primacy-big` 通常 Primacy（大）、`magna-primacy-big` 方阵 Primacy（大）、`normal-primacy-big-ii` 通常 Primacy（大 II）、`magna-primacy-big-ii` 方阵 Primacy（大 II）、`normal-progression-medium` 通常进境（中）、`magna-progression-medium` 方阵进境（中）、`normal-progression-big` 通常进境（大）、`magna-progression-big` 方阵进境（大）、`odious-progression-big` 禁祸进境（大）、`odious-puncturing-small` 禁祸 Puncturing（小）、`quintessence` 伤害上限、`normal-refuge-small` 通常 Refuge（小）、`magna-refuge-small` 方阵 Refuge（小）、`normal-refuge-medium` 通常 Refuge（中）、`magna-refuge-medium` 方阵 Refuge（中）、`normal-restraint-small` 通常 Restraint（小）、`magna-restraint-small` 方阵 Restraint（小）、`normal-restraint-medium` 通常 Restraint（中）、`magna-restraint-medium` 方阵 Restraint（中）、`magna-sapience-medium` 方阵 Sapience（中）、`odious-sapience-small` 禁祸 Sapience（小）、`normal-sentence-small` 通常必杀（小）、`normal-sentence-medium` 通常必杀（中）、`normal-sentence-big` 通常必杀（大）、`magna-sentence-medium` 方阵必杀（中）、`odious-sentence-medium` 禁祸必杀（中）、`normal-spearhead-small` 通常 Spearhead（小）、`magna-spearhead-small` 方阵 Spearhead（小）、`normal-spearhead-medium` 通常 Spearhead（中）、`magna-spearhead-medium` 方阵 Spearhead（中）、`normal-stamina-small` 通常浑身（小）、`normal-stamina-medium` 通常浑身（中）、`normal-stamina-big` 通常浑身（大）、`normal-stamina-big-ii` 通常浑身（大 II）、`normal-stamina-ancestral` 通常浑身（六龙特大）、`magna-stamina-medium` 方阵浑身（中）、`magna-stamina-big` 方阵浑身（大）、`odious-stamina-small` 禁祸浑身（小）、`odious-stamina-big` 禁祸浑身（大）、`normal-stratagem-medium` 通常 Stratagem（中）、`normal-stratagem-big` 通常 Stratagem（大）、`strike` 普攻上限、`ex-supremacy-decimation-massive` EX Supremacy: Decimation（特大）、`magna-sweep-big` 方阵 Sweep（大）、`normal-tempering-small` 通常 Tempering（小）、`magna-tempering-small` 方阵 Tempering（小）、`normal-tempering-medium` 通常 Tempering（中）、`magna-tempering-medium` 方阵 Tempering（中）、`normal-tempering-big` 通常 Tempering（大）、`magna-tempering-big` 方阵 Tempering（大）、`odious-tempering-medium` 禁祸 Tempering（中）、`normal-trium-small` 通常三手（小）、`magna-trium-small` 方阵三手（小）、`normal-trium-medium` 通常三手（中）、`magna-trium-medium` 方阵三手（中）、`normal-trium-big` 通常三手（大）、`magna-trium-big` 方阵三手（大）、`normal-trium-big-ii` 通常三手（大 II）、`magna-trium-big-ii` 方阵三手（大 II）、`normal-trium-massive` 通常三手（特大）、`magna-trium-massive` 方阵三手（特大）、`odious-trium-small` 禁祸三手（小）、`odious-trium-medium` 禁祸三手（中）、`ex-true-supremacy-massive` EX True Supremacy（特大）、`normal-tyranny-big` 通常暴君（大）、`magna-tyranny-big` 方阵暴君（大）、`normal-tyranny-massive` 通常暴君（特大）、`magna-tyranny-massive` 方阵暴君（特大）、`odious-tyranny-big` 禁祸暴君（大）、`normal-verity-small` 通常技巧（小）、`magna-verity-small` 方阵技巧（小）、`normal-verity-medium` 通常技巧（中）、`magna-verity-medium` 方阵技巧（中）、`normal-verity-big` 通常技巧（大）、`magna-verity-big` 方阵技巧（大）、`normal-verity-big-ii` 通常技巧（大 II）、`magna-verity-big-ii` 方阵技巧（大 II）、`normal-verity-massive` 通常技巧（特大）、`magna-verity-massive` 方阵技巧（特大）、`normal-verve-medium` 通常 Verve（中）、`fixed-pact` 与伤加算、`fortitude` Fortitude、`persistence` Persistence、`craft` Craft、`impulse` Impulse、`maneuver` Maneuver、`spectacle` Spectacle、`marvel` Marvel、`fixed-crux` 奥义与伤加算、`initiation` Initiation、`quenching` Quenching、`exertion` Exertion、`surge` Surge、`blow` Blow、`blessing` Blessing、`ascendancy` Ascendancy、`dodge` Dodge、`calamity` EX Calamity、`grand-epic` EX Grand Epic、`vitiation` EX Vitiation、`vivification` EX Vivification、`execration` Execration、`guile` Guile、`trituration` 方阵 Trituration、`convergence` EX Convergence、`resonator` EX Resonator、`valuables` EX Valuables、`vitality` EX Vitality、`enforcement` EX Enforcement、`aramis` Aramis、`athos` Athos、`godstrike` Godstrike、`godflair` Godflair、`godheart` Godheart、`porthos` Porthos。
