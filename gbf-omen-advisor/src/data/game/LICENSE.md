# 这个文件夹里的资料从哪里来

`motions.js`（游戏的图片服务器上有哪些战斗动画）和 `ids.js`（资料库里的角色、武器、召唤石在游戏里是几号）整理自
MizaGBF 的 [GBFAP](https://github.com/MizaGBF/GBFAP)，用的是里面的 `json/data.json`，由 `tools/build-files.mjs` 生成。
只有文件名和编号，没有图片、动画本身，也没有用它的代码。

GBFAP 的许可：

> The MIT License (MIT)
>
> Permission is hereby granted, free of charge, to any person obtaining a
> copy of this software and associated documentation files (the "Software"),
> to deal in the Software without restriction, including without limitation
> the rights to use, copy, modify, merge, publish, distribute, sublicense,
> and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
> OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
> FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
> DEALINGS IN THE SOFTWARE.

`ids.js` 左边的名字是 [gbf.wiki](https://gbf.wiki) 的页面名，只用来和资料库对上号，见 [`../wiki/LICENSE.md`](../wiki/LICENSE.md)。
游戏内的名称、图片和动画的权利属于 Cygames, Inc.。
