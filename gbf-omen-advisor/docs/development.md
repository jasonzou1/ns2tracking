# 开发说明

[← 回到说明](../README.md)

没有依赖，也不用构建，改完在 `chrome://extensions` 里刷新扩展即可。跑测试需要 Node.js 20 或更新的版本：

```bash
npm test
```

其中 `test/read-only.test.js` 守着「只读」这条底线：代码里出现发请求、模拟点击、改动游戏页面，或者清单里多申请了权限，测试都会失败。

## 数据怎么走

1. `src/content/page-hook.js` 在游戏页面里挂一个 jQuery 的 `ajaxSuccess` 监听。游戏自己的请求成功之后，把返回的原文抄一份交给 `bridge.js`，再交给后台。要看哪些地址写在这个文件开头，不在里面的一概不看。
2. `src/background/service-worker.js` 把这份数据交给 `src/core/` 里的各个部分，算出新的资料，存进 `chrome.storage`。
3. `src/panel/` 从 `chrome.storage` 里读出来显示。玩家在面板上的操作发回后台，由后台改。

`src/core/` 里全是普通的函数，不碰浏览器，所以能直接在 Node 里测试。

练习场不走这条路：它只从 `chrome.storage` 里读后台存好的角色和编队，自己的编队存在 `practice` 里，资料包存在 IndexedDB 里。规则和假设见[练习场是怎么算的](practice.md)，还没做完的见 [todo.md](todo.md)。

## 图片

玩家选中浏览器的缓存文件夹，`src/core/cache/` 认出几种缓存的格式，挑出用得到的图，`src/images/` 存进 IndexedDB。侧边栏和练习场共用这一份，一边导入了，另一边马上会更新。

`src/core/` 里的页面内容只说「这是什么种类、可能是哪几个编号」（`pictures.js`），有没有这张图、怎么显示由 `src/panel/game-image.js` 管。一张都没有时，页面和只有文字时完全一样，所以新加内容不用另外处理没有图片的情况。

网页上的 `<img>` 用不了游戏页面的缓存：浏览器按网站把缓存分开，扩展里写游戏的图片地址会重新下载一遍，所以走的是导入这条路。

缺的图可以向游戏的图片服务器要，这是整个插件唯一会联网的地方，要守住几条：

- 只有 `src/images/server.js` 里写着地址，清单的安全策略也只放行它，而且只能当图片显示（`connect-src` 仍然是 `'none'`）。`test/read-only.test.js` 守着这几条。
- 开关存在 `chrome.storage.local` 的 `pictures` 里，默认关着；关着的时候一个请求都不会有。
- 本机有的不去要，快要看到的才去要，要不到的这次就不再要。每种图在服务器上的位置见 `image-key.js` 的 `pathOf` 和 `on-server.js`。

## 版面

一栏、两栏还是三栏，看面板有多宽、字有多大，写在样式的 `@container` 里。战斗页自己排（`pages.css` 的「战斗」），其他页由 `src/panel/columns.js` 把卡片分到各栏。卡片也是一个 `@container`，里面的表格要不要折行，看的是卡片有多宽，不是面板有多宽。

## 更新资料

| 想改什么 | 改哪里 |
| --- | --- |
| Boss 的预兆、应对、译名 | `src/data/bosses/`，写法见 `src/data/notation.js` 开头的说明。测试会检查每一条的格式，并确认它在对应的局面里认得出来 |
| 敌人的防御值、单次伤害封顶 | `src/data/boss-defense.js`、`src/data/boss-ceiling.js` |
| 角色、武器、召唤石、武器技能的数值 | 不要手改 `src/data/wiki/` 里的文件，重新生成，见下面 |
| 武器技能各档叫什么、怎么叠加 | `src/core/damage/skill-kinds.js` |
| 角色的日文名 | `src/data/japanese-names.js` |
| 练习场里 Boss 的属性、CT、普攻、特殊机制 | `src/data/boss-profiles.js`，写法和[资料包](practice-pack.md)一样。数值是假设的要写进 `notes` |
| 练习场里有哪些状态、各有什么用 | `src/core/practice/status-book.js` |

这些资料由四份表格生成，栏位和 gbf.wiki 页面上的一样，只更新其中几份也可以：

```bash
node tools/build-library.mjs characters.csv weapons.csv summons.csv weapon_skill_multipliers.csv
```

它会列出看着不对的地方（比如 HP 里混进了脚注的编号）。每个条目占一行，看改动就知道更新了什么。许可见 [`src/data/wiki/LICENSE.md`](../src/data/wiki/LICENSE.md)。

## 文件

```
src/content/               在游戏页面里监听返回的数据（只读），转交给后台
src/background/            后台：更新资料、学习、计算、保存
src/core/battle-state.js   战斗状态
src/core/scenario.js       从战斗回放统计打出了什么
src/core/omen-parser.js    认解除条件
src/core/omen-comment.js   读预兆说明里写的伤害
src/core/status-names.js   记住状态叫什么、有什么用
src/core/protection.js     哪些状态能挡伤害
src/core/gained.js         身上的增益是哪个技能给的、还剩几回合
src/core/buff-kinds.js     认出是哪种增益
src/core/gifts.js          一个技能会给我方什么
src/core/buff-checks.js    一样增益现在有没有用：已经有了、装不下、用不上
src/core/buff-advice.js    增益技能该不该按
src/core/foe-guard.js      敌人身上的无敌、回避，打不打得进去
src/core/progress.js       每条条件还差多少
src/core/skill-parser.js   从说明文字认技能效果
src/core/learner.js        从实战结果学习
src/core/omen-book.js      记住每个敌人出现过的预兆
src/core/solver.js         找代价最小的方案
src/core/guide.js          把敌人和预兆跟攻略对上号
src/core/incoming.js       预计不解会受到多少伤害
src/core/upcoming.js       推算接下来的预兆
src/core/strategy.js       决定解还是扛、留哪些技能
src/core/translate.js      翻译日文的效果说明
src/core/briefing.js       攻略相关的面板内容
src/core/outlook.js        预测这回合能打出多少伤害
src/core/advisor.js        整理成战斗页的建议
src/core/party.js          读编队页，记住角色有哪些技能
src/core/battle-party.js   没看过编队页时，从战斗数据里拼出现在的队伍
src/core/party-view.js     编队页的内容、两支队伍比较
src/core/damage/           伤害计算：公式、上限、多回合模拟、反推倍率、配队和比较
src/core/library/          资料库：读懂英文说明、和游戏里的角色对上号
src/core/pages/            战斗以外的页面，每种资料一个文件，index.js 是总表；current.js 记着现在用的是哪支队伍
src/core/record/           战斗记录：每回合做了什么、每个人打了多少
src/core/practice/         练习场：资料格式、编队、提示、文字说明
src/core/practice/battle/  练习场的战斗引擎：给它编队和种子，一条指令得出下一个战况
src/core/pictures.js       每样东西该用游戏里的哪张图
src/core/cache/            从浏览器的缓存文件里找游戏图片，guide.js 是给玩家看的导入说明，on-server.js 说缺的图在服务器上是哪张
src/data/bosses/           各 Boss 的攻略
src/data/wiki/             角色、武器、召唤石的资料，整理自 gbf.wiki
src/data/                  防御值、武器技能、神器技能、日文名等
src/images/                图片：存取、向服务器要，和导入用的卡片（侧边栏、练习场共用）
src/panel/                 侧边栏：panel.js 是入口，render-*.js 是这回合怎么打
src/panel/game-image.js    显示图片，没有时用字代替
src/panel/columns.js       拉宽之后分栏
src/panel/window.js        单独的窗口
src/panel/calculator/      计算页
src/panel/pages/           各页，battle.js 是战斗页，battle-data.js 是上面的战斗数据
src/practice/              练习场的页面：setup/ 是编队，battle/ 是战斗，materials.js 导入图片和资料包
tools/build-library.mjs    由表格生成 src/data/wiki/
```
