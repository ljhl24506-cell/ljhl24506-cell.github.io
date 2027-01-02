#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""24/7 Cloud Telemetry Sync for SignalStack — TikTok-Only (@danxiaogu888).

Zero third-party dependencies (stdlib + system curl).
- Scrapes public TikTok profile & per-video SSR stats (@danxiaogu888).
- Web tools, browser extensions, X, YouTube, and Cinema page pruned on 2027-01-02.
- Maintains a rolling 14-day TikTok-only `daily_history` array for the dashboard bar chart.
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
CREATOR_REWARDS_FOLLOWERS = 10_000
CREATOR_REWARDS_VIEWS_30D = 100_000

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
    ("7724288586673130782", "历史存档 · Above The Clouds (3m33s)", "12-28 17:46"),
    ("7723964249541840159", "历史存档 · Dust Horizon (2m34s)", "12-27 20:47"),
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

# Verified TikTok-only daily history seeds (2026-12-25 .. 2027-01-01)
TIKTOK_HISTORY_SEEDS: list[dict[str, int | str]] = [
    {"date": "2026-12-25", "cum_views": 324, "cum_likes": 5, "cum_followers": 10},
    {"date": "2026-12-26", "cum_views": 1225, "cum_likes": 18, "cum_followers": 11},
    {"date": "2026-12-27", "cum_views": 2270, "cum_likes": 24, "cum_followers": 12},
    {"date": "2026-12-28", "cum_views": 2951, "cum_likes": 36, "cum_followers": 12},
    {"date": "2026-12-29", "cum_views": 3208, "cum_likes": 55, "cum_followers": 12},
    {"date": "2026-12-30", "cum_views": 3338, "cum_likes": 61, "cum_followers": 12},
    {"date": "2026-12-31", "cum_views": 3550, "cum_likes": 71, "cum_followers": 13},
    {"date": "2027-01-01", "cum_views": 3833, "cum_likes": 83, "cum_followers": 13},
]


def curl_fetch(url: str, timeout: int = 8, retries: int = 2) -> str:
    cmd = ["curl", "-sL", "--max-time", str(timeout), "-A", UA, url]
    for attempt in range(max(1, retries)):
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout + 3)
            if res.returncode == 0 and res.stdout:
                return res.stdout
        except Exception:
            pass
        if attempt + 1 < retries:
            time.sleep(1.0)
    return ""


def fetch_tiktok_profile() -> dict[str, int] | None:
    html = curl_fetch(f"https://www.tiktok.com/@{TIKTOK_HANDLE}", timeout=10, retries=2)
    if not html:
        return None
    m = re.search(r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html)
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


def fetch_tiktok_video(vid: str) -> dict[str, int] | None:
    html = curl_fetch(f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/{vid}", timeout=8, retries=2)
    m = re.search(r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html)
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
        stats = item.get("stats") or {}
        if not stats:
            return None
        return {
            "views": int(stats.get("playCount") or 0),
            "likes": int(stats.get("diggCount") or 0),
            "comments": int(stats.get("commentCount") or 0),
        }
    except Exception:
        return None


def is_future_bjt_short(short_str: str, now_bjt: dt.datetime) -> bool:
    m = re.match(r"^(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$", (short_str or "").strip())
    if not m:
        return False
    mo, dy, hh, mm = map(int, m.groups())
    try:
        cand = dt.datetime(now_bjt.year, mo, dy, hh, mm, tzinfo=BJT)
        if (now_bjt - cand).days > 180:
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
) -> list[dict[str, Any]]:
    by_date: dict[str, dict[str, Any]] = {}
    for seed in TIKTOK_HISTORY_SEEDS:
        by_date[str(seed["date"])] = dict(seed)

    for row in existing_history or []:
        dkey = str(row.get("date") or "").strip()
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", dkey) or dkey in by_date:
            continue
        # Preserve only TikTok-scoped rows (newer schema has tiktok_only=True or tt_views)
        if row.get("tiktok_only") or "tt_views" in row:
            tv = int(row.get("tt_views") if "tt_views" in row else (row.get("cum_views") or 0))
            tl = int(row.get("tt_likes") if "tt_likes" in row else (row.get("cum_likes") or 0))
            tf = int(row.get("cum_followers") or 0) if row.get("tiktok_only") else 0
            by_date[dkey] = {
                "date": dkey,
                "cum_views": tv,
                "cum_likes": tl,
                "cum_followers": tf,
            }

    prev_today = by_date.get(today_str, {})
    by_date[today_str] = {
        "date": today_str,
        "cum_views": cum_views if cum_views > 0 else int(prev_today.get("cum_views") or 0),
        "cum_likes": cum_likes if cum_likes > 0 else int(prev_today.get("cum_likes") or 0),
        "cum_followers": cum_followers if cum_followers > 0 else int(prev_today.get("cum_followers") or 0),
    }

    ordered: list[dict[str, Any]] = []
    prev_row: dict[str, Any] | None = None
    for dkey in sorted(by_date.keys()):
        raw_r = by_date[dkey]
        cv = int(raw_r.get("cum_views") or 0)
        cl = int(raw_r.get("cum_likes") or 0)
        cf = int(raw_r.get("cum_followers") or 0)
        if prev_row is None:
            dv, dl, df = cv, cl, cf
        else:
            dv = max(0, cv - int(prev_row["cum_views"]))
            dl = max(0, cl - int(prev_row["cum_likes"]))
            df = cf - int(prev_row["cum_followers"])
        entry = {
            "date": dkey,
            "tiktok_only": True,
            "cum_views": cv,
            "cum_likes": cl,
            "cum_followers": cf,
            "delta_views": dv,
            "delta_likes": dl,
            "delta_followers": df,
        }
        ordered.append(entry)
        prev_row = entry
    return ordered[-14:]


def build_milestones(
    new_tt_videos: list[dict[str, Any]],
    tt_views: int,
    tt_fl: int,
) -> list[dict[str, Any]]:
    def _v(vid: str) -> tuple[int, int, int, bool]:
        item = next((x for x in new_tt_videos if str(x.get("id") or "") == vid), None)
        if not item:
            return 0, 0, 0, False
        return (
            int(item.get("views") or 0),
            int(item.get("likes") or 0),
            int(item.get("comments") or 0),
            item.get("status_class") == "ok",
        )

    cb_v, cb_l, cb_c, _ = _v("7724497648308210974")
    cb2_v, cb2_l, cb2_c, _ = _v("7725081489112714526")
    hoa_v, hoa_l, hoa_c, _ = _v("7724866920465337631")
    tsc_v, tsc_l, tsc_c, _ = _v("7725323830276656415")
    cb3_v, cb3_l, cb3_c, cb3_live = _v("7725995771803274509")
    cb3_note = (
        f"CELLBLOCK Ep 03 ({cb3_v}播/{cb3_l}赞/{cb3_c}评) 已上线"
        if cb3_live
        else "CELLBLOCK Ep 03 (7725995771803274509) 排期 2027-01-02 21:30 BJT"
    )
    fl_gap = max(0, CREATOR_REWARDS_FOLLOWERS - tt_fl)
    vw_gap = max(0, CREATOR_REWARDS_VIEWS_30D - tt_views)

    return [
        {
            "id": "tiktok-original-comedy",
            "title": "TikTok 60s+ 原创搞笑破池测试",
            "tag": "🔥 5 LIVE" if cb3_live else "🔥 4 LIVE · Ep 03 排期",
            "tag_class": "ok",
            "desc": (
                f"CELLBLOCK Ep 01 ({cb_v}播/{cb_l}赞/{cb_c}评) · "
                f"Ep 02 ({cb2_v}播/{cb2_l}赞/{cb2_c}评) · "
                f"HOA Ep 01 ({hoa_v}播/{hoa_l}赞/{hoa_c}评) · "
                f"TIP SCREEN COURT Ep 01 ({tsc_v}播/{tsc_l}赞/{tsc_c}评) · {cb3_note}。"
            ),
            "meta": f"@{TIKTOK_HANDLE} · Flow 余 3,861 积分",
            "links": [
                {
                    "label": "TikTok Studio 后台",
                    "url": "https://www.tiktok.com/tiktokstudio/content",
                    "primary": True,
                },
                {
                    "label": "CELLBLOCK Ep 01",
                    "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/7724497648308210974",
                },
            ],
        },
        {
            "id": "creator-rewards-gate",
            "title": "Creator Rewards 官方盈利门槛进度",
            "tag": "达标中" if (fl_gap == 0 and vw_gap == 0) else "未达标",
            "tag_class": "ok" if (fl_gap == 0 and vw_gap == 0) else "wait",
            "desc": (
                f"门槛：10,000 粉 + 近30天 100,000 播 + 单条 >60s 原创 + 官方支持地区。"
                f"当前 {tt_fl:,} 粉（差 {fl_gap:,}），累计 {tt_views:,} 播（差 {vw_gap:,}）。"
            ),
            "meta": "2027-01-18 止损闸门 · 无破池起色即停投",
            "links": [
                {
                    "label": f"@{TIKTOK_HANDLE} 主页",
                    "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}",
                    "primary": True,
                },
            ],
        },
    ]


def build_pipeline(new_tt_videos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    cb3 = next((v for v in new_tt_videos if str(v.get("id") or "") == "7725995771803274509"), None)
    cb3_live = bool(cb3 and cb3.get("status_class") == "ok")
    cb3_status = "✅ 已上线" if cb3_live else "⏰ 已排期"
    cb3_note = (
        f"实测 {cb3.get('views', 0)} 播 / {cb3.get('likes', 0)} 赞 / {cb3.get('comments', 0)} 评"
        if cb3_live
        else "64.93s 紧剪版，验证能否打破 ~250 播 / 0 评基础池"
    )
    return [
        {
            "group": "TikTok 排期",
            "label": "CELLBLOCK MEOW · Ep 03 猫薄荷卧底案",
            "status": cb3_status,
            "status_class": "ok" if cb3_live else "wait",
            "window": "2027-01-02 21:30 BJT",
            "note": cb3_note,
        },
        {
            "group": "账号优化",
            "label": f"@{TIKTOK_HANDLE} 解锁修改纯搞笑显示名",
            "status": "待执行",
            "status_class": "wait",
            "window": "2027-01-03+",
            "note": "原显示名锁定至 2027-01-02",
        },
        {
            "group": "破评备选",
            "label": "WHO WAS WRONG? · Ep 01 二元站队试点",
            "status": "已备脚本",
            "status_class": "pause",
            "window": "视 Ep 03 表现决定",
            "note": "65.09s 预审完成（0 积分消耗），中段投票专攻破零评论",
        },
        {
            "group": "止损闸门",
            "label": "Google AI Ultra 续费截止复盘",
            "status": "观察中",
            "status_class": "wait",
            "window": "2027-01-18",
            "note": "未破池起色即停止投入不再续费",
        },
    ]


def main() -> int:
    now_bjt = dt.datetime.now(BJT)
    now_str = now_bjt.strftime("%Y-%m-%d %H:%M BJT")
    today_str = now_bjt.strftime("%Y-%m-%d")

    old_data: dict[str, Any] = {}
    if METRICS_PATH.exists():
        try:
            old_data = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
        except Exception:
            old_data = {}

    old_tt_raw = ((old_data.get("raw") or {}).get("tiktok")) or {}
    old_tt_map: dict[str, dict[str, Any]] = {}
    for v in old_data.get("videos", []):
        vid = str(v.get("id") or "")
        if v.get("platform") == "TikTok" and vid and vid not in DELETED_TT_IDS and not vid.startswith("tt-"):
            old_tt_map[vid] = dict(v)

    notes: list[str] = []

    # 1. TikTok profile
    tt_raw: dict[str, Any] = {
        "followers": int(old_tt_raw.get("followers") or 0),
        "following": int(old_tt_raw.get("following") or 0),
        "profile_likes": int(old_tt_raw.get("profile_likes") or 0),
        "views_sum": int(old_tt_raw.get("views_sum") or 0),
        "published_count": int(old_tt_raw.get("published_count") or 0),
        "scheduled_count": int(old_tt_raw.get("scheduled_count") or 0),
        "updated_at": str(old_tt_raw.get("updated_at") or now_str),
    }
    tt_prof = fetch_tiktok_profile()
    if tt_prof:
        if tt_prof["followers"] > 0 or tt_raw["followers"] == 0:
            tt_raw["followers"] = tt_prof["followers"]
        tt_raw["following"] = tt_prof["following"]
        if tt_prof["profile_likes"] >= tt_raw["profile_likes"]:
            tt_raw["profile_likes"] = tt_prof["profile_likes"]
        tt_raw["updated_at"] = now_str
        notes.append(f"tt_prof=OK(fl={tt_raw['followers']},lk={tt_raw['profile_likes']})")
    else:
        notes.append("tt_prof=KEPT")

    # 2. TikTok videos
    catalog_map: dict[str, tuple[str, str]] = {
        vid: (lbl, dt_s) for vid, lbl, dt_s in TT_CATALOG if vid not in DELETED_TT_IDS
    }
    for vid, v in old_tt_map.items():
        if re.match(r"^\d{15,}$", vid) and vid not in catalog_map:
            catalog_map[vid] = (str(v.get("label") or vid), str(v.get("date") or ""))

    fetch_ids = [
        vid for vid, (_, sched_date) in catalog_map.items()
        if not is_future_bjt_short(sched_date, now_bjt)
    ]
    fetched_tt: dict[str, dict[str, int] | None] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        fut_map = {ex.submit(fetch_tiktok_video, vid): vid for vid in fetch_ids}
        for fut in concurrent.futures.as_completed(fut_map):
            vid = fut_map[fut]
            try:
                fetched_tt[vid] = fut.result()
            except Exception:
                fetched_tt[vid] = None

    new_tt_videos: list[dict[str, Any]] = []
    tt_ok_hits = 0
    for vid, (label, sched_date) in catalog_map.items():
        prev = old_tt_map.get(vid, {})
        stats = fetched_tt.get(vid)
        if stats is not None:
            tt_ok_hits += 1
            new_tt_videos.append(
                {
                    "platform": "TikTok",
                    "id": vid,
                    "label": label,
                    "status": "已公开",
                    "status_class": "ok",
                    "views": max(int(prev.get("views") or 0), stats["views"]),
                    "likes": max(int(prev.get("likes") or 0), stats["likes"]),
                    "comments": max(int(prev.get("comments") or 0), stats["comments"]),
                    "date": sched_date or str(prev.get("date") or ""),
                    "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/{vid}",
                }
            )
        else:
            is_future = is_future_bjt_short(sched_date, now_bjt)
            new_tt_videos.append(
                {
                    "platform": "TikTok",
                    "id": vid,
                    "label": label,
                    "status": "⏰ 已排期" if is_future else "已公开",
                    "status_class": "wait" if is_future else "ok",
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
    tt_raw["profile_likes"] = max(tt_raw["profile_likes"], row_likes_sum)
    tt_raw["published_count"] = sum(1 for v in new_tt_videos if v["status_class"] == "ok")
    tt_raw["scheduled_count"] = sum(1 for v in new_tt_videos if v["status_class"] == "wait")
    if tt_ok_hits > 0:
        tt_raw["updated_at"] = now_str

    tt_views = int(tt_raw["views_sum"])
    tt_likes = int(tt_raw["profile_likes"])
    tt_fl = int(tt_raw["followers"])
    tt_pub = int(tt_raw["published_count"])
    tt_sch = int(tt_raw["scheduled_count"])
    tt_comments = sum(int(v.get("comments") or 0) for v in new_tt_videos)
    tt_over100 = sum(1 for v in new_tt_videos if int(v.get("views") or 0) >= 100)
    tt_max_likes = max((int(v.get("likes") or 0) for v in new_tt_videos), default=0)
    tt_top = max(new_tt_videos, key=lambda v: int(v.get("views") or 0), default=None)

    daily_history = update_daily_history(
        old_data.get("daily_history"),
        today_str,
        cum_views=tt_views,
        cum_likes=tt_likes,
        cum_followers=tt_fl,
    )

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
        {"label": f"@{TIKTOK_HANDLE} 主页", "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}"},
        {"label": f"CELLBLOCK Ep 01 · {cb_views}播/{cb_likes}赞", "url": f"https://www.tiktok.com/@{TIKTOK_HANDLE}/video/7724497648308210974"},
    ]
    if tt_top and str(tt_top.get("id") or "") != "7724497648308210974":
        tt_links.append({"label": f"Top 1 · {tt_top['views']}播", "url": tt_top["url"]})

    fl_pct = round(100.0 * tt_fl / CREATOR_REWARDS_FOLLOWERS, 2)
    vw_pct = round(100.0 * tt_views / CREATOR_REWARDS_VIEWS_30D, 2)

    payload: dict[str, Any] = {
        "schema_version": 2,
        "updated_at": now_str,
        "sync_interval": "Cloud Auto-sync 1h (GitHub Actions · TikTok-Only)",
        "strategy": "仅保留 TikTok @danxiaogu888（60s+ 原创搞笑单线）",
        "totals": {
            "views_total": tt_views,
            "views_label": f"{tt_views:,}",
            "views_sub": f"公开 {tt_pub} 条 · 累计评论 {tt_comments}",
            "likes_total": tt_likes,
            "likes_label": f"{tt_likes:,}",
            "likes_sub": f"单条最高 {tt_max_likes} 赞 · 破百 {tt_over100} 条",
            "followers_total": tt_fl,
            "followers_label": f"{tt_fl:,}",
            "followers_sub": f"@{TIKTOK_HANDLE} · 关注 {tt_raw['following']}",
            "published_total": tt_pub,
            "published_label": f"{tt_pub} 公开",
            "published_sub": f"排期中 {tt_sch} 条",
            "monetization_label": f"{tt_fl:,} / 10,000 粉",
            "monetization_sub": f"粉丝 {fl_pct}% · 播放 {tt_views:,} / 100,000 ({vw_pct}%)",
        },
        "raw": {
            "tiktok": tt_raw,
        },
        "channels": [
            {
                "id": "tiktok",
                "title": "♪ TikTok · 唯一保留主线（60s+ 原创搞笑）",
                "tag": f"✅ {tt_pub}公开 + {tt_sch}排期" if tt_sch else f"✅ {tt_pub}公开",
                "tag_class": "ok",
                "desc": (
                    f"@{TIKTOK_HANDLE} · {tt_views:,} 播 / {tt_likes:,} 赞 / {tt_fl:,} 粉 / {tt_raw['following']} 关注；"
                    f"{tt_over100} 条破百（最高 {tt_top['views'] if tt_top else 0} 播、单条最高 {tt_max_likes} 赞）。"
                    f"近期原创：CELLBLOCK Ep 01 ({cb_views}/{cb_likes}赞) · Ep 02 ({cb2_views}/{cb2_likes}赞) · "
                    f"HOA Ep 01 ({hoa_views}/{hoa_likes}赞) · TIP SCREEN COURT Ep 01 ({tsc_views}/{tsc_likes}赞) · {cb3_summary}。"
                ),
                "links": tt_links,
            }
        ],
        "milestones": build_milestones(new_tt_videos, tt_views, tt_fl),
        "videos": sorted(
            new_tt_videos,
            key=lambda v: (1 if v.get("status_class") == "wait" else 0, -(int(v.get("views") or 0))),
        ),
        "pipeline": build_pipeline(new_tt_videos),
        "cloud_sync_notes": "; ".join(notes),
        "daily_history": daily_history,
    }

    METRICS_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"CLOUD_SYNC_OK {now_str} tt_only={tt_views}/{tt_likes}L/{tt_fl}F {'; '.join(notes)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
