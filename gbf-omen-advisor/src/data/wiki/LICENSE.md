# 这个文件夹里的资料从哪里来

`characters.js`、`weapons.js`、`summons.js`、`skills.js` 整理自 [Granblue Fantasy Wiki（gbf.wiki）](https://gbf.wiki)，
原作者是 gbf.wiki 的编辑者们。前三个文件里，每个条目的 `id` 就是它在 gbf.wiki 上的页面名，`https://gbf.wiki/<id>` 可以打开原页面；
`skills.js` 是武器技能的效果量表，`kind` 是技能在 gbf.wiki 上的页面名。

- **许可**：[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)（署名－非商业性使用－相同方式共享）。
  这个文件夹里的数据文件沿用同样的许可：可以转载和修改，但要注明出处、不能商用、改过的版本要用同样的许可。
- **做过的改动**：角色、武器、召唤石只收录 SSR；由扩展的使用者把页面抄成表格，再由 `tools/build-library.mjs` 挑出需要的栏位、统一写法、
  修掉抄进 HP 里的脚注编号。效果说明保留英文原文，可能漏抄或抄错，以游戏内的显示为准。
- 游戏内的名称、文字和数值的权利属于 Cygames, Inc.。这个扩展是玩家自制的工具，和 Cygames、gbf.wiki 都没有关系。
