#!/usr/bin/env python3
"""Nintendo Store 页面上架追踪器 / Nintendo Store page availability tracker.

每隔几秒（默认 5-10 秒随机）抓取一次目标页面，判断页面状态：

    unreachable -> 网络错误 / 被拦截 / 5xx，不算结论，只退避重试
    closed      -> 404、410 或页面里出现 "page not found" 之类的字样
    open        -> 页面 200 且命中 "pre-order / add to cart / 加入购物车" 等关键词
    maybe       -> 页面 200，但既没命中上架关键词也没命中未上线关键词，
                   或者可见内容相对基线发生了明显变化

一旦状态从非 open 变成 open（或出现 maybe 级别的变化），立刻发邮件通知，
之后按固定间隔重复提醒若干次，避免一封邮件被漏看。

用法见 README.md。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import smtplib
import ssl
import sys
import time
import traceback
from dataclasses import dataclass, field
from datetime import datetime
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path
from typing import Any

try:
    import requests
except ImportError:  # pragma: no cover
    sys.exit("缺少依赖 requests，请先运行: pip install -r requirements.txt")


HERE = Path(__file__).resolve().parent

DEFAULT_URL = "https://www.nintendo.com/en-ca/store/character/zelda/"

# 命中任意一条 => 认为页面已经上架 / 可以下单
DEFAULT_OPEN_PATTERNS = [
    r"pre-?order",
    r"pre-?purchase",
    r"pr[ée]commande",
    r"add to cart",
    r"ajouter au panier",
    r"buy\s+(now|digital)",
    r"in\s+stock",
    r"\bCA\$\s?\d",
    r"\$\d+\.\d{2}",
]

# 命中任意一条 => 认为页面还没上线
DEFAULT_CLOSED_PATTERNS = [
    r"page\s+not\s+found",
    r"page\s+introuvable",
    r"we\s+can'?t\s+find\s+(that|the)\s+page",
    r"404\s*[-–:]?\s*not\s+found",
    r"no\s+results\s+found",
    r"aucun\s+r[ée]sultat",
    r"coming\s+soon",
    r"bient[ôo]t\s+disponible",
]

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-CA,en;q=0.9,zh-CN;q=0.8",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "Upgrade-Insecure-Requests": "1",
}

SCRIPT_STYLE_RE = re.compile(r"(?is)<(script|style|noscript)\b.*?</\1>")
TAG_RE = re.compile(r"(?s)<[^>]+>")
WS_RE = re.compile(r"\s+")


# --------------------------------------------------------------------------- #
# 配置
# --------------------------------------------------------------------------- #

def load_dotenv(path: Path) -> None:
    """极简 .env 解析：KEY=VALUE，# 开头是注释。不覆盖已有的环境变量。"""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def env_str(key: str, default: str = "") -> str:
    return os.environ.get(key, default).strip()


def env_int(key: str, default: int) -> int:
    try:
        return int(env_str(key) or default)
    except ValueError:
        return default


def env_float(key: str, default: float) -> float:
    try:
        return float(env_str(key) or default)
    except ValueError:
        return default


def env_bool(key: str, default: bool) -> bool:
    value = env_str(key).lower()
    if not value:
        return default
    return value in {"1", "true", "yes", "on", "y"}


def env_list(key: str, default: list[str]) -> list[str]:
    raw = env_str(key)
    if not raw:
        return list(default)
    return [item.strip() for item in re.split(r"[,\n]", raw) if item.strip()]



PLACEHOLDER_HINTS = ("在这里填", "填这里", "your", "xxxx", "changeme", "change_me", "app_password", "应用专用密码")


def normalize_app_password(password: str) -> str:
    """Google 展示的应用专用密码形如 "abcd efgh ijkl mnop"，把空格去掉。

    只在「去掉空白后正好是 16 位字母数字」时才动手，避免误伤别的邮箱里真的
    含空格的密码。
    """
    squeezed = re.sub(r"\s+", "", password)
    if squeezed != password and len(squeezed) == 16 and squeezed.isalnum():
        return squeezed
    return password


def check_password(password: str) -> list[str]:
    """把「密码没填对」这类问题在连 SMTP 之前就说清楚。

    smtplib 会把 "\0用户名\0密码" 按 ASCII 编码，密码里只要有一个中文字符就会
    抛 UnicodeEncodeError，报错信息里只有一个字节偏移量，很难看懂。
    """
    problems = []
    try:
        password.encode("ascii")
    except UnicodeEncodeError:
        bad = "".join(sorted({ch for ch in password if ord(ch) > 127}))[:20]
        problems.append(
            f"SMTP_PASSWORD 里有非 ASCII 字符（{bad}）——邮箱密码不可能含中文或全角符号。"
            "多半是 .env 里那行还是模板占位文字，没换成真正的 16 位应用专用密码。"
        )
        return problems

    if len(password) == 16 and password.isalnum():
        return problems  # 已经是应用专用密码该有的样子

    lowered = password.lower()
    if any(hint in lowered for hint in PLACEHOLDER_HINTS):
        problems.append(
            f"SMTP_PASSWORD 看起来还是占位文字（{password[:24]}），请换成真正的应用专用密码。"
        )
    return problems


@dataclass
class Config:
    urls: list[str] = field(default_factory=lambda: [DEFAULT_URL])
    min_interval: float = 5.0
    max_interval: float = 10.0
    timeout: float = 15.0

    open_patterns: list[str] = field(default_factory=lambda: list(DEFAULT_OPEN_PATTERNS))
    closed_patterns: list[str] = field(default_factory=lambda: list(DEFAULT_CLOSED_PATTERNS))
    alert_on_change: bool = True
    change_alert_cooldown_min: float = 30.0

    repeat_alerts: int = 5
    repeat_every_min: float = 10.0

    heartbeat_hours: float = 24.0
    failure_alert_min: float = 30.0
    max_backoff: float = 300.0

    smtp_host: str = ""
    smtp_port: int = 465
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_ssl: bool = True
    smtp_starttls: bool = False
    mail_from: str = ""
    mail_to: list[str] = field(default_factory=list)

    state_file: Path = HERE / "state.json"
    log_file: Path = HERE / "tracker.log"

    @classmethod
    def from_env(cls) -> "Config":
        smtp_port = env_int("SMTP_PORT", 465)
        cfg = cls(
            urls=env_list("WATCH_URLS", [DEFAULT_URL]),
            min_interval=env_float("MIN_INTERVAL", 5.0),
            max_interval=env_float("MAX_INTERVAL", 10.0),
            timeout=env_float("HTTP_TIMEOUT", 15.0),
            open_patterns=env_list("OPEN_PATTERNS", DEFAULT_OPEN_PATTERNS),
            closed_patterns=env_list("CLOSED_PATTERNS", DEFAULT_CLOSED_PATTERNS),
            alert_on_change=env_bool("ALERT_ON_CHANGE", True),
            change_alert_cooldown_min=env_float("CHANGE_ALERT_COOLDOWN_MIN", 30.0),
            repeat_alerts=env_int("REPEAT_ALERTS", 5),
            repeat_every_min=env_float("REPEAT_EVERY_MIN", 10.0),
            heartbeat_hours=env_float("HEARTBEAT_HOURS", 24.0),
            failure_alert_min=env_float("FAILURE_ALERT_MIN", 30.0),
            max_backoff=env_float("MAX_BACKOFF", 300.0),
            smtp_host=env_str("SMTP_HOST"),
            smtp_port=smtp_port,
            smtp_user=env_str("SMTP_USER"),
            smtp_password=env_str("SMTP_PASSWORD"),
            smtp_ssl=env_bool("SMTP_SSL", smtp_port == 465),
            smtp_starttls=env_bool("SMTP_STARTTLS", smtp_port in (587, 25)),
            mail_from=env_str("MAIL_FROM") or env_str("SMTP_USER"),
            mail_to=env_list("MAIL_TO", []),
        )
        if env_str("STATE_FILE"):
            cfg.state_file = Path(env_str("STATE_FILE")).expanduser()
        if env_str("LOG_FILE"):
            cfg.log_file = Path(env_str("LOG_FILE")).expanduser()
        if cfg.max_interval < cfg.min_interval:
            cfg.max_interval = cfg.min_interval
        cfg.smtp_password = normalize_app_password(cfg.smtp_password)
        return cfg

    def validate_mail(self) -> list[str]:
        problems = []
        if not self.smtp_host:
            problems.append("SMTP_HOST 未设置")
        if not self.smtp_user:
            problems.append("SMTP_USER 未设置")
        if not self.smtp_password:
            problems.append("SMTP_PASSWORD 未设置（Gmail 需要应用专用密码，不是登录密码）")
        else:
            problems.extend(check_password(self.smtp_password))
        if not self.mail_to:
            problems.append("MAIL_TO 未设置")
        return problems


# --------------------------------------------------------------------------- #
# 日志
# --------------------------------------------------------------------------- #

class Logger:
    def __init__(self, path: Path | None):
        self.path = path
        self._status_open = False
        if path:
            path.parent.mkdir(parents=True, exist_ok=True)

    def status(self, message: str) -> None:
        """原地刷新的一行状态，让人一眼看出程序还在跑。

        只输出到屏幕，不写日志文件——每 5 秒一行的话日志一天就几万行了。
        """
        stamp = datetime.now().strftime("%H:%M:%S")
        sys.stdout.write("\r" + f"[{stamp}] {message}".ljust(110)[:110])
        sys.stdout.flush()
        self._status_open = True

    def __call__(self, message: str) -> None:
        if self._status_open:
            sys.stdout.write("\n")
            self._status_open = False
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        line = f"[{stamp}] {message}"
        print(line, flush=True)
        if self.path:
            try:
                with self.path.open("a", encoding="utf-8") as handle:
                    handle.write(line + "\n")
            except OSError:
                pass


# --------------------------------------------------------------------------- #
# 页面检查
# --------------------------------------------------------------------------- #

@dataclass
class CheckResult:
    url: str
    verdict: str            # "open" | "closed" | "maybe" | "unreachable"
    status: int | None
    detail: str
    matched: list[str]
    text_hash: str
    excerpt: str


def visible_text(html: str) -> str:
    """把 HTML 压成可见文本，用来做稳定的内容指纹。

    去掉 <script>/<style>：SPA 页面里的这些块含有构建号、nonce 等每次都变的内容，
    留着的话内容指纹永远在变。关键词匹配仍然是对原始 HTML 做的。
    """
    stripped = SCRIPT_STYLE_RE.sub(" ", html)
    stripped = TAG_RE.sub(" ", stripped)
    stripped = (
        stripped.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", '"')
        .replace("&#x27;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
    )
    return WS_RE.sub(" ", stripped).strip()


def find_matches(haystack: str, patterns: list[str]) -> list[str]:
    hits = []
    for pattern in patterns:
        try:
            match = re.search(pattern, haystack, re.IGNORECASE)
        except re.error:
            continue
        if match:
            hits.append(f"{pattern} -> {match.group(0)[:60]}")
    return hits


def check_url(session: requests.Session, url: str, cfg: Config) -> CheckResult:
    try:
        response = session.get(
            url,
            headers=BROWSER_HEADERS,
            timeout=cfg.timeout,
            allow_redirects=True,
        )
    except requests.RequestException as exc:
        return CheckResult(url, "unreachable", None, f"请求失败: {exc.__class__.__name__}: {exc}", [], "", "")

    status = response.status_code

    if status in (404, 410):
        return CheckResult(url, "closed", status, f"HTTP {status}，页面还没上线", [], "", "")

    if status in (403, 429) or status >= 500:
        return CheckResult(url, "unreachable", status, f"HTTP {status}（被拦截或服务端异常，先退避）", [], "", "")

    if status != 200:
        return CheckResult(url, "maybe", status, f"HTTP {status}（非预期状态码）", [], "", "")

    html = response.text or ""
    text = visible_text(html)
    text_hash = hashlib.sha256(text.encode("utf-8", "replace")).hexdigest()[:16]
    excerpt = text[:600]

    open_hits = find_matches(html, cfg.open_patterns)
    if open_hits:
        return CheckResult(url, "open", status, "命中上架关键词", open_hits, text_hash, excerpt)

    closed_hits = find_matches(html, cfg.closed_patterns)
    if closed_hits:
        return CheckResult(url, "closed", status, "命中未上线关键词", closed_hits, text_hash, excerpt)

    return CheckResult(url, "maybe", status, "HTTP 200，但没有命中任何关键词", [], text_hash, excerpt)


# --------------------------------------------------------------------------- #
# 邮件
# --------------------------------------------------------------------------- #

class Mailer:
    def __init__(self, cfg: Config, log: Logger):
        self.cfg = cfg
        self.log = log

    def send(self, subject: str, body: str) -> bool:
        cfg = self.cfg
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = cfg.mail_from or cfg.smtp_user
        message["To"] = ", ".join(cfg.mail_to)
        message["Date"] = formatdate(localtime=True)
        message["Message-ID"] = make_msgid()
        message["X-Priority"] = "1"
        message.set_content(body)

        context = ssl.create_default_context()
        last_error: Exception | None = None

        for attempt in range(1, 4):
            try:
                if cfg.smtp_ssl:
                    server = smtplib.SMTP_SSL(cfg.smtp_host, cfg.smtp_port, timeout=30, context=context)
                else:
                    server = smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=30)
                with server:
                    server.ehlo()
                    if cfg.smtp_starttls and not cfg.smtp_ssl:
                        server.starttls(context=context)
                        server.ehlo()
                    if cfg.smtp_user:
                        server.login(cfg.smtp_user, cfg.smtp_password)
                    server.send_message(message)
                self.log(f"✅ 邮件已发送: {subject}")
                return True
            except UnicodeEncodeError as exc:
                # 登录凭据里有非 ASCII 字符，重试多少次都一样，直接停
                self.log(
                    "❌ SMTP 用户名或密码里有非 ASCII 字符（通常是 .env 里的 SMTP_PASSWORD "
                    "还是模板占位文字）。请填入真正的 16 位应用专用密码后重试。"
                )
                self.log(f"   原始错误: {exc}")
                return False
            except smtplib.SMTPAuthenticationError as exc:
                self.log(f"❌ SMTP 认证失败: {exc}")
                self.log(
                    "   Gmail 必须用应用专用密码（https://myaccount.google.com/apppasswords），"
                    "不能用登录密码；QQ/163 用授权码。"
                )
                return False
            except Exception as exc:  # noqa: BLE001 - 邮件失败不能让进程挂掉
                last_error = exc
                self.log(f"⚠️  第 {attempt}/3 次发送邮件失败: {exc}")
                time.sleep(2 * attempt)

        self.log(f"❌ 邮件发送彻底失败: {last_error}")
        return False


# --------------------------------------------------------------------------- #
# 状态持久化
# --------------------------------------------------------------------------- #

DEFAULT_STATE: dict[str, Any] = {
    "verdict": "unknown",
    "baseline_hash": {},        # url -> hash
    "alerted_hashes": [],       # 已经就"内容变化"报过警的 hash
    "alerts_sent": 0,
    "last_alert_ts": 0.0,
    "last_change_alert_ts": 0.0,
    "last_heartbeat_ts": 0.0,
    "first_open_ts": 0.0,
    "checks": 0,
}


def load_state(path: Path) -> dict[str, Any]:
    state = dict(DEFAULT_STATE)
    state["baseline_hash"] = {}
    state["alerted_hashes"] = []
    if path.is_file():
        try:
            state.update(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            pass
    return state


def save_state(path: Path, state: dict[str, Any]) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(path)
    except OSError as exc:
        print(f"无法写入状态文件 {path}: {exc}", file=sys.stderr)


# --------------------------------------------------------------------------- #
# 主循环
# --------------------------------------------------------------------------- #

def human_uptime(started_at: float) -> str:
    seconds = int(time.time() - started_at)
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours}h{minutes:02d}m"
    if minutes:
        return f"{minutes}m{secs:02d}s"
    return f"{secs}s"


def format_report(results: list[CheckResult]) -> str:
    lines = []
    for result in results:
        lines.append(f"- {result.url}")
        lines.append(f"    判定: {result.verdict}  |  HTTP: {result.status}  |  {result.detail}")
        for hit in result.matched:
            lines.append(f"    命中: {hit}")
        if result.excerpt:
            lines.append(f"    页面开头: {result.excerpt[:300]}")
    return "\n".join(lines)


def run_once(session: requests.Session, cfg: Config) -> list[CheckResult]:
    return [check_url(session, url, cfg) for url in cfg.urls]


def combine(results: list[CheckResult]) -> str:
    """多个 URL 取最"积极"的结论：只要有一个 open 就算 open。"""
    verdicts = {r.verdict for r in results}
    for level in ("open", "maybe", "closed"):
        if level in verdicts:
            return level
    return "unreachable"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="追踪 Nintendo Store 页面，一旦可以预订就发邮件通知。",
    )
    parser.add_argument("--env", default=str(HERE / ".env"), help="配置文件路径（默认 ./.env）")
    parser.add_argument("--once", action="store_true", help="只检查一次并打印结果，不发邮件、不循环")
    parser.add_argument("--test-email", action="store_true", help="发一封测试邮件，验证 SMTP 配置")
    parser.add_argument("--status", action="store_true", help="打印当前保存的状态并退出")
    parser.add_argument("--reset", action="store_true", help="清空状态文件（重新开始追踪）")
    args = parser.parse_args()

    load_dotenv(Path(args.env).expanduser())
    cfg = Config.from_env()
    log = Logger(cfg.log_file)

    if args.status:
        print(json.dumps(load_state(cfg.state_file), ensure_ascii=False, indent=2))
        return 0

    if args.reset:
        if cfg.state_file.exists():
            cfg.state_file.unlink()
        print(f"已清空 {cfg.state_file}")
        return 0

    if args.once:
        session = requests.Session()
        results = run_once(session, cfg)
        print(format_report(results))
        print(f"\n综合判定: {combine(results)}")
        return 0

    problems = cfg.validate_mail()
    if problems:
        for problem in problems:
            print(f"配置缺失: {problem}", file=sys.stderr)
        print("\n请复制 config.example.env 为 .env 并填好邮箱配置，再运行。", file=sys.stderr)
        return 2

    mailer = Mailer(cfg, log)

    if args.test_email:
        ok = mailer.send(
            "【测试】Nintendo 预订追踪器配置正常",
            "如果你收到这封邮件，说明 SMTP 配置没问题，追踪器可以正常给你发通知。\n\n"
            f"监控页面:\n" + "\n".join(f"  - {u}" for u in cfg.urls),
        )
        return 0 if ok else 1

    state = load_state(cfg.state_file)
    session = requests.Session()

    log("=" * 68)
    log("Nintendo 预订追踪器启动")
    for url in cfg.urls:
        log(f"  监控: {url}")
    log(f"  轮询间隔: {cfg.min_interval:.0f}-{cfg.max_interval:.0f} 秒（随机）")
    log(f"  通知邮箱: {', '.join(cfg.mail_to)}")
    log(f"  上次记录的状态: {state.get('verdict')}")
    log("  程序会一直循环，下面这行会实时刷新；按 Ctrl-C 停止")
    log("=" * 68)

    started_at = time.time()
    backoff = 0.0
    consecutive_failures = 0
    first_failure_ts = 0.0
    failure_alerted = False

    try:
        while True:
            now = time.time()
            results = run_once(session, cfg)
            verdict = combine(results)
            state["checks"] = int(state.get("checks", 0)) + 1

            # ---------- 网络失败：退避 + 长时间失败告警 ----------
            if verdict == "unreachable":
                consecutive_failures += 1
                if first_failure_ts == 0.0:
                    first_failure_ts = now
                backoff = min(cfg.max_backoff, max(cfg.max_interval, backoff * 2 or cfg.max_interval))
                detail = results[0].detail if results else "unknown"
                log(f"⚠️  抓取失败({consecutive_failures}) {detail} -> {backoff:.0f}s 后重试")

                stuck_min = (now - first_failure_ts) / 60.0
                if (
                    not failure_alerted
                    and cfg.failure_alert_min > 0
                    and stuck_min >= cfg.failure_alert_min
                ):
                    mailer.send(
                        "⚠️ Nintendo 追踪器连续抓取失败",
                        f"追踪器已经连续 {stuck_min:.0f} 分钟抓不到页面，可能是被限流、断网或者被反爬拦了。\n"
                        f"程序仍在运行并会继续重试，但请检查一下。\n\n{format_report(results)}",
                    )
                    failure_alerted = True

                save_state(cfg.state_file, state)
                wait = backoff + random.uniform(0, 3)
                log.status(
                    f"#{state['checks']} 抓取失败 | 已运行 {human_uptime(started_at)} | {wait:.0f}s 后重试"
                )
                time.sleep(wait)
                continue

            # 抓取恢复
            if consecutive_failures:
                log(f"✅ 抓取恢复正常（此前连续失败 {consecutive_failures} 次）")
            consecutive_failures = 0
            first_failure_ts = 0.0
            failure_alerted = False
            backoff = 0.0

            previous = state.get("verdict", "unknown")

            # ---------- 记录 / 比较内容指纹 ----------
            baseline: dict[str, str] = state.get("baseline_hash") or {}
            changed_urls = []
            for result in results:
                if not result.text_hash:
                    continue
                known = baseline.get(result.url)
                if known is None:
                    baseline[result.url] = result.text_hash
                elif known != result.text_hash:
                    changed_urls.append(result)
                    baseline[result.url] = result.text_hash
            state["baseline_hash"] = baseline

            # ---------- 上架了！ ----------
            if verdict == "open":
                if previous != "open":
                    state["first_open_ts"] = now
                    state["alerts_sent"] = 0
                    log("🎉 页面已上架 / 可预订！开始发邮件通知")

                repeats = cfg.repeat_alerts
                sent = int(state.get("alerts_sent", 0))
                since_last = now - float(state.get("last_alert_ts", 0.0))
                due = sent == 0 or (sent < repeats and since_last >= cfg.repeat_every_min * 60)

                if due:
                    subject = "🎮 可以预订了！Nintendo Zelda 页面已开放" + (
                        f"（提醒 {sent + 1}/{repeats}）" if sent else ""
                    )
                    body = (
                        "监控的 Nintendo 页面现在可以打开并且检测到了下单/预订相关内容。\n"
                        "请立刻去看看：\n\n"
                        + "\n".join(f"  {u}" for u in cfg.urls)
                        + "\n\n检测详情：\n"
                        + format_report(results)
                        + f"\n\n检测时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n"
                        f"累计检查次数: {state['checks']}\n"
                    )
                    if mailer.send(subject, body):
                        state["alerts_sent"] = sent + 1
                        state["last_alert_ts"] = now

                state["verdict"] = "open"
                save_state(cfg.state_file, state)
                wait = random.uniform(cfg.min_interval, cfg.max_interval)
                log.status(f"#{state['checks']} 🎉 已开放 | 已发提醒 {state['alerts_sent']}/{cfg.repeat_alerts} 封")
                time.sleep(wait)
                continue

            # ---------- 页面有变化但没确认上架 ----------
            if cfg.alert_on_change and changed_urls and previous != "unknown":
                alerted = list(state.get("alerted_hashes") or [])
                new_hashes = [r.text_hash for r in changed_urls if r.text_hash not in alerted]
                cooldown_ok = (now - float(state.get("last_change_alert_ts", 0.0))) >= cfg.change_alert_cooldown_min * 60
                if new_hashes and cooldown_ok:
                    log("🔔 页面内容发生变化（未命中上架关键词），发提醒邮件")
                    body = (
                        "监控的 Nintendo 页面内容发生了变化，但还没检测到明确的预订/加购按钮。\n"
                        "可能是页面正在准备上架，建议手动确认一下：\n\n"
                        + "\n".join(f"  {u}" for u in cfg.urls)
                        + "\n\n检测详情：\n"
                        + format_report(results)
                    )
                    if mailer.send("👀 Nintendo 页面有变化（未确认可预订）", body):
                        alerted.extend(new_hashes)
                        state["alerted_hashes"] = alerted[-50:]
                        state["last_change_alert_ts"] = now

            statuses = ", ".join(str(r.status) for r in results)
            if verdict != previous:
                log(f"状态变化: {previous} -> {verdict}（HTTP {statuses}）")
            elif state["checks"] % 60 == 0:
                # 每 60 次往日志文件里落一条，方便事后回看
                log(f"仍未开放（第 {state['checks']} 次检查，HTTP {statuses}，已运行 {human_uptime(started_at)}）")

            state["verdict"] = verdict

            # ---------- 心跳：证明程序还活着 ----------
            if cfg.heartbeat_hours > 0:
                last_hb = float(state.get("last_heartbeat_ts", 0.0)) or now
                if now - last_hb >= cfg.heartbeat_hours * 3600:
                    mailer.send(
                        "💤 Nintendo 追踪器仍在运行（还没上架）",
                        f"过去 {cfg.heartbeat_hours:.0f} 小时页面仍未开放，程序运行正常。\n\n"
                        + format_report(results)
                        + f"\n\n累计检查次数: {state['checks']}",
                    )
                    state["last_heartbeat_ts"] = now
                elif not state.get("last_heartbeat_ts"):
                    state["last_heartbeat_ts"] = now

            save_state(cfg.state_file, state)
            wait = random.uniform(cfg.min_interval, cfg.max_interval)
            log.status(
                f"#{state['checks']} {verdict} | HTTP {statuses} | 已运行 {human_uptime(started_at)} "
                f"| {wait:.0f}s 后再查"
            )
            time.sleep(wait)

    except KeyboardInterrupt:
        log("收到 Ctrl-C，退出。")
        save_state(cfg.state_file, state)
        return 0
    except Exception:  # noqa: BLE001
        log("追踪器崩溃:\n" + traceback.format_exc())
        try:
            mailer.send(
                "❌ Nintendo 追踪器已停止运行",
                "追踪器因为异常退出了，请重新启动：\n\n" + traceback.format_exc(),
            )
        except Exception:  # noqa: BLE001
            pass
        return 1


if __name__ == "__main__":
    sys.exit(main())
