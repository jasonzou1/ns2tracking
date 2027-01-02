# 还没做完的

[← 回到说明](../README.md)

这里记着剩下的事。顺序不代表先后，想先要哪个直接说。

## 1. 技能说明读得不对、没读到的

资料库里 687 个角色、2,049 把武器、325 个召唤石的效果是程序读英文说明得来的。读不懂的会写「没模拟」，下面这些是已经知道读错或读漏的。

### 读错了，要改

- **Abby**：奥义和 1 技能的「浑身」没有回合数，还多了一个没用的状态。
- **Eustace (Summer)**：1 技能「有 Splintered Cell 的队员」认不出来，那一段永远不生效。
- **Tanya (SSR)**：3 技能的「回合结束时」混进了状态的名字，条件永远不满足。
- **Narmaya (Holiday)**：被动「八方 8 级时的免死」混进了状态的名字。
- **Yngwie、Tikoh、Sevastien (SSR)、Sophia (水)、Sen (Valentine)、Freezie、Yngwie (Yukata)、Izuku**：只有一种形态的角色，形态状态没有接上。
- **Cerberus** 奥义「随机一个技能的间隔缩短」现在是全部缩短。
- **Extinction Blade、Extinction Blade Mk II、Heart of a Songbird、Atlantis**：「主角受到现在 HP 30% 的无属性伤害」算成了打敌人。
- **Michael、Nihuyvintae（召唤石）、Asuna Kagurazaka**：「敌人现在 HP 5% 的无属性伤害」没有按 HP 算。
- **Setekh**：「有小几率得到 100% 三连率」现在是一定得到。
- **Codex of Sanctity Verboten、Lumiel Gourmet、Metal Destroyer、Vegalta、Dante Alighieri、Shadowverse Gauntlet、Orologia**：有一段读得不对。

### 只写了「没模拟」，想做成真的生效

- 伤害随层数增加：Manamel (Halloween) 1 技能、Europa (Summer) 奥义。
- 敌人身上某个状态到了几级时，普攻附带的伤害。Percival (Grand) 灼伤 7 级以上的 1000% 伤害就是这种，没有它伤害会偏低很多。
- 形态切换：Narmaya、Dorothy and Claudia（含泳装）、Yuisis、Threo、Romeo。
- 随形态、次数变化的技能：Robomi、Tsubasa、Vira (风)、Feower。
- 「消耗全部某某」没写数量：Erika、Fraux、Percival (Grand)、Lecia (水)、Beatrix (土)、Kyojuro。
- 「按这个顺序依次发动」、写成表格的效果（Hades）、「选一种」写成 Options 的。
- 「下回合主角不能攻击」、「受到伤害时奥义槽上升」。
- 回复上限提升、反击的次数增加、对敌人「受伤就消失」的状态。
- 武器奥义和召唤的使用条件（角色技能的已经做了）。
- 写着「效果强化」但没说强化多少的 17 处，旁边已经写明内容的应该去掉。

### 要对照原文再看一遍的

Kurapika、Zooey、Magisa (Summer)、Tsubasa、Nectar、Kumbhira、Wamdus (Holiday)、Drang、Ms. Miranda、Sho、Sturm、Veight、Kou、Catherine、Cupitan、Sarunan、Vania、Chat Noir、Yurius、Shushuku、Golden Knight、Grimnir、Wamdus、Laguna (SSR)、Chrollo、Himiko Toga、Eahta、Arsene、Proto-Joya、Μ's Third-Years、Barawa and Sarya、Juri (SSR)、Altair (Holiday)、Vania and Malinda、Rimuru、Shinji & Unit 01、Aqours。

`skill_status_links` 那份表和读出来的结果，4,374 行一致，大约 1,000 行对不上，要逐个看是谁错。

## 2. 图片

- **没有在 Windows、Mac 上试过**。在 Linux 的 Chromium 上，从真的侧边栏里选文件夹、确认、导入都走通了，浏览器开着就能读，四种存法都读得出来。Windows 上文件可能被占用，要先复制一份；Windows 和 Mac 的复制命令、在选文件夹的窗口里怎么粘贴，都没有真的试过。
- 缓存很大（几百 MB）时要读多久没有试过。
- 练习场里的状态只有 28 种能自动换成游戏图标，其余用字。状态表里写着图标编号的，可以再补上几十种。侧边栏不受影响，游戏会给编号。
- 练习场里挑图片：粘贴截图、裁剪，还有敌人的动作图和副本小图，都还不能用。
- 换了扩展文件夹的位置，浏览器会当成另一个扩展，图片要重新导入。给扩展一个固定的编号可以解决，但是换编号的那一次，现在存的资料要先备份再恢复。

## 3. 练习场

- 主角的职业和 EX 技能没有资料。
- OD 和 Break 没有模拟。
- 一场同时打几个敌人，引擎支持，界面只能选一个。
- 「先用哪些技能」在队员很多、技能很多的时候算得有多快，没有量过。
- 路西法·零用的是攻略里较小的 HP 13.5 亿。自己打的那场是 80 亿，可以在「数值」里改。
- 总结里「再打 50 次」和「换运气打」说的是同一件事，要统一。

## 4. 没有写自动测试的

现在有 1,066 个自动测试，全部通过。下面这些是在浏览器里点过、或者只靠读代码确认的：

- 引擎：亢奋的等级、魅惑和恐惧和石化（敌人身上）、睡眠、昏睡、护盾挡不挡无属性伤害、回避和分身同时有、弱体免疫一次、免死之后、奥义槽 200% 连放两次、奥义要 200% 才能放的角色、反击次数和上限、攻击 DOWN 最多 50%、用一次就没的强化、消耗只付一次、复活药。
- 读说明：括号里的条件、各角色自己的状态、「这回合能再用一次」、「必须有某状态才能用」、随机挑一种、次数越多越强。
- 练习场的图片：状态换成哪个图标。
- 后台程序（service worker）没有单独的测试，只在浏览器里整体跑过。

## 5. 没有在浏览器里点过的

- 用自己的图片文件当某个角色的图。
- 只用键盘走完一整场（按钮能用回车，没有从头走到尾）。
- 练习场里资料太大、图片几千张时的速度。侧边栏试过 6,000 张，没有变慢。

## 6. 没有在真的游戏里核对过的

除了发来的两份战斗记录，其余都没有：

- 奥义槽 200% 时连放两次的先后、FC 打普通和不利属性的伤害、桑琪拉在后备时 FC 槽上限还加不加。
- 「无敌（1 回）」是不是挡住一整次行动；固定伤害是不是一律算无属性。
- 一回合能用两次的技能只用一次时，什么时候开始等待。
- 奥义连锁吃不吃与伤加算；特殊上限和普通上限怎么叠。
- 禁祸攻刃是不是单独的乘区；图标编号 02、03、04 的意思。
- 大部分战斗以外的页面格式（参考 Tarou 的代码写的）。
- 浏览器缓存里会留下哪些图。

## 7. 有了会更准的资料

- 角色、武器、召唤石的**游戏编号**（gbf.wiki 上的 `id`）和**日文名**：有了就能直接对上游戏里的东西和图片。现在武器和召唤石只能用英文名找。
- **主角的职业技能和 EX 技能**表。
- 武器技能倍率表里「方阵必杀（中）」那一行，奥义上限和奥义伤害一模一样（2.5 / 7 / 9.5%），像是抄错了。
- 这 11 个角色的 HP 混进了脚注的「4」，程序自动去掉了，麻烦看一眼对不对：Utsusemi、Vaseraga (Fire)、Veight (Wind)、Volenna (SSR)、Will (SSR)、Yaia (SSR)、Yggdrasil (Wind)、You、Yuel and Societte、Zehek (SSR)、Zeta (Water)。
- 更多战斗记录（「设置」里的诊断文件），尤其是没打过的 Boss。

## 8. 想过但没开始的功能

开场体检（队伍和技能有没有准备好）、打完复盘、自动排轴（照 Boss 的时间轴安排每回合用什么）。要哪个再做。
