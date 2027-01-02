#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""24/7 Cloud Telemetry Sync for SignalStack (GitHub Actions + Local CLI).

Zero third-party dependencies (stdlib + system curl).
- Scrapes public TikTok profile & per-video SSR stats (@danxiaogu888).
- Scrapes public YouTube channel Shorts page (UCVrGHkP_RNYTNLCTyFy29Dw), including subscribers & per-video likes.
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
    "7723954510997032223",
    "7723954484547767582",
    "7723954691251457311",
}

# (video_id, display_label, published_or_scheduled_bjt_short)
TT_CATALOG: list[tuple[str, str, str]] = [
    ("7725995771803274509", "CELLBLOCK MEOW · Ep 03 猫薄荷卧底案 (64s原创搞笑)", "01-02 21:30"),
    ("7725323830276656415", "TIP SCREEN COURT · Ep 01 小费法庭 (60s原创搞笑)", "01-01 21:30"),
    ("7725081489112714526", "CELLBLOCK MEOW · Ep 02 假释听证会 (60s原创搞笑)", "12-31 21:30"),
    ("7724866920465337631", "HOA FELINE TRIBUNAL · Ep 01 物业猫咪法庭 (60s原创搞笑)", "12-30 21:30"),
    ("7724497648308210974", "CELLBLOCK MEOW · Ep 01 宠物监狱提审 (60s原创搞笑)", "12-29 07:16"),
    ("7724288586673130782", "THE LAST SIGNAL · Ep 02 Above The Clouds (3m33s)", "12-28 17:46"),
    ("7723964249541840159", "THE LAST SIGNAL · Ep 01 Dust Horizon (2m34s)", "12-27 20:47"),
    ("7723751363598994719", "Flow Ep 1 · 删除 \"Hope you're well\" 猫咪喜剧", "12-27 07:00"),
    ("7723751543782100254", "Flow Ep 2 · \"我电脑上能跑\" 实习猫喜剧", "12-27 10:30"),
    ("7723751707573865758", "Flow Ep 3 · 4:58 PM 弹窗埋伏猫咪喜剧", "12-27 15:00"),
    ("7723954275323350303", "Flow Ep 4 · 无限PTO猫咪喜剧", "12-27 21:30"),
    ("7723954246902713630", "Flow Ep 5 · 士气披萨猫咪喜剧", "12-28 01:30"),
    ("7723954394667978014", "Flow Ep 6 · 强制破冰猫咪喜剧", "12-28 06:30"),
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
    "sAwWAU5bDso": "THE LAST SIGNAL · Ep 01 Dust Horizon (2m34s)",
    "C4LKWwMhSeM": "THE LAST SIGNAL · Ep 02 Above The Clouds (2m49s)",
    "uGPKra1ylGU": "THE LAST SIGNAL · Ep 03 The Silent Relay (2m51s)",
    "Sj1WtneE0Qg": "THE LAST SIGNAL · Ep 04 Ice Corridor (2m48s)",
    "GsfC1lBs2iI": "THE LAST SIGNAL · Ep 05 The Last Greenhouse (2m47s)",
    "_yEp_68DmzQ": "THE LAST SIGNAL · Ep 06 Signal Reborn S1大结局 (2m47s)",
    "vwL6skuHIRc": "THE LAST SIGNAL · S1 Full Movie (20m20s HD)",
    "yqKq_ZfS7_E": "Track B Ep 2 · 猫咪打断 Zoom 会议",
    "JWNHxOxEcMg": "Track A Ep 2 · 5分钟小改动变凌晨2点重构",
    "gWd1HO_ZeAU": "Track B Ep 1 · 猫咪发现 AI 订阅账单",
    "Z2wKAACQgRA": "Batch 1 BP1 · 1人 AI 团队 $24/月架构图",
    "AyyRuXEh4Ms": "Track C · 30秒内容复用 ROI 算账",
    "_VzpdXV_0As": "Track A Ep 1 · 周五 4:59 PM 改错别字",
    "XbIFM6_ylAE": "Batch 2 BP2 · $15/M Cron vs Mini 路由",
    "RlfIJ8czboI": "Batch 1 BP1 · 1人 AI 团队 $24/月架构图 (重传)",
}

YT_WATCH_IDS: list[str] = ["vwL6skuHIRc"]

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
    allow_partial: bool = False,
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
            if allow_partial and res.returncode == 28 and len(res.stdout or "") > 50000:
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


YT_HEADERS = [
    "Accept-Language: en-US,en;q=0.9",
    "Cookie: CONSENT=YES+cb.20210328-17-p0.en+FX+471",
]


def parse_yt_subscribers(html: str) -> int | None:
    if not html:
        return None
    for pat in (
        r'"accessibilityLabel"\s*:\s*"([\d,.]+\s*[KMB]?)\s*subscribers?',
        r'"(?:content|simpleText)"\s*:\s*"([\d,.]+\s*[KMB]?)\s*subscribers?"',
        r'([\d,.]+\s*[KMB]?)\s*subscribers?',
    ):
        m = re.search(pat, html, re.I)
        if m:
            val = parse_compact_int(m.group(1))
            if val is not None:
                return val
    if re.search(r'"(?:content|simpleText|accessibilityLabel)"\s*:\s*"No subscribers', html, re.I):
        return 0
    return None


def fetch_youtube_video_likes(vid: str) -> int | None:
    html = curl_fetch(
        f"https://www.youtube.com/shorts/{vid}?hl=en",
        extra_headers=YT_HEADERS,
        timeout=6,
        retries=1,
        allow_partial=True,
    )
    if not html:
        return None
    m = re.search(r'"likeCount"\s*:\s*"?(\d+)"?', html)
    if m:
        return int(m.group(1))
    m2 = re.search(r'like this video along with ([\d,]+) other', html, re.I)
    if m2:
        return int(m2.group(1).replace(",", ""))
    return None


def fetch_youtube_watch_video(vid: str) -> dict[str, Any] | None:
    html = curl_fetch(
        f"https://www.youtube.com/watch?v={vid}&hl=en",
        extra_headers=YT_HEADERS,
        timeout=6,
        retries=1,
        allow_partial=True,
    )
    if not html:
        return None
    views: int | None = None
    m_vd = re.search(
        r'"videoDetails"\s*:\s*\{[^{}]{0,2500}?"videoId"\s*:\s*"'
        + re.escape(vid)
        + r'"[^{}]{0,2500}?"viewCount"\s*:\s*"(\d+)"',
        html,
    )
    if m_vd:
        views = int(m_vd.group(1))
    else:
        m_v = re.search(r'"viewCount"\s*:\s*"(\d+)"', html)
        if m_v:
            views = int(m_v.group(1))
    likes: int | None = None
    m_l = re.search(r'"likeCount"\s*:\s*"?(\d+)"?', html)
    if m_l:
        likes = int(m_l.group(1))
    else:
        m_l2 = re.search(r'like this video along with ([\d,]+) other', html, re.I)
        if m_l2:
            likes = int(m_l2.group(1).replace(",", ""))
    if views is None and likes is None:
        return None
    return {
        "platform": "YouTube",
        "id": vid,
        "label": YT_KNOWN_LABELS.get(vid, vid),
        "status": "已公开",
        "status_class": "ok",
        "views": views,
        "likes": likes,
        "comments": 1,
        "date": "12-30",
        "url": f"https://www.youtube.com/watch?v={vid}",
    }


def fetch_youtube_shorts() -> tuple[list[dict[str, Any]], int | None]:
    html = curl_fetch(
        f"https://www.youtube.com/channel/{YT_CHANNEL_ID}/shorts?hl=en",
        extra_headers=YT_HEADERS,
        timeout=12,
        allow_partial=True,
    )
    yt_subs = parse_yt_subscribers(html)
    if yt_subs is None:
        ch_html = curl_fetch(
            f"https://www.youtube.com/channel/{YT_CHANNEL_ID}?hl=en",
            extra_headers=YT_HEADERS,
            timeout=8,
            retries=1,
            allow_partial=True,
        )
        yt_subs = parse_yt_subscribers(ch_html)
    if not html or "videoId" not in html:
        return [], yt_subs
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
    return out, yt_subs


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
        elif (cand - now_bjt).days > 180:
            cand = cand.replace(year=now_bjt.year - 1)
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
    yt_subs: int = 0,
    yt_likes: int = 0,
) -> list[dict[str, Any]]:
    by_date: dict[str, dict[str, Any]] = {}
    for row in HISTORY_SEEDS:
        by_date[row["date"]] = dict(row)
    for row in existing_history or []:
        dkey = str(row.get("date") or "").strip()
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", dkey):
            continue
        entry = {
            "date": dkey,
            "cum_views": int(row.get("cum_views") or 0),
            "cum_likes": int(row.get("cum_likes") or 0),
            "cum_followers": int(row.get("cum_followers") or 0),
            "tt_views": int(row.get("tt_views") or 0),
            "yt_views": int(row.get("yt_views") or 0),
            "tt_likes": int(row.get("tt_likes") or 0),
        }
        if "yt_subs" in row:
            entry["yt_subs"] = int(row.get("yt_subs") or 0)
        if "yt_likes" in row:
            entry["yt_likes"] = int(row.get("yt_likes") or 0)
        by_date[dkey] = entry

    prev_today = by_date.get(today_str, {})
    by_date[today_str] = {
        "date": today_str,
        "cum_views": cum_views if cum_views > 0 else int(prev_today.get("cum_views") or 0),
        "cum_likes": cum_likes if cum_likes > 0 else int(prev_today.get("cum_likes") or 0),
        "cum_followers": cum_followers if cum_followers > 0 else int(prev_today.get("cum_followers") or 0),
        "tt_views": tt_views if tt_views > 0 else int(prev_today.get("tt_views") or 0),
        "yt_views": yt_views if yt_views > 0 else int(prev_today.get("yt_views") or 0),
        "tt_likes": tt_likes if tt_likes > 0 else int(prev_today.get("tt_likes") or 0),
        "yt_subs": yt_subs if yt_subs > 0 else int(prev_today.get("yt_subs") or 0),
        "yt_likes": yt_likes if yt_likes > 0 else int(prev_today.get("yt_likes") or 0),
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
    new_yt_videos: list[dict[str, Any]],
    yt_pub: int,
    yt_views: int,
) -> list[dict[str, Any]]:
    def _views_for(platform_list: list[dict[str, Any]], vid: str) -> int:
        return sum(int(v.get("views") or 0) for v in platform_list if str(v.get("id") or "") == vid)

    def _likes_for(platform_list: list[dict[str, Any]], vid: str) -> int:
        return sum(int(v.get("likes") or 0) for v in platform_list if str(v.get("id") or "") == vid)

    cb_views = _views_for(new_tt_videos, "7724497648308210974")
    cb_likes = _likes_for(new_tt_videos, "7724497648308210974")
    cb2_views = _views_for(new_tt_videos, "7725081489112714526")
    cb2_likes = _likes_for(new_tt_videos, "7725081489112714526")
    hoa_views = _views_for(new_tt_videos, "7724866920465337631")
    hoa_likes = _likes_for(new_tt_videos, "7724866920465337631")
    tsc_views = _views_for(new_tt_videos, "7725323830276656415")
    tsc_likes = _likes_for(new_tt_videos, "7725323830276656415")
    cb3_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7725995771803274509"), None)
    cb3_live = bool(cb3_item and cb3_item.get("status_class") == "ok")
    cb3_views = int(cb3_item.get("views") or 0) if cb3_item else 0
    cb3_likes = int(cb3_item.get("likes") or 0) if cb3_item else 0
    cb3_part = (
        f"Ep 03: {cb3_views}/{cb3_likes}赞"
        if cb3_live
        else "Ep 03 (7725995771803274509) 排期 2027-01-02 21:30 BJT"
    )
    s1_yt_ids = ("sAwWAU5bDso", "C4LKWwMhSeM", "uGPKra1ylGU", "Sj1WtneE0Qg", "GsfC1lBs2iI", "_yEp_68DmzQ")
    s1_yt_views = sum(_views_for(new_yt_videos, vid) for vid in s1_yt_ids)
    movie_views = _views_for(new_yt_videos, "vwL6skuHIRc")
    movie_likes = _likes_for(new_yt_videos, "vwL6skuHIRc")

    return [
        {
            "group": "轨道 B · 60s 原创搞笑 (TikTok)",
            "label": "CELLBLOCK Ep 01/02/03 · HOA Ep 01 · TIP SCREEN COURT Ep 01",
            "status": "🔥 5 LIVE" if cb3_live else "🔥 4 LIVE · Ep 03 排期",
            "status_class": "ok",
            "window": "01-02 21:30 Ep 03 接力",
            "note": f"CELLBLOCK Ep 01: {cb_views}/{cb_likes}赞 · Ep 02: {cb2_views}/{cb2_likes}赞 · HOA Ep 01: {hoa_views}/{hoa_likes}赞 · TIP SCREEN COURT Ep 01: {tsc_views}/{tsc_likes}赞 · {cb3_part}（Flow 余 3,861 积分）",
        },
        {
            "group": "轨道 A ·《THE LAST SIGNAL》S1 Shorts (6/6)",
            "label": "Ep 01–06 全季 6 集 Shorts 已全部公开发布（#cinema 均已可播）",
            "status": "✅ 6/6 已收官",
            "status_class": "ok",
            "window": "2027-01-05 7天验收",
            "note": f"S1 6 集 Shorts 合计 {s1_yt_views} 播（频道共 {yt_pub} 公开 / {yt_views} 播）",
        },
        {
            "group": "轨道 A · S1 全季大电影 (20m 20s)",
            "label": "THE LAST SIGNAL S1 Full Movie (HD · vwL6skuHIRc)",
            "status": "✅ HD 已公开",
            "status_class": "ok",
            "window": "12-30 05:07 BJT 上线",
            "note": f"已通过验证并公开 HD 长片（{movie_views} 播 / {movie_likes} 赞）；Ep 01–06 全部 6 集引流评论已挂载",
        },
        {
            "group": "路线 4–6 · 3款扩展(CWS+AMO) + 47页pSEO",
            "label": "VaultTabs & TableMint CWS LIVE · 3款Firefox AMO待审 · 47页/60 URLs",
            "status": "✅ 2 CWS · 3 AMO 待审 · 60 URLs",
            "status_class": "ok",
            "window": "PH 01-05 / 01-07",
            "note": "3款Firefox AMO v1.0.0 全部提交 Awaiting Review（0 err/0 warn：ChatMint 6968803 / TableMint 6968816 / VaultTabs 6968841）；PH 01-05/01-07 首评已清洗复验，Gumroad PHLAUNCH $3 off (Jan 4–9 UTC) 已排期，Launching Next 已提交(/thanks/)；Netlify Deploy 6b383d8fbc523da77b5c5972（47页pSEO/60 URLs，/api/presets修复）；GitHub showcase 仓已上线",
        },
        {
            "group": "路线 1 · X (@Dkansjxj3hf)",
            "label": "临时限流标签静默冷却中（禁一切自动化操作）",
            "status": "⏸️ 冷却至 01-06",
            "status_class": "pause",
            "window": "2026-12-30 ~ 2027-01-06",
            "note": "已清空定时帖，永久废除批量自回复挂 .netlify.app 外链，本机同步亦已移除 X 访问",
        },
    ]


def build_milestones(new_tt_videos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    def _v(vid: str) -> tuple[int, int, bool]:
        item = next((x for x in new_tt_videos if str(x.get("id") or "") == vid), None)
        if not item:
            return 0, 0, False
        return int(item.get("views") or 0), int(item.get("likes") or 0), item.get("status_class") == "ok"

    cb_v, cb_l, _ = _v("7724497648308210974")
    cb2_v, cb2_l, _ = _v("7725081489112714526")
    hoa_v, hoa_l, _ = _v("7724866920465337631")
    tsc_v, tsc_l, _ = _v("7725323830276656415")
    cb3_v, cb3_l, cb3_live = _v("7725995771803274509")
    cb3_note = (
        f"CELLBLOCK Ep 03 ({cb3_v}/{cb3_l}赞) 已上线"
        if cb3_live
        else "CELLBLOCK Ep 03 (7725995771803274509) 已排期 2027-01-02 21:30 BJT"
    )
    return [
        {
            "id": "chrome-extensions",
            "title": "3 款本地优先扩展 (CWS + Firefox AMO)",
            "tag": "✅ 2 CWS LIVE · 3 AMO 待审",
            "tag_class": "ok",
            "desc": "VaultTabs & TableMint CWS LIVE（PH 01-05/01-07 首评已清洗复验，Launching Next VaultTabs 已达 /thanks/）；全部 3 款 Firefox AMO MV3 v1.0.0（0 err/0 warn）均已提交 Awaiting Review（ChatMint 6968803 / TableMint 6968816 / VaultTabs 6968841）；ChatMint $15 Gumroad LIVE，GitHub showcase 仓已上线。",
            "meta": "CWS 2 LIVE + AMO 3 Awaiting Review (6968803/6968816/6968841)",
            "links": [
                {
                    "label": "VaultTabs CWS",
                    "url": "https://chromewebstore.google.com/detail/knflbgjllbaldeaejjiagdmeghpamlmi",
                    "primary": True,
                },
                {
                    "label": "TableMint CWS",
                    "url": "https://chromewebstore.google.com/detail/iepommekondkoegjmfnampmlnmbdmidc",
                },
                {
                    "label": "ChatMint 详情页",
                    "url": "https://signalstack-studio.netlify.app/chatmint",
                },
                {
                    "label": "GitHub Showcase",
                    "url": "https://github.com/ljhl24506-cell/signalstack-extensions",
                },
            ],
        },
        {
            "id": "pseo-47",
            "title": "47 页 pSEO 计算器矩阵 (60 Sitemap URLs)",
            "tag": "✅ LIVE · 60 Sitemap URLs",
            "tag_class": "ok",
            "desc": "47 页交互式成本计算器（含新增 6 页 ChatMint / AI 对话导出工具）与 60 Sitemap URLs 已部署 Netlify（Deploy 6b383d8fbc523da77b5c5972），静态 /api/presets 404 已修复并补齐 JSON-LD 与 OG 预览。",
            "meta": "signalstack-studio.netlify.app/tools/ · 60 sitemap URLs",
            "links": [
                {
                    "label": "打开 /tools/ 矩阵",
                    "url": "https://signalstack-studio.netlify.app/tools/",
                    "primary": True,
                },
                {
                    "label": "FlowCost 主站",
                    "url": "https://signalstack-studio.netlify.app/",
                },
            ],
        },
        {
            "id": "gumroad-suite",
            "title": "Gumroad 5 款数字商品矩阵",
            "tag": "✅ 5 LIVE · PHLAUNCH $3 Off",
            "tag_class": "ok",
            "desc": "三款扩展 Pro 终身授权（各 $15）+ AI Cost & Routing Quick-Fix Kit（$19）+ Solo Operator Vault（$29），统一接入 /pricing 与 47 页 pSEO 结果 CTA；优惠码 PHLAUNCH（$3 off，Jan 4–9 UTC）已创建排期。",
            "meta": "$15 × 3 + $19 + $29 · PHLAUNCH Scheduled (Jan 4–9 UTC)",
            "links": [
                {
                    "label": "Pricing 总览页",
                    "url": "https://signalstack-studio.netlify.app/pricing",
                    "primary": True,
                },
                {
                    "label": "ChatMint $15",
                    "url": "https://5026056601902.gumroad.com/l/chatmint-pro",
                },
                {
                    "label": "Quick-Fix $19",
                    "url": "https://5026056601902.gumroad.com/l/knbckd",
                },
            ],
        },
        {
            "id": "track-b-comedy",
            "title": "轨道 B · 60s 原创搞笑三母题赛马",
            "tag": "🔥 5 LIVE" if cb3_live else "🔥 4 LIVE · Ep 03 排期",
            "tag_class": "ok",
            "desc": f"CELLBLOCK Ep 01 ({cb_v}/{cb_l}赞) · Ep 02 ({cb2_v}/{cb2_l}赞) · HOA Ep 01 ({hoa_v}/{hoa_l}赞) · TIP SCREEN COURT Ep 01 ({tsc_v}/{tsc_l}赞) 均已公开；{cb3_note}（Flow 余 3,861 积分）。",
            "meta": "TikTok @danxiaogu888 · Flow 余 3,861 积分",
            "links": [
                {
                    "label": "CELLBLOCK Ep 01",
                    "url": "https://www.tiktok.com/@danxiaogu888/video/7724497648308210974",
                    "primary": True,
                },
                {
                    "label": "去 Cinema 预览",
                    "url": "#cinema",
                },
            ],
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
        if v.get("platform") == "TikTok" and vid and vid not in DELETED_TT_IDS and not vid.startswith("tt-"):
            old_tt_map[vid] = dict(v)
        elif v.get("platform") in ("Shorts", "YouTube") and vid:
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
            status = "⏰ 已排期" if is_future else "已公开"
            status_cls = "wait" if is_future else "ok"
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

    # 3. YouTube Shorts (views + subscribers + per-video likes)
    yt_raw = raw.setdefault("youtube", {})
    yt_fetched, yt_subs = fetch_youtube_shorts()
    if yt_subs is not None:
        yt_raw["subscribers"] = yt_subs
    yt_likes_hits = 0
    if yt_fetched:
        merged_yt: dict[str, dict[str, Any]] = dict(old_yt_map)
        yt_ids = [item["id"] for item in yt_fetched if item.get("id")]
        fetched_yt_likes: dict[str, int | None] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
            fut_map = {ex.submit(fetch_youtube_video_likes, vid): vid for vid in yt_ids}
            for fut in concurrent.futures.as_completed(fut_map):
                vid = fut_map[fut]
                try:
                    fetched_yt_likes[vid] = fut.result()
                except Exception:
                    fetched_yt_likes[vid] = None
        for item in yt_fetched:
            vid = item["id"]
            prev = old_yt_map.get(vid, {})
            parsed_views = item.get("views")
            final_views = (
                max(int(prev.get("views") or 0), int(parsed_views))
                if parsed_views is not None
                else int(prev.get("views") or 0)
            )
            parsed_likes = fetched_yt_likes.get(vid)
            if parsed_likes is not None:
                yt_likes_hits += 1
                final_likes: int | None = max(int(prev.get("likes") or 0), int(parsed_likes))
            else:
                final_likes = int(prev.get("likes") or 0) if prev.get("likes") is not None else 0
            merged_yt[vid] = {
                "platform": "Shorts",
                "id": vid,
                "label": YT_KNOWN_LABELS.get(vid) or str(prev.get("label") or item["label"]),
                "status": "已公开",
                "status_class": "ok",
                "views": final_views,
                "likes": final_likes,
                "comments": int(prev.get("comments") or 0),
                "date": str(prev.get("date") or item["date"]),
                "url": f"https://www.youtube.com/shorts/{vid}",
            }
        new_yt_videos = list(merged_yt.values())
        yt_raw["views_sum"] = sum(int(v.get("views") or 0) for v in new_yt_videos)
        yt_likes_sum = sum(int(v.get("likes") or 0) for v in new_yt_videos)
        if yt_likes_hits > 0:
            yt_raw["likes_sum"] = max(int(yt_raw.get("likes_sum") or 0), yt_likes_sum)
        else:
            yt_raw["likes_sum"] = int(yt_raw.get("likes_sum") or yt_likes_sum)
        yt_raw["published_count"] = sum(1 for v in new_yt_videos if v["status_class"] == "ok")
        yt_raw["updated_at"] = now_str
        notes.append(
            f"yt=OK(n={len(new_yt_videos)},views={yt_raw['views_sum']},subs={yt_raw.get('subscribers', 0)},likes={yt_raw.get('likes_sum', 0)}[{yt_likes_hits}/{len(yt_ids)}])"
        )
    else:
        new_yt_videos = list(old_yt_map.values())
        notes.append(f"yt=KEPT(subs={yt_raw.get('subscribers', 0)})")

    merged_yt_by_id: dict[str, dict[str, Any]] = {str(v.get("id") or ""): dict(v) for v in new_yt_videos if v.get("id")}
    watch_hits = 0
    for vid in YT_WATCH_IDS:
        prev = old_yt_map.get(vid, {})
        fetched_w = fetch_youtube_watch_video(vid)
        parsed_views = fetched_w.get("views") if fetched_w else None
        parsed_likes = fetched_w.get("likes") if fetched_w else None
        if parsed_views is not None or parsed_likes is not None:
            watch_hits += 1
        final_views = max(int(prev.get("views") or 0), int(parsed_views)) if parsed_views is not None else int(prev.get("views") or 0)
        final_likes = max(int(prev.get("likes") or 0), int(parsed_likes)) if parsed_likes is not None else int(prev.get("likes") or 0)
        merged_yt_by_id[vid] = {
            "platform": "YouTube",
            "id": vid,
            "label": YT_KNOWN_LABELS.get(vid) or str(prev.get("label") or vid),
            "status": "已公开",
            "status_class": "ok",
            "views": final_views,
            "likes": final_likes,
            "comments": max(int(prev.get("comments") or 0), 1),
            "date": str(prev.get("date") or "12-30"),
            "url": f"https://www.youtube.com/watch?v={vid}",
        }
    if YT_WATCH_IDS:
        new_yt_videos = list(merged_yt_by_id.values())
        yt_raw["views_sum"] = sum(int(v.get("views") or 0) for v in new_yt_videos)
        yt_likes_sum = sum(int(v.get("likes") or 0) for v in new_yt_videos)
        if yt_likes_hits > 0 or watch_hits > 0:
            yt_raw["likes_sum"] = max(int(yt_raw.get("likes_sum") or 0), yt_likes_sum)
        else:
            yt_raw["likes_sum"] = int(yt_raw.get("likes_sum") or yt_likes_sum)
        yt_raw["published_count"] = sum(1 for v in new_yt_videos if v["status_class"] == "ok")
        yt_raw["comments_sum"] = max(int(yt_raw.get("comments_sum") or 0), sum(int(v.get("comments") or 0) for v in new_yt_videos))
        notes.append(f"yt_watch={watch_hits}/{len(YT_WATCH_IDS)}")

    # 4. Preserve X & GA4 from local authenticated captures
    x_raw = raw.setdefault("x", {})
    ga_raw = raw.setdefault("ga4", {})

    tt_views = int(tt_raw.get("views_sum") or 0)
    yt_views = int(yt_raw.get("views_sum") or 0)
    x_views = int(x_raw.get("known_views") or 38)
    ga_views = int(ga_raw.get("views_7d") or 0)
    views_total = tt_views + yt_views + x_views + ga_views

    tt_likes = int(tt_raw.get("profile_likes") or 0)
    yt_likes = int(yt_raw.get("likes_sum") or 0)
    x_likes = int(x_raw.get("known_likes") or 1)
    likes_total = tt_likes + yt_likes + x_likes

    tt_fl = int(tt_raw.get("followers") or 0)
    yt_fl = int(yt_raw.get("subscribers") or 0)
    x_fl = int(x_raw.get("followers") or 0)
    fl_total = tt_fl + yt_fl + x_fl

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
        yt_subs=yt_fl,
        yt_likes=yt_likes,
    )

    tt_top = max(new_tt_videos, key=lambda v: v.get("views", 0), default=None)
    yt_top = max(new_yt_videos, key=lambda v: v.get("views", 0), default=None)
    tt_over100 = sum(1 for v in new_tt_videos if v.get("views", 0) >= 100)
    tt_max_likes = max((v.get("likes") or 0) for v in new_tt_videos) if new_tt_videos else 0

    cb_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7724497648308210974"), None)
    cb_views = int(cb_item.get("views") or 0) if cb_item else 0
    cb_likes = int(cb_item.get("likes") or 0) if cb_item else 0
    cb2_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7725081489112714526"), None)
    cb2_views = int(cb2_item.get("views") or 0) if cb2_item else 0
    cb2_likes = int(cb2_item.get("likes") or 0) if cb2_item else 0
    hoa_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7724866920465337631"), None)
    hoa_views = int(hoa_item.get("views") or 0) if hoa_item else 0
    hoa_likes = int(hoa_item.get("likes") or 0) if hoa_item else 0
    tsc_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7725323830276656415"), None)
    tsc_views = int(tsc_item.get("views") or 0) if tsc_item else 0
    tsc_likes = int(tsc_item.get("likes") or 0) if tsc_item else 0
    cb3_item = next((v for v in new_tt_videos if str(v.get("id") or "") == "7725995771803274509"), None)
    cb3_live = bool(cb3_item and cb3_item.get("status_class") == "ok")
    cb3_views = int(cb3_item.get("views") or 0) if cb3_item else 0
    cb3_likes = int(cb3_item.get("likes") or 0) if cb3_item else 0
    cb3_summary = f"Ep 03 ({cb3_views}播/{cb3_likes}赞)" if cb3_live else "Ep 03 排期 01-02 21:30"

    tt_links = [
        {"label": "TikTok Studio 后台", "url": "https://www.tiktok.com/tiktokstudio/content", "primary": True},
        {"label": "@danxiaogu888 主页", "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}"},
        {"label": f"CELLBLOCK MEOW · {cb_views}播/{cb_likes}赞", "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/7724497648308210974"},
    ]
    if tt_top and str(tt_top.get("id") or "") != "7724497648308210974":
        tt_links.append({"label": f"Top 1 · {tt_top['views']}播", "url": tt_top["url"]})

    yt_links = [
        {"label": "YouTube Studio 后台", "url": f"https://studio.youtube.com/channel/{YT_CHANNEL_ID}/videos/short", "primary": True},
        {"label": "@ljhljh-i4n 频道", "url": "https://www.youtube.com/@ljhljh-i4n"},
        {"label": "S1 20m全季大电影 (HD)", "url": "https://www.youtube.com/watch?v=vwL6skuHIRc"},
    ]
    if yt_top:
        yt_links.append({"label": f"Top 1 · {yt_top['views']}播", "url": yt_top["url"]})

    base["updated_at"] = now_str
    base["sync_interval"] = "Cloud Auto-sync 1h (GitHub Actions)"
    base["strategy"] = "双轨视频（科幻S1收官 + TikTok 60s原创搞笑）+ 3款扩展(2 CWS LIVE · 3 Firefox AMO已提交待审) + 47页pSEO/60 URLs + X冷却至01-06"
    base["cloud_sync_notes"] = "; ".join(notes)
    base["totals"] = {
        "views_total": views_total,
        "views_label": f"{views_total}+",
        "views_sub": f"TikTok {tt_views} · YouTube {yt_views} · X {x_views}+ · Web {ga_views}",
        "likes_total": likes_total,
        "likes_label": str(likes_total),
        "likes_sub": f"TikTok {tt_likes} · YouTube {yt_likes} · X {x_likes}",
        "followers_total": fl_total,
        "followers_label": str(fl_total),
        "followers_sub": f"TikTok {tt_fl} · YouTube {yt_fl} · X {x_fl}",
        "published_total": tt_pub + yt_pub,
        "published_label": f"{tt_pub + yt_pub} 公开",
        "published_sub": f"TikTok {tt_pub}+{tt_sch}排期 · YouTube {yt_pub}",
        "ga4_views_7d": ga_views,
        "ga4_active_users_7d": int(ga_raw.get("active_users_7d") or 0),
        "ga4_events_7d": int(ga_raw.get("events_7d") or 0),
        "ga4_key_events_7d": int(ga_raw.get("key_events_7d") or 0),
        "ga4_organic_sessions": int(ga_raw.get("organic_sessions") or 0),
    }
    base["channels"] = [
        {
            "id": "tiktok",
            "title": "♪ TikTok · 轨道B 60s原创搞笑主阵地",
            "tag": f"✅ {tt_pub}公开 + {tt_sch}排期" if tt_sch else f"✅ {tt_pub}条已公开",
            "tag_class": "ok",
            "desc": f"@danxiaogu888 · {tt_views} 播 / {tt_likes} 赞 / {tt_fl} 粉 / {tt_raw.get('following', 0)} 关注；{tt_over100} 条破百（最高 {tt_top['views'] if tt_top else 0} 播、单条最高 {tt_max_likes} 赞）。轨道 B 三母题赛马：CELLBLOCK Ep 01 ({cb_views}播/{cb_likes}赞) · Ep 02 ({cb2_views}播/{cb2_likes}赞) · HOA Ep 01 ({hoa_views}播/{hoa_likes}赞) · TIP SCREEN COURT Ep 01 ({tsc_views}播/{tsc_likes}赞) · {cb3_summary}（Flow 余 3,861）。",
            "links": tt_links,
        },
        {
            "id": "youtube",
            "title": "▶ YouTube · 轨道A SignalStack Cinema (S1 6/6收官)",
            "tag": f"✅ {yt_pub}公开 · {yt_fl}粉",
            "tag_class": "ok",
            "desc": f"SignalStack Cinema (@ljhljh-i4n) · 累计 {yt_views} 播 / {yt_likes} 赞 / {yt_fl} 粉 / {yt_raw.get('comments_sum', 0)} 条评论。S1 6 集 Shorts + 20m20s HD 全季大电影 (vwL6skuHIRc) 已全部上线（7天验收点 2027-01-05）。",
            "links": yt_links,
        },
        {
            "id": "x",
            "title": "𝕏 X（Twitter）· 静默冷却中",
            "tag": f"⏸️ 冷却至 01-06",
            "tag_class": "pause",
            "desc": f"@Dkansjxj3hf · {x_raw.get('posts', 0)} 帖 / {x_raw.get('following', 0)} 关注 / {x_fl} 粉；2026-12-30 触发临时限流标签，已清空排期并静默冷却至 2027-01-06（0 自动化触碰）。",
            "links": [
                {"label": "@Dkansjxj3hf 主页", "url": "https://x.com/Dkansjxj3hf", "primary": True},
                {"label": "Day 1 置顶帖", "url": "https://x.com/Dkansjxj3hf/status/2136424540129685563"},
            ],
        },
        {
            "id": "web",
            "title": "🌐 3款跨端扩展 & 47页pSEO矩阵",
            "tag": "✅ 2 CWS · 3 AMO 待审 · 60 URLs",
            "tag_class": "ok",
            "desc": f"VaultTabs & TableMint CWS LIVE（PH 01-05/01-07 首评已清洗复验，Launching Next 已达 /thanks/）；全部 3 款 Firefox AMO MV3 v1.0.0（0 err/0 warn）已提交 Awaiting Review（ChatMint 6968803 / TableMint 6968816 / VaultTabs 6968841）；47 页 pSEO / 60 Sitemap URLs 已上线 Netlify（Deploy 6b383d8fbc523da77b5c5972，/api/presets 404 已修复）；GitHub showcase 仓已上线。GA4 近 7 天 {ga_views} Views / {ga_raw.get('active_users_7d', 0)} 活跃。",
            "links": [
                {"label": "VaultTabs 商店页", "url": "https://chromewebstore.google.com/detail/knflbgjllbaldeaejjiagdmeghpamlmi", "primary": True},
                {"label": "TableMint 商店页", "url": "https://chromewebstore.google.com/detail/iepommekondkoegjmfnampmlnmbdmidc"},
                {"label": "47页计算器目录", "url": "https://signalstack-studio.netlify.app/tools/"},
                {"label": "ChatMint 详情页", "url": "https://signalstack-studio.netlify.app/chatmint"},
                {"label": "GitHub Showcase", "url": "https://github.com/ljhl24506-cell/signalstack-extensions"},
            ],
        },
        {
            "id": "gumroad",
            "title": "💳 Gumroad · 3插件Pro($15) + $19 Kit + $29 Vault",
            "tag": "✅ 5款在售 · PHLAUNCH $3 Off",
            "tag_class": "ok",
            "desc": "全线 5 款数字商品已上线 Gumroad：VaultTabs Pro ($15) / TableMint Pro ($15) / ChatMint Pro ($15) / AI Cost Quick-Fix Kit ($19) / Solo Operator Vault ($29)，均已接入 /pricing 与 47 页 pSEO CTA；PHLAUNCH 优惠码（$3 off，Jan 4–9 UTC）已排期。",
            "links": [
                {"label": "Pricing 总览页", "url": "https://signalstack-studio.netlify.app/pricing", "primary": True},
                {"label": "VaultTabs $15", "url": "https://5026056601902.gumroad.com/l/vaulttabs-pro"},
                {"label": "TableMint $15", "url": "https://5026056601902.gumroad.com/l/tablemint-pro"},
                {"label": "ChatMint $15", "url": "https://5026056601902.gumroad.com/l/chatmint-pro"},
                {"label": "Quick-Fix $19", "url": "https://5026056601902.gumroad.com/l/knbckd"},
            ],
        },
    ]
    base["daily_history"] = daily_history
    base["videos"] = sorted(
        new_tt_videos + new_yt_videos,
        key=lambda v: (1 if v.get("status_class") == "wait" else 0, -(int(v.get("views") or 0))),
    )
    base["milestones"] = build_milestones(new_tt_videos)
    base["pipeline"] = build_pipeline(new_tt_videos, new_yt_videos, yt_pub, yt_views)

    METRICS_PATH.write_text(json.dumps(base, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"CLOUD_SYNC_OK {now_str} totals={base['totals']['views_label']}/{base['totals']['likes_label']}L/{base['totals']['followers_label']}F {'; '.join(notes)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
