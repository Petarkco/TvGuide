"""Refresh the small data files the guide pages read.

Run by .github/workflows/headlines.yml so the pages can read headlines from their own
site instead of going through a third-party relay. Each file is only rewritten when
its headlines change, so "updated" is the time of the last change.

  headlines.json       7NEWS, from its RSS feed          (seven.html)
  headlines-nine.json  nine.com.au, from its front page  (nine.html)
  captions-nine.json   which Nine programmes are captioned, from the yourtv.com.au guide (nine.html)
  guide-seven.json     Seven's Sydney schedule, from tvguidetonight.com.au (seven.html); that
                       site's API does not let other sites read it, so it is copied here

Headline files hold titles and links only.
"""
import json
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
LIMIT = 12
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/130.0 Safari/537.36",
}


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=30) as res:
        return res.read()


def seven() -> list[dict]:
    root = ET.fromstring(fetch("https://7news.com.au/rss"))
    items = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if title and link.startswith("https://7news.com.au/"):
            items.append({"title": title, "link": link})
    return items[:LIMIT]


def nine() -> list[dict]:
    """nine.com.au has no feed; its front page carries the article list as embedded JSON."""
    page = fetch("https://www.nine.com.au/").decode("utf-8", "replace")
    marker = "window.__APOLLO_STATE__ = "
    state, _ = json.JSONDecoder().raw_decode(page, page.index(marker) + len(marker))
    items, seen = [], set()
    for asset in state.values():
        if not isinstance(asset, dict) or asset.get("__typename") != "ArticleAsset":
            continue
        title = ((asset.get("headlines") or {}).get("headline") or "").strip()
        path = (((asset.get("urls") or {}).get("canonical") or {}).get("path") or "").strip()
        # news sections only: the page also lists sport, celebrity, shopping and so on
        if not title or not path.startswith(("/australia-news/", "/world-news/")) or path in seen:
            continue
        seen.add(path)
        items.append({"title": title, "link": "https://www.nine.com.au" + path})
    return items[:LIMIT]


_guide_days: dict[str, list] = {}


def guide_day(day: str) -> list:
    """The whole Sydney guide for a day: a large download, so fetched once per run."""
    if day not in _guide_days:
        url = f"https://www.yourtv.com.au/api/guide/?day={day}&timezone=Australia%2FSydney&format=json&region=73"
        _guide_days[day] = json.loads(fetch(url))
    return _guide_days[day]


def airing_flags(channel_id: int, out_name: str) -> list[dict]:
    """Start time, title and caption / widescreen flags for today's and tomorrow's programmes on a channel.

    The guide listing has no caption flag; each airing's own record does. Records already
    saved are reused, so a normal run only asks about airings it has not seen before.
    """
    try:
        known = {i["id"]: i for i in json.loads((ROOT / out_name).read_text(encoding="utf-8"))["items"]
                 if "widescreen" in i}
    except (OSError, ValueError, KeyError):
        known = {}
    sydney = ZoneInfo("Australia/Sydney")
    items, seen = [], set()
    for day in ("today", "tomorrow"):
        channel = next(c for c in guide_day(day)[0]["channels"] if c.get("id") == channel_id)
        for show in (s for block in channel["blocks"] for s in block["shows"]):
            if show["id"] in seen:
                continue
            seen.add(show["id"])
            if show["id"] in known:
                items.append(known[show["id"]])
                continue
            airing = json.loads(fetch(f"https://www.yourtv.com.au/api/airings/{show['id']}"))
            start = datetime.fromisoformat(airing["date"].replace("Z", "+00:00")).astimezone(sydney)
            items.append({
                "id": show["id"],
                "start": start.strftime("%Y-%m-%d %H:%M:%S"),
                "title": airing.get("title") or show.get("title") or "",
                "captions": bool(airing.get("subtitles") or airing.get("closedCaptions")),
                "widescreen": bool(airing.get("widescreen")),
            })
            time.sleep(0.25)   # go gently
    return sorted(items, key=lambda i: i["start"])


def tvgt_schedule(channel_id: str, out_name: str) -> list[dict]:
    """A channel's Sydney schedule from yesterday to two days ahead, from tvguidetonight.com.au.

    Each day there runs 4am to 4am and gives Sydney local start times with a duration in
    minutes. Yesterday is included because before 4am the programme on air is in its file.
    Movies also carry their lead actors, from each film's own page; those already saved are
    reused, so a normal run only asks about films it has not seen before.
    """
    try:
        known = {i["link"]: i["starring"] for i in json.loads((ROOT / out_name).read_text(encoding="utf-8"))["items"]
                 if i.get("link") and "starring" in i}
    except (OSError, ValueError, KeyError):
        known = {}
    today = datetime.now(ZoneInfo("Australia/Sydney")).date()
    items = {}
    for offset in range(-1, 3):
        day = (today + timedelta(days=offset)).isoformat()
        guide = json.loads(fetch(f"https://tvguidetonight.com.au/api/guide/sydney/{day}"))
        channel = next(c for c in guide["schedule"] if c["channel"]["id"] == channel_id)
        for listing in channel["listings"]:
            title = (listing.get("name") or "").strip()
            if not title or not listing.get("date") or not listing.get("duration"):
                continue
            start = datetime.fromisoformat(listing["date"])
            link = listing.get("link") or ""
            item = {
                "title": title,
                "start": start.strftime("%Y-%m-%d %H:%M:%S"),
                "end": (start + timedelta(minutes=listing["duration"])).strftime("%Y-%m-%d %H:%M:%S"),
                "rating": listing.get("rating") or "",
                "genre": ((listing.get("genres") or [""])[0] or "").strip(),
                "episode": (listing.get("episodeName") or "").strip(),
                "synopsis": (listing.get("synopsis") or "").strip(),
            }
            if "CC" in (listing.get("attributes") or []):   # Seven's guide marks captions here, when it does
                item["cc"] = True
            if link.startswith("/movies/"):
                item["movie"] = True
                item["link"] = link
            items[listing["date"]] = item   # days overlap at 4am: keyed by start so each airing appears once
        time.sleep(0.25)   # go gently
    for item in items.values():
        if not item.get("movie"):
            continue
        if item["link"] not in known:
            try:
                film = json.loads(fetch("https://tvguidetonight.com.au/api/programs" + item["link"]))
                known[item["link"]] = [str(n).strip() for n in (film.get("cast") or [])[:2] if str(n).strip()]
            except Exception:   # no cast line is better than no guide
                known[item["link"]] = []
            time.sleep(0.25)
        item["starring"] = known[item["link"]]
    return [items[k] for k in sorted(items)]


def write(name: str, items: list[dict]) -> None:
    out = ROOT / name
    try:
        if json.loads(out.read_text(encoding="utf-8")).get("items") == items:
            print(f"{name}: unchanged")
            return
    except (OSError, ValueError):
        pass
    data = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{name}: wrote {len(items)} items")


def main() -> int:
    failed = 0
    sources = (
        ("headlines.json", seven),
        ("headlines-nine.json", nine),
        ("captions-nine.json", lambda: airing_flags(18671, "captions-nine.json")),   # Nine, Sydney
        ("guide-seven.json", lambda: tvgt_schedule("104028", "guide-seven.json")),     # 7 Sydney
    )
    for name, source in sources:
        try:
            items = source()
            if not items:
                raise ValueError("nothing found")
            write(name, items)
        except Exception as exc:  # one source failing must not block the others
            print(f"{name}: {exc!r}", file=sys.stderr)
            failed += 1
    return 1 if failed == len(sources) else 0


if __name__ == "__main__":
    sys.exit(main())
