# Nintendo Zelda 预订追踪器

监控 [Nintendo Store 加拿大 Zelda 角色页](https://www.nintendo.com/en-ca/store/character/zelda/#products)，
页面现在打不开（404 / 未上线），**一旦能打开并出现预订按钮，立刻给你发邮件**。

- 每 5-10 秒随机检查一次（随机是为了不被当成爬虫）
- 上架后**连发 5 封提醒**（每 10 分钟一封），防止你漏看第一封
- 页面内容有变化但还没出现预订按钮时，也会发一封"注意一下"的邮件
- 每 24 小时发一封心跳邮件，让你知道程序还活着
- 连续 30 分钟抓不到页面（被限流 / 断网）会告警
- 状态存在 `state.json`，程序重启不会重复通知

---

## 快速开始

```bash
# 1. 装依赖
pip install -r requirements.txt

# 2. 配置邮箱
cp config.example.env .env
# 用编辑器打开 .env，填 SMTP_PASSWORD（见下面「Gmail 应用专用密码」）

# 3. 先测一下邮件能不能发出去
python3 zelda_tracker.py --test-email

# 4. 开始追踪（前台运行，Ctrl-C 停止）
python3 zelda_tracker.py
```

### Gmail 应用专用密码

Gmail **不能用登录密码**发信，必须生成 16 位应用专用密码：

1. 打开 <https://myaccount.google.com/security>，先开启「两步验证」
2. 打开 <https://myaccount.google.com/apppasswords>，创建一个应用密码
3. 把生成的 16 位密码（去掉空格）填进 `.env` 的 `SMTP_PASSWORD`

QQ 邮箱 / 163 用「授权码」，配置示例见 `config.example.env` 里的注释。

---

## 怎么确认它还在跑

正常启动后，最下面会有一行**每次检查都实时刷新**的状态：

```
[2026-09-08 17:47:32] 状态变化: unknown -> closed（HTTP 404）
[17:47:37] #12 closed | HTTP 404 | 已运行 1m03s | 7s 后再查
```

`#12` 是累计检查次数，只要这个数字在涨就说明一切正常。程序会一直循环到你按
Ctrl-C 为止，页面没开放时**不会**给你发邮件打扰。

> 注意：带 `--once` 参数是「只查一次就退出」的调试模式，看完结果自己退出属于正常行为。
> 长期盯着要用不带参数的 `python zelda_tracker.py`。

---

## 后台长期运行

### 方式一：nohup（最简单）

```bash
nohup python3 zelda_tracker.py >> tracker.out 2>&1 &
echo $! > tracker.pid          # 记下进程号
tail -f tracker.log            # 看日志
kill $(cat tracker.pid)        # 停止
```

### 方式二：systemd（Linux，开机自启 + 崩溃自动重启，推荐）

```bash
sudo cp zelda-tracker.service /etc/systemd/system/
sudo nano /etc/systemd/system/zelda-tracker.service   # 改 User 和路径
sudo systemctl daemon-reload
sudo systemctl enable --now zelda-tracker
journalctl -u zelda-tracker -f                        # 看日志
```

### 方式三：macOS

用 `nohup` 就行；或者装 `caffeinate` 防止睡眠：

```bash
caffeinate -is nohup python3 zelda_tracker.py >> tracker.out 2>&1 &
```

> ⚠️ 电脑睡眠 / 关机时程序不会跑。如果要 7×24 稳定盯着，建议丢到一台常年开机的
> 机器或者便宜的 VPS 上跑。

---

## 命令行参数

| 参数 | 作用 |
| --- | --- |
| （无参数） | 正常启动，循环追踪 |
| `--once` | 只检查一次并打印判定结果，不发邮件（用来调试关键词） |
| `--test-email` | 发一封测试邮件，验证 SMTP 配置 |
| `--status` | 打印当前保存的状态 |
| `--reset` | 清空状态，重新开始追踪（改完配置想重新通知时用） |
| `--env 路径` | 指定配置文件，默认 `./.env` |

---

## 它是怎么判断"已经开放预订"的

每次抓取后给页面一个判定：

| 判定 | 条件 | 行为 |
| --- | --- | --- |
| `closed` | HTTP 404/410，或页面里有 `page not found`、`coming soon` 等字样 | 继续等 |
| `open` | HTTP 200 **且**页面里出现 `pre-order` / `add to cart` / `CA$xx.xx` 等 | 🎉 立刻发邮件 |
| `maybe` | HTTP 200，但两类关键词都没命中；或页面正文相对基线有变化 | 发一封"页面有变化"提醒 |
| `unreachable` | 网络错误、403/429、5xx | 指数退避重试，不下结论 |

关键词都可以在 `.env` 里用 `OPEN_PATTERNS` / `CLOSED_PATTERNS` 改（逗号分隔的正则）。
建议先跑 `python3 zelda_tracker.py --once` 看看现在页面返回什么，再决定要不要调。

### 关于 JS 渲染

这个页面是前端渲染的单页应用，`requests` 抓到的是初始 HTML。好在：

- **页面从"打不开"变成"打得开"** 这个信号在初始 HTML 里就能看到（404 → 200），
  这正是你要的"预订开了"的第一时间信号；
- 商品数据通常也会内嵌在初始 HTML 的 `<script>` 里，关键词匹配是对**整份原始 HTML**
  做的，所以内嵌 JSON 里的 `"preorder"`、价格等同样能被命中。

如果发现 Nintendo 改成纯客户端加载、抓不到任何商品信息，可以在 `.env` 的
`WATCH_URLS` 里再加一个后端接口地址（逗号分隔），多个地址里任意一个判定为 `open`
就会触发通知。

### 如果被 403 挡住

高频访问有可能被 CDN 限流。程序已经做了：浏览器 UA、随机间隔、失败指数退避
（最多 5 分钟）。如果连续 30 分钟抓不到，会发一封告警邮件告诉你。真被封了的话，
把 `MIN_INTERVAL` / `MAX_INTERVAL` 调大（比如 20 / 40 秒）通常就好了。

---

## 文件说明

```
zelda_tracker.py       主程序
config.example.env     配置模板（复制成 .env 使用）
requirements.txt       依赖
zelda-tracker.service  systemd 服务示例
state.json             运行时状态（自动生成，已 gitignore）
tracker.log            运行日志（自动生成，已 gitignore）
```

`.env` 里有你的邮箱密码，已经在 `.gitignore` 里，不会被提交。
