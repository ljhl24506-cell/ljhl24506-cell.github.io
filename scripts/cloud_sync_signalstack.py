#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""24/7 Cloud Telemetry Sync for SignalStack (GitHub Actions + Local CLI).

Zero third-party dependencies (stdlib + system curl).
- Scrapes public TikTok profile & per-video SSR stats (@danxiaogu888).
- Scrapes public YouTube channel Shorts page (UCVrGHkP_RNYTNLCTyFy29Dw).
- Preserves X & GA4 metrics captured during local authenticated syncs.
- Maintains a rolling 14-day `daily_history` array for the dashboard bar chart.
- Monotone guards prevent transient network/parse issues from zeroing stats.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import re
import subprocess
import time
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
METRICS_PATH = REPO_ROOT / "signalstack_metrics.json"
BJT = dt.timezone(dt.timedelta(hours=8))

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

TIKTOK_HANDLE = "danxiaogu888"
YT_CHANNEL_ID = "UCVrGHkP_RNYTNLCTyFy29Dw"

DELETED_TT_IDS = {
    "7723371211891199263",
    "7723751824108326157",
    "7723751986771889438",
    "7723807638328413454",
    "7723808343587867935",
    "7723808559259077918",
    "7723808844182293791",
    "7723809013481098526",
    "7723809180125023519",
}

# (video_id, display_label, published_or_scheduled_bjt_short)
TT_CATALOG: list[tuple[str, str, str]] = [
    ("7723964249541840159", "THE LAST SIGNAL · Ep 01 Dust Horizon (2m34s)", "12-27 20:47"),
    ("7723751363598994719", "Flow Ep 1 · 删除 \"Hope you're well\" 猫咪喜剧", "12-27 07:00"),
    ("7723751543782100254", "Flow Ep 2 · \"我电脑上能跑\" 实习猫喜剧", "12-27 10:30"),
    ("7723751707573865758", "Flow Ep 3 · 4:58 PM 弹窗埋伏猫咪喜剧", "12-27 15:00"),
    ("7723954275323350303", "Flow Ep 4 · 无限PTO猫咪喜剧", "12-27 21:30"),
    ("7723954246902713630", "Flow Ep 5 · 士气披萨猫咪喜剧", "12-28 01:30"),
    ("7723954394667978014", "Flow Ep 6 · 强制破冰猫咪喜剧", "12-28 06:30"),
    ("7723954510997032223", "Flow Ep 7 · Let's Circle Back 猫咪喜剧", "12-28 21:30"),
    ("7723954484547767582", "Flow Ep 8 · 开摄像头企业文化猫咪喜剧", "12-29 01:30"),
    ("7723954691251457311", "Flow Ep 9 · 5分钟Sync拖到天黑猫咪喜剧", "12-29 06:30"),
    ("7723372052668763423", "Batch 3 BP2 · 6订阅 vs 1路由器 Meme", "12-27 00:30"),
    ("7723579246014172447", "Batch 3 BP1 · 7个免费 AI 工作流清单", "12-26 19:53"),
    ("7723310948689186078", "Batch 2 BP1 · Notion 清单 (裸文件名)", "12-26 02:31"),
    ("7723311030104755487", "Batch 2 BP2 · 双栏分流 Meme (裸文件名)", "12-26 02:31"),
    ("7723296014609829150", "Batch 1 BP1 · 1人 AI 团队 $24/月架构图", "12-26 01:33"),
    ("7723296142829571359", "Batch 1 BP2 · Claude 限流双栏 Meme", "12-26 01:33"),
    ("7723254830466174238", "Track B Ep 2 · 猫咪打断 Zoom 会议", "12-25 22:53"),
    ("7723254676090604831", "Track A Ep 2 · 5分钟小改动变凌晨2点重构", "12-25 22:53"),
    ("7723252305415392526", "Track B Ep 1 · 猫咪发现 AI 订阅账单", "12-25 22:43"),
    ("7723252184116137246", "Track A Ep 1 · 周五 4:59 PM 改错别字", "12-25 22:43"),
    ("7723235285533855007", "Track C · 30秒内容复用 ROI 算账", "12-25 21:38"),
]

YT_KNOWN_LABELS: dict[str, str] = {
    "yqKq_ZfS7_E": "Track B Ep 2 · 猫咪打断 Zoom 会议",
    "JWNHxOxEcMg": "Track A Ep 2 · 5分钟小改动变凌晨2点重构",
    "gWd1HO_ZeAU": "Track B Ep 1 · 猫咪发现 AI 订阅账单",
    "Z2wKAACQgRA": "Batch 1 BP1 · 1人 AI 团队 $24/月架构图",
    "AyyRuXEh4Ms": "Track C · 30秒内容复用 ROI 算账",
    "_VzpdXV_0As": "Track A Ep 1 · 周五 4:59 PM 改错别字",
    "XbIFM6_ylAE": "Batch 2 BP2 · $15/M Cron vs Mini 路由",
    "RlfIJ8czboI": "Batch 1 BP1 · 1人 AI 团队 $24/月架构图 (重传)",
}

FLOW_EP13_IDS = {
    "7723751363598994719",
    "7723751543782100254",
    "7723751707573865758",
}

FLOW_EP49_IDS = {
    "7723954275323350303",
    "7723954246902713630",
    "7723954394667978014",
    "7723954510997032223",
    "7723954484547767582",
    "7723954691251457311",
}

# Verified historical baselines to seed the rolling 14-day bar chart
HISTORY_SEEDS: list[dict[str, Any]] = [
    {
        "date": "2026-12-25",
        "cum_views": 387,
        "cum_likes": 6,
        "cum_followers": 13,
        "tt_views": 324,
        "yt_views": 22,
        "tt_likes": 5,
    },
    {
        "date": "2026-12-26",
        "cum_views": 1332,
        "cum_likes": 19,
        "cum_followers": 14,
        "tt_views": 1225,
        "yt_views": 61,
        "tt_likes": 18,
    },
]


def curl_fetch(
    url: str,
    extra_headers: list[str] | None = None,
    timeout: int = 10,
    retries: int = 2,
) -> str:
    cmd = ["curl", "-sL", "--max-time", str(timeout), "-A", UA]
    for h in extra_headers or []:
        cmd.extend(["-H", h])
    cmd.append(url)
    attempts = max(1, retries)
    for attempt in range(attempts):
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout + 3)
            if res.returncode == 0 and res.stdout:
                return res.stdout
        except Exception:
            pass
        if attempt + 1 < attempts:
            time.sleep(1.0)
    return ""


def parse_compact_int(raw: str) -> int | None:
    s = (raw or "").strip().replace(",", "").replace(" ", "").upper()
    if not s:
        return None
    m = re.match(r"^(\d+(?:\.\d+)?)([KMB]?)$", s)
    if not m:
        return None
    val = float(m.group(1))
    mult = {"": 1, "K": 1000, "M": 1_000_000, "B": 1_000_000_000}.get(m.group(2), 1)
    return int(round(val * mult))


def fetch_tiktok_profile() -> dict[str, int] | None:
    html = curl_fetch(f"https://www.tiktok.com/@{TIKTOK_HANDLE}", timeout=10, retries=2)
    if not html:
        return None
    m = re.search(
        r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html
    )
    if m:
        try:
            data = json.loads(m.group(1))
            stats = (
                data.get("__DEFAULT_SCOPE__", {})
                .get("webapp.user-detail", {})
                .get("userInfo", {})
                .get("stats", {})
            )
            if stats and "followerCount" in stats:
                return {
                    "followers": int(stats.get("followerCount") or 0),
                    "following": int(stats.get("followingCount") or 0),
                    "profile_likes": int(stats.get("heartCount") or stats.get("heart") or 0),
                }
        except Exception:
            pass
    m_fl = re.search(r'"followerCount":(\d+)', html)
    m_fg = re.search(r'"followingCount":(\d+)', html)
    m_lk = re.search(r'"heart(?:Count)?":(\d+)', html)
    if m_fl and m_fg and m_lk:
        return {
            "followers": int(m_fl.group(1)),
            "following": int(m_fg.group(1)),
            "profile_likes": int(m_lk.group(1)),
        }
    return None


def fetch_tiktok_video(vid: str) -> dict[str, Any] | None:
    html = curl_fetch(f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/{vid}", timeout=8, retries=2)
    m = re.search(
        r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html
    )
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
        item = (
            data.get("__DEFAULT_SCOPE__", {})
            .get("webapp.video-detail", {})
            .get("itemInfo", {})
            .get("itemStruct", {})
        )
        stats = item.get("stats") if isinstance(item, dict) else None
        if not stats or str(item.get("id") or "") != str(vid):
            return None
        return {
            "views": int(stats.get("playCount") or 0),
            "likes": int(stats.get("diggCount") or 0),
            "comments": int(stats.get("commentCount") or 0),
            "shares": int(stats.get("shareCount") or 0),
            "saves": int(stats.get("collectCount") or 0),
        }
    except Exception:
        return None


def parse_yt_view_text(text: str) -> int | None:
    low = (text or "").lower().replace("\u00a0", " ")
    if any(k in low for k in ("no views", "geen weergaven", "无观看")):
        return 0
    for pat in (
        r"([\d,.]+\s*[kmb]?)\s*(?:views?|weergaven|次观看|回視聴|visualizaciones|vues)",
    ):
        m = re.search(pat, low, re.I)
        if m:
            return parse_compact_int(m.group(1))
    return None


def fetch_youtube_shorts() -> list[dict[str, Any]]:
    html = curl_fetch(
        f"https://www.youtube.com/channel/{YT_CHANNEL_ID}/shorts?hl=en",
        extra_headers=[
            "Accept-Language: en-US,en;q=0.9",
            "Cookie: CONSENT=YES+cb.20210328-17-p0.en+FX+471",
        ],
        timeout=12,
    )
    if not html or "videoId" not in html:
        return []
    ids = list(dict.fromkeys(re.findall(r'"videoId":"([A-Za-z0-9_-]{11})"', html)))
    out: list[dict[str, Any]] = []
    for vid in ids[:30]:
        idx = html.find(f'"entityId":"shorts-shelf-item-{vid}"')
        if idx < 0:
            idx = html.find(f'"videoId":"{vid}"')
        if idx < 0:
            continue
        snip = html[max(0, idx - 120) : idx + 1200]
        acc_m = re.search(r'"accessibilityText":"((?:\\.|[^"\\])+)"', snip)
        acc = ""
        if acc_m:
            try:
                acc = json.loads(f'"{acc_m.group(1)}"')
            except Exception:
                acc = acc_m.group(1)
        views = parse_yt_view_text(acc)
        if views is None:
            vw_m = re.search(
                r'"content":"((?:[\d,.]+\s*[KMB]?\s*views?|No views|[\d,.]+\s*[KMB]?\s*weergaven|Geen weergaven))"',
                snip,
                re.I,
            )
            if vw_m:
                views = parse_yt_view_text(vw_m.group(1))
        title_part = acc.split(",")[0].strip() if acc else vid
        label = YT_KNOWN_LABELS.get(vid) or title_part
        out.append(
            {
                "platform": "Shorts",
                "id": vid,
                "label": label,
                "status": "已公开",
                "status_class": "ok",
                "views": views,
                "likes": None,
                "comments": 0,
                "date": dt.datetime.now(BJT).strftime("%m-%d"),
                "url": f"https://www.youtube.com/shorts/{vid}",
            }
        )
    return out


def is_future_bjt_short(short_date: str, now_bjt: dt.datetime) -> bool:
    m = re.match(r"^(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$", (short_date or "").strip())
    if not m:
        return False
    try:
        cand = dt.datetime(
            now_bjt.year,
            int(m.group(1)),
            int(m.group(2)),
            int(m.group(3)),
            int(m.group(4)),
            tzinfo=BJT,
        )
        if (cand - now_bjt).days < -180:
            cand = cand.replace(year=now_bjt.year + 1)
        return cand > now_bjt + dt.timedelta(minutes=2)
    except Exception:
        return False


def update_daily_history(
    existing_history: list[dict[str, Any]] | None,
    today_str: str,
    cum_views: int,
    cum_likes: int,
    cum_followers: int,
    tt_views: int,
    yt_views: int,
    tt_likes: int,
) -> list[dict[str, Any]]:
    by_date: dict[str, dict[str, Any]] = {}
    for row in HISTORY_SEEDS:
        by_date[row["date"]] = dict(row)
    for row in existing_history or []:
        dkey = str(row.get("date") or "").strip()
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", dkey):
            continue
        by_date[dkey] = {
            "date": dkey,
            "cum_views": int(row.get("cum_views") or 0),
            "cum_likes": int(row.get("cum_likes") or 0),
            "cum_followers": int(row.get("cum_followers") or 0),
            "tt_views": int(row.get("tt_views") or 0),
            "yt_views": int(row.get("yt_views") or 0),
            "tt_likes": int(row.get("tt_likes") or 0),
        }

    prev_today = by_date.get(today_str, {})
    by_date[today_str] = {
        "date": today_str,
        "cum_views": max(int(prev_today.get("cum_views") or 0), cum_views),
        "cum_likes": max(int(prev_today.get("cum_likes") or 0), cum_likes),
        "cum_followers": cum_followers if cum_followers > 0 else int(prev_today.get("cum_followers") or 0),
        "tt_views": max(int(prev_today.get("tt_views") or 0), tt_views),
        "yt_views": max(int(prev_today.get("yt_views") or 0), yt_views),
        "tt_likes": max(int(prev_today.get("tt_likes") or 0), tt_likes),
    }

    ordered = [by_date[k] for k in sorted(by_date.keys())]
    prev_row: dict[str, Any] | None = None
    for row in ordered:
        if prev_row is None:
            row["delta_views"] = row["cum_views"]
            row["delta_likes"] = row["cum_likes"]
            row["delta_followers"] = row["cum_followers"]
        else:
            row["delta_views"] = max(0, row["cum_views"] - prev_row["cum_views"])
            row["delta_likes"] = max(0, row["cum_likes"] - prev_row["cum_likes"])
            row["delta_followers"] = row["cum_followers"] - prev_row["cum_followers"]
        prev_row = row
    return ordered[-14:]


def build_pipeline(
    new_tt_videos: list[dict[str, Any]],
    yt_pub: int,
    yt_views: int,
) -> list[dict[str, Any]]:
    flow_rows = [v for v in new_tt_videos if str(v.get("id") or "") in FLOW_EP13_IDS]
    flow_pub = sum(1 for v in flow_rows if v.get("status_class") == "ok")
    flow_views = sum(int(v.get("views") or 0) for v in flow_rows)
    if flow_pub == 3:
        flow_status = "✅ 3/3 全部公开"
        flow_note = f"3 集全部已公开，累计 {flow_views} 播"
    else:
        flow_status = f"✅ {flow_pub}公开+{3 - flow_pub}排期"
        flow_note = f"已公开 {flow_pub}/3，累计 {flow_views} 播"

    f49_rows = [v for v in new_tt_videos if str(v.get("id") or "") in FLOW_EP49_IDS]
    f49_pub = sum(1 for v in f49_rows if v.get("status_class") == "ok")
    f49_wait = max(0, len(FLOW_EP49_IDS) - f49_pub)
    f49_views = sum(int(v.get("views") or 0) for v in f49_rows)
    if f49_pub == 6:
        f49_status = "✅ 6/6 全部公开"
        f49_cls = "ok"
        f49_note = f"6 集升级配音版已全部上线，累计 {f49_views} 播"
    elif f49_pub > 0:
        f49_status = f"✅ {f49_pub}公开+{f49_wait}排期"
        f49_cls = "ok"
        f49_note = f"已公开 {f49_pub}/6（累计 {f49_views} 播），按 3条/天（≥4h）自动发布"
    else:
        f49_status = "⏰ 6/6 已排期"
        f49_cls = "wait"
        f49_note = "全量升级配音 · 按 3条/天（≥4h）接替旧排期"

    return [
        {
            "group": "Google Flow · Ep 1–3",
            "label": "3 集广播级动态猫咪办公室喜剧（零 AI 硬广）",
            "status": flow_status,
            "status_class": "ok",
            "window": "12-27 07:00 / 10:30 / 15:00",
            "note": flow_note,
        },
        {
            "group": "Google Flow · Ep 4–9",
            "label": "6 集升级配音猫咪喜剧（已置换旧配音 Batch 10）",
            "status": f49_status,
            "status_class": f49_cls,
            "window": "12-27 21:30 – 12-29 06:30 · 3条/天",
            "note": f49_note,
        },
        {
            "group": "TikTok · Batch 10 猫咪 8/8",
            "label": "Track B 纯搞笑猫咪喜剧（升级配音版，待接力排期）",
            "status": "✅ 升级配音就绪",
            "status_class": "ok",
            "window": "12-29 21:30 起接力排期",
            "note": "已全量重制神经网络配音，等待 Ep 4–9 后接力",
        },
        {
            "group": "TikTok · 新片标准（Ep 10+）",
            "label": "硬底线 ≥30s · 强制神经网络配音 · 5步 QA 闸门",
            "status": "📏 规则已锁死",
            "status_class": "ok",
            "window": "release_qa.py 硬校验",
            "note": "主力 30–45s / 激励 65–95s / 科幻 90–180s",
        },
        {
            "group": "Shorts · 爆款搬运",
            "label": "同步 TikTok 最高播 2 条喜剧（Zoom 猫 + 5分钟需求）",
            "status": "✅ 已公开 2/2",
            "status_class": "ok",
            "window": "日更 2–3 条放量中",
            "note": f"频道共 {yt_pub} 条公开 Shorts（累计 {yt_views} 播）",
        },
    ]


def main() -> int:
    now_bjt = dt.datetime.now(BJT)
    now_str = now_bjt.strftime("%Y-%m-%d %H:%M BJT")
    today_str = now_bjt.strftime("%Y-%m-%d")

    if not METRICS_PATH.exists():
        raise RuntimeError(f"Missing {METRICS_PATH}")
    base = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    raw = base.setdefault("raw", {})

    old_tt_map: dict[str, dict[str, Any]] = {}
    old_yt_map: dict[str, dict[str, Any]] = {}
    for v in base.get("videos", []):
        vid = str(v.get("id") or "")
        if v.get("platform") == "TikTok" and vid and vid not in DELETED_TT_IDS:
            old_tt_map[vid] = dict(v)
        elif v.get("platform") == "Shorts" and vid:
            old_yt_map[vid] = dict(v)

    notes: list[str] = []

    # 1. TikTok profile
    tt_raw = raw.setdefault("tiktok", {})
    tt_prof = fetch_tiktok_profile()
    if tt_prof:
        if tt_prof["followers"] > 0 or int(tt_raw.get("followers") or 0) == 0:
            tt_raw["followers"] = tt_prof["followers"]
        tt_raw["following"] = tt_prof["following"]
        if tt_prof["profile_likes"] >= int(tt_raw.get("profile_likes") or 0):
            tt_raw["profile_likes"] = tt_prof["profile_likes"]
        tt_raw["updated_at"] = now_str
        notes.append(f"tt_prof=OK(fl={tt_raw['followers']},lk={tt_raw['profile_likes']})")
    else:
        notes.append("tt_prof=KEPT")

    # 2. TikTok videos (catalog + any existing numeric IDs)
    catalog_map: dict[str, tuple[str, str]] = {
        vid: (lbl, dt_s) for vid, lbl, dt_s in TT_CATALOG if vid not in DELETED_TT_IDS
    }
    for vid, v in old_tt_map.items():
        if re.match(r"^\d{15,}$", vid) and vid not in catalog_map:
            catalog_map[vid] = (str(v.get("label") or vid), str(v.get("date") or ""))

    new_tt_videos: list[dict[str, Any]] = []
    tt_ok_hits = 0
    fetch_ids = [
        vid for vid, (_, sched_date) in catalog_map.items()
        if not is_future_bjt_short(sched_date, now_bjt)
    ]
    fetched_tt: dict[str, dict[str, Any] | None] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        fut_map = {ex.submit(fetch_tiktok_video, vid): vid for vid in fetch_ids}
        for fut in concurrent.futures.as_completed(fut_map):
            vid = fut_map[fut]
            try:
                fetched_tt[vid] = fut.result()
            except Exception:
                fetched_tt[vid] = None
    for vid, (label, sched_date) in catalog_map.items():
        prev = old_tt_map.get(vid, {})
        stats = fetched_tt.get(vid)
        if stats is not None:
            tt_ok_hits += 1
            views = max(int(prev.get("views") or 0), stats["views"])
            likes = max(int(prev.get("likes") or 0), stats["likes"])
            comments = max(int(prev.get("comments") or 0), stats["comments"])
            new_tt_videos.append(
                {
                    "platform": "TikTok",
                    "id": vid,
                    "label": label,
                    "status": "已公开",
                    "status_class": "ok",
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                    "date": sched_date or str(prev.get("date") or ""),
                    "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/{vid}",
                }
            )
        else:
            is_future = is_future_bjt_short(sched_date, now_bjt)
            status = "⏰ 已排期" if is_future else str(prev.get("status") or "已公开")
            status_cls = "wait" if is_future else str(prev.get("status_class") or "ok")
            new_tt_videos.append(
                {
                    "platform": "TikTok",
                    "id": vid,
                    "label": label,
                    "status": status,
                    "status_class": status_cls,
                    "views": int(prev.get("views") or 0),
                    "likes": int(prev.get("likes") or 0),
                    "comments": int(prev.get("comments") or 0),
                    "date": sched_date or str(prev.get("date") or ""),
                    "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/{vid}",
                }
            )

    notes.append(f"tt_vids={tt_ok_hits}/{len(fetch_ids)}(total={len(catalog_map)})")
    tt_raw["views_sum"] = sum(int(v.get("views") or 0) for v in new_tt_videos)
    row_likes_sum = sum(int(v.get("likes") or 0) for v in new_tt_videos)
    tt_raw["profile_likes"] = max(int(tt_raw.get("profile_likes") or 0), row_likes_sum)
    tt_raw["published_count"] = sum(1 for v in new_tt_videos if v["status_class"] == "ok")
    tt_raw["scheduled_count"] = sum(1 for v in new_tt_videos if v["status_class"] == "wait")
    if tt_ok_hits > 0:
        tt_raw["updated_at"] = now_str

    # 3. YouTube Shorts
    yt_raw = raw.setdefault("youtube", {})
    yt_fetched = fetch_youtube_shorts()
    if yt_fetched:
        merged_yt: dict[str, dict[str, Any]] = dict(old_yt_map)
        for item in yt_fetched:
            vid = item["id"]
            prev = old_yt_map.get(vid, {})
            parsed_views = item.get("views")
            final_views = (
                max(int(prev.get("views") or 0), int(parsed_views))
                if parsed_views is not None
                else int(prev.get("views") or 0)
            )
            merged_yt[vid] = {
                "platform": "Shorts",
                "id": vid,
                "label": YT_KNOWN_LABELS.get(vid) or str(prev.get("label") or item["label"]),
                "status": "已公开",
                "status_class": "ok",
                "views": final_views,
                "likes": None,
                "comments": int(prev.get("comments") or 0),
                "date": str(prev.get("date") or item["date"]),
                "url": f"https://www.youtube.com/shorts/{vid}",
            }
        new_yt_videos = list(merged_yt.values())
        yt_raw["views_sum"] = sum(int(v.get("views") or 0) for v in new_yt_videos)
        yt_raw["published_count"] = sum(1 for v in new_yt_videos if v["status_class"] == "ok")
        yt_raw["updated_at"] = now_str
        notes.append(f"yt=OK(n={len(new_yt_videos)},views={yt_raw['views_sum']})")
    else:
        new_yt_videos = list(old_yt_map.values())
        notes.append("yt=KEPT")

    # 4. Preserve X & GA4 from local authenticated captures
    x_raw = raw.setdefault("x", {})
    ga_raw = raw.setdefault("ga4", {})

    tt_views = int(tt_raw.get("views_sum") or 0)
    yt_views = int(yt_raw.get("views_sum") or 0)
    x_views = int(x_raw.get("known_views") or 38)
    ga_views = int(ga_raw.get("views_7d") or 0)
    views_total = tt_views + yt_views + x_views + ga_views

    tt_likes = int(tt_raw.get("profile_likes") or 0)
    x_likes = int(x_raw.get("known_likes") or 1)
    likes_total = tt_likes + x_likes

    tt_fl = int(tt_raw.get("followers") or 0)
    x_fl = int(x_raw.get("followers") or 0)
    fl_total = tt_fl + x_fl

    tt_pub = int(tt_raw.get("published_count") or 0)
    tt_sch = int(tt_raw.get("scheduled_count") or 0)
    yt_pub = int(yt_raw.get("published_count") or 0)

    daily_history = update_daily_history(
        base.get("daily_history"),
        today_str,
        cum_views=views_total,
        cum_likes=likes_total,
        cum_followers=fl_total,
        tt_views=tt_views,
        yt_views=yt_views,
        tt_likes=tt_likes,
    )

    tt_top = max(new_tt_videos, key=lambda v: v.get("views", 0), default=None)
    yt_top = max(new_yt_videos, key=lambda v: v.get("views", 0), default=None)
    tt_over100 = sum(1 for v in new_tt_videos if v.get("views", 0) >= 100)
    tt_max_likes = max((v.get("likes") or 0) for v in new_tt_videos) if new_tt_videos else 0

    tt_links = [
        {"label": "TikTok Studio 后台", "url": "https://www.tiktok.com/tiktokstudio/content", "primary": True},
        {"label": "@danxiaogu888 主页", "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}"},
    ]
    if tt_top:
        tt_links.append({"label": f"Top 1 · {tt_top['views']}播", "url": tt_top["url"]})

    yt_links = [
        {"label": "YouTube Studio 后台", "url": f"https://studio.youtube.com/channel/{YT_CHANNEL_ID}/videos/short", "primary": True},
    ]
    if yt_top:
        yt_links.append({"label": f"Top 1 · {yt_top['views']}播", "url": yt_top["url"]})

    base["updated_at"] = now_str
    base["sync_interval"] = "Cloud Auto-sync 1h (GitHub Actions)"
    base["strategy"] = "TikTok 纯搞笑猫咪涨粉 · Shorts 爆款搬运"
    base["cloud_sync_notes"] = "; ".join(notes)
    base["totals"] = {
        "views_total": views_total,
        "views_label": f"{views_total}+",
        "views_sub": f"TikTok {tt_views} · Shorts {yt_views} · X {x_views}+ · Web {ga_views}",
        "likes_total": likes_total,
        "likes_label": str(likes_total),
        "likes_sub": f"TikTok {tt_likes} · X {x_likes}",
        "followers_total": fl_total,
        "followers_label": str(fl_total),
        "followers_sub": f"TikTok {tt_fl} · X {x_fl}",
        "published_total": tt_pub + yt_pub,
        "published_label": f"{tt_pub + yt_pub} 公开",
        "published_sub": f"TikTok {tt_pub}+{tt_sch}排期 · Shorts {yt_pub}",
        "ga4_views_7d": ga_views,
        "ga4_active_users_7d": int(ga_raw.get("active_users_7d") or 0),
        "ga4_events_7d": int(ga_raw.get("events_7d") or 0),
        "ga4_key_events_7d": int(ga_raw.get("key_events_7d") or 0),
        "ga4_organic_sessions": int(ga_raw.get("organic_sessions") or 0),
    }
    base["channels"] = [
        {
            "id": "tiktok",
            "title": "♪ TikTok 纯搞笑猫咪 (主战场)",
            "tag": f"✅ {tt_pub}公开 + {tt_sch}排期" if tt_sch else f"✅ {tt_pub}条已公开",
            "tag_class": "ok",
            "desc": f"@danxiaogu888 · {tt_views} 播 / {tt_likes} 赞 / {tt_fl} 粉 / {tt_raw.get('following', 0)} 关注；{tt_over100} 条破百（最高 {tt_top['views'] if tt_top else 0} 播、单条 {tt_max_likes} 赞）。已全面停发 AI 干货，聚焦搞笑猫咪涨粉。",
            "links": tt_links,
        },
        {
            "id": "youtube",
            "title": "▶ YouTube Shorts (爆款搬运)",
            "tag": f"✅ {yt_pub}条已公开",
            "tag_class": "ok",
            "desc": f"@ljh ljh · 累计 {yt_views} 播 / {yt_raw.get('comments_sum', 0)} 条评论（策略：哪条在 TikTok 火了就搬运哪条）。",
            "links": yt_links,
        },
        {
            "id": "x",
            "title": "𝕏 X（Twitter）(轻维护)",
            "tag": f"✅ {x_raw.get('posts', 0)}帖 · {x_fl}粉",
            "tag_class": "ok",
            "desc": f"@Dkansjxj3hf · {x_raw.get('posts', 0)} 帖 / {x_raw.get('following', 0)} 关注 / {x_fl} 粉（随本机同步更新）。",
            "links": [
                {"label": "@Dkansjxj3hf 主页", "url": "https://x.com/Dkansjxj3hf", "primary": True},
                {"label": "Day 1 置顶帖", "url": "https://x.com/Dkansjxj3hf/status/2136424540129685563"},
            ],
        },
        {
            "id": "web",
            "title": "🌐 Netlify 免费工具站 & GA4",
            "tag": "✅ Live · 静置留存",
            "tag_class": "ok",
            "desc": f"零成本 SEO 长期门面，不额外砸工时；GA4 近 7 天 {ga_views} Views / {ga_raw.get('active_users_7d', 0)} 活跃（随本机同步更新）。",
            "links": [
                {"label": "FlowCost 主站", "url": "https://signalstack-studio.netlify.app/", "primary": True},
                {"label": "GA4 数据后台", "url": "https://analytics.google.com/analytics/web/#/a421838631p571570453/reports/intelligenthome"},
            ],
        },
        {
            "id": "gumroad",
            "title": "💳 Gumroad ($29 商品)",
            "tag": "⏸ 暂缓变现",
            "tag_class": "pause",
            "desc": "现阶段聚焦纯搞笑涨粉与播放破池，暂不向短视频植入付费转化话术。",
            "links": [
                {"label": "Gumroad 后台", "url": "https://gumroad.com/dashboard", "primary": True},
                {"label": "商品页", "url": "https://5026056601902.gumroad.com/l/ttrlcr"},
            ],
        },
    ]
    base["daily_history"] = daily_history
    base["videos"] = sorted(
        new_tt_videos + new_yt_videos,
        key=lambda v: (1 if v.get("status_class") == "wait" else 0, -(int(v.get("views") or 0))),
    )
    base["pipeline"] = build_pipeline(new_tt_videos, yt_pub, yt_views)

    METRICS_PATH.write_text(json.dumps(base, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"CLOUD_SYNC_OK {now_str} totals={base['totals']['views_label']}/{base['totals']['likes_label']}L/{base['totals']['followers_label']}F {'; '.join(notes)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
