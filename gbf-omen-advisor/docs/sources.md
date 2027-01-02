# 资料来源

[← 回到说明](../README.md)

## 角色、武器、召唤石

整理自 [Granblue Fantasy Wiki](https://gbf.wiki/)，许可是 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)。改了什么、怎么找到原页面，写在 [`src/data/wiki/LICENSE.md`](../src/data/wiki/LICENSE.md)。

状态叠不叠加（幻影、护盾、高扬、再生、减伤等）来自同一个网站的状态页面，也是玩家手动抄下来的表格。

## Boss 的预兆

预兆的条件、时机和倍数整理自下面这些站点，只取用事实，说明文字和译名是自己写的。几处说法不一时，取多数来源一致的，并参考了 2026 年 2 月的平衡调整公告。

- [Granblue Fantasy Wiki](https://gbf.wiki/)：[Battle System 2.0](https://gbf.wiki/Battle_System_2.0) 和各 Boss 的页面
- [GameWith グラブル攻略](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/)
- [神ゲー攻略 グラブル](https://kamigame.jp/グラブル/)
- [GBF Guide](https://gbfguide.com/)：用来交叉核对

## 伤害公式和数值

伤害公式、衰减线、武器技能的数值和敌人的防御值整理自下面这些页面。公式用其中公开的计算例子核对过，算出来的数字一致。

- gbf.wiki：[Damage Formula](https://gbf.wiki/Damage_Formula)、[Damage Cap](https://gbf.wiki/Damage_Cap)、[Supplemental Damage](https://gbf.wiki/Supplemental_Damage)、[DEF Down](https://gbf.wiki/DEF_Down)、[Charge Attack](https://gbf.wiki/Charge_Attack)、[Advanced Grids](https://gbf.wiki/Advanced_Grids)
- 伤害公式：resoleil 的[总论](https://resoleil.hatenablog.com/entry/2020/08/06/201436)、[普攻篇](https://resoleil.hatenablog.com/entry/2020/11/07/194000)、[技能篇](https://resoleil.hatenablog.com/entry/2021/01/10/020000)，[グラメモ](https://guramemo.blog.jp/archives/9708512.html)、[mukuro](https://note.com/mukuro_88/n/n53d39aaaf331)、[diary-039](https://diary-039.com/entry/2025/01/15/granblue_damage)、[gbfcalc](https://gbfcalc.com/formula)
- 衰减线：[神ゲー攻略](https://kamigame.jp/%E3%82%B0%E3%83%A9%E3%83%96%E3%83%AB/%E3%82%B2%E3%83%BC%E3%83%A0%E7%9F%A5%E8%AD%98/%E3%83%80%E3%83%A1%E3%83%BC%E3%82%B8%E6%B8%9B%E8%A1%B0.html)；技能的衰减线是 soufflex 的[検証まとめ](https://docs.google.com/spreadsheets/d/1SUhqwiq3UC7ba7jh22s0mhHJ_33Zi443aRywe-CmURQ/edit#gid=0)（从[かなたあああ的文章](https://note.com/kanataaaagbf/n/nb9cf64f9a747)找到），和[きくまろ](https://kikumarogaming.com/granbluefantasy-damegecaplist)、[greatsundome](https://greatsundome.hatenablog.com/entry/2015/10/07/114737)对照过。没有实测数据的上限，拿最接近的一条按比例缩放
- 整个公式用 kaoyu213 的 [gbf-damage-engine](https://github.com/kaoyu213/gbf-damage-engine) 又对过一遍（只参考它写的规则和实测数值，没有用它的代码）。攻击力、乘区、属性、防御、普攻和技能的衰减线、连锁的比例、追击和与伤加算都一致；照它改正的有单次伤害封顶、特殊奥义上限只推封顶、「受到的伤害 UP」的位置、各种与伤提升相加、连锁先加再乘，242 万、290 万、337 万三种奥义和「攻击大幅 UP」时普攻的衰减线。「对全部伤害的和只对普攻的与伤提升也是相加」只有它这样写，没有找到第二个来源
- 角色页上技能参数的意思（`type`、`param_min`、`frequency`、`damage_limit1` 等等）和 12 条技能衰减线也参考了 [gbf-damage-engine](https://github.com/kaoyu213/gbf-damage-engine)
- 单次伤害封顶是 660 万还是 1310 万：[神ゲー攻略](https://kamigame.jp/%E3%82%B0%E3%83%A9%E3%83%96%E3%83%AB/%E3%82%B2%E3%83%BC%E3%83%A0%E7%9F%A5%E8%AD%98/%E3%83%80%E3%83%A1%E3%83%BC%E3%82%B8%E6%B8%9B%E8%A1%B0.html)、gbf.wiki 的 [Damage Cap](https://gbf.wiki/Damage_Cap)。它们只按种类写，没写到的 Boss 当作不知道
- 敌人的防御值：[神ゲー攻略](https://kamigame.jp/%E3%82%B0%E3%83%A9%E3%83%96%E3%83%AB/%E3%82%AF%E3%82%A8%E3%82%B9%E3%83%88/%E3%83%9E%E3%83%AB%E3%83%81%E3%83%90%E3%83%88%E3%83%AB/%E9%98%B2%E5%BE%A1%E5%80%A4%E4%B8%80%E8%A6%A7.html)、[GameWith](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/353532)
- 武器技能的数值：GameWith 的[武器技能一览](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/255060)、[浑身](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/298046)、[背水](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/301895)、[上限 UP](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/302426)
- 编成页的合计和预测伤害包含什么：GameWith 的[武器技能合计显示](https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/292037)、[naruosan](https://naruosan.com/3329/)

## 编队页和召唤石

- 编队页上哪个栏位是武器、召唤石、主角的立绘：[Tarou](https://github.com/Waaatanuki/Chrome-Extension-Tarou) 和 MizaGBF 的 [GBFPIB](https://github.com/MizaGBF/GBFPIB)（MIT 许可）。只参考了栏位的意思，没有用它们的代码，也没有用真的编队页核对过
- 只有副加护的那 2 格：不加攻击力和 HP、不能召唤，同一种的副加护不重复算，来自[神ゲー攻略](https://kamigame.jp/%E3%82%B0%E3%83%A9%E3%83%96%E3%83%AB/%E5%8F%AC%E5%96%9A%E7%9F%B3/index-%E3%82%B5%E3%83%96%E5%8A%A0%E8%AD%B7.html)

## 图片、缓存和战斗动画

- 浏览器的缓存有多大、满了怎么删、怎么改大：Chromium 的源代码 [cache_util.cc](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/disk_cache/cache_util.cc)、[chrome_command_line_pref_store.cc](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/prefs/chrome_command_line_pref_store.cc)、[profile_network_context_service.cc](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/net/profile_network_context_service.cc)
- 图片放在哪里、怎么起名：[Tarou](https://github.com/Waaatanuki/Chrome-Extension-Tarou)；剧情立绘的文件夹来自 [The Spriters Resource](https://www.spriters-resource.com/mobile/granbluefantasy) 上的说明
- 战斗动画的文件格式、起名和摆放的位置：MizaGBF 的 [GBFAP](https://github.com/MizaGBF/GBFAP)（MIT 许可）和 Waaatanuki 的 [gbf-character-animation](https://github.com/Waaatanuki/gbf-character-animation)。解释器和播放器是自己写的，没有用它们的代码；核对画面时用了 GBFAP 自带的示例人物和 [CreateJS](https://createjs.com/) 1.0.0，这些都没有放进扩展
- 服务器上有哪些动画、谁和谁共用、每样东西在游戏里是几号：GBFAP 的 `json/data.json`，许可和怎么生成的见 [`src/data/game/LICENSE.md`](../src/data/game/LICENSE.md)
- 本地缓存工具的文件夹长什么样：[GBF-Accelerator](https://github.com/Sagisawa/GBF-Accelerator)，只看了说明和存文件的规则；它能接着用 ACGPower 的缓存，ACGPower 的文件夹也是从那里知道的
- 有没有现成的完整缓存：岛风GO 的[缓存包](https://daofeng.gowincg.com/Index/gameCache)（没有碧蓝幻想）和[证书说明](https://daofeng.gowincg.com/ShimakazeGo/aboutCert)
- 解压：[RFC 7932](https://www.rfc-editor.org/rfc/rfc7932)（Brotli，词表取自它的附录，许可写在 [`src/data/brotli-words.js`](../src/data/brotli-words.js) 开头）、[RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)（Zstandard）
