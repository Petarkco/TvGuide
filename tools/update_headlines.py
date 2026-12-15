"""Refresh the small data files the guide pages read.

Run by .github/workflows/headlines.yml so the pages can read headlines from their own
site instead of going through a third-party relay. Each file is only rewritten when
its headlines change, so "updated" is the time of the last change.

  headlines.json       7NEWS, from its RSS feed          (seven.html)
  headlines-nine.json  nine.com.au, from its front page  (nine.html)
  headlines-abc.json   ABC News, NSW and sport RSS feeds (abc.html); these also keep each
                       story's one-line summary, which the ABC pages show under the headline
  captions-nine.json   which Nine programmes are captioned, from the yourtv.com.au guide (nine.html)
  shows-nine.json      9now's shows and their key art, from its genre pages (nine2003.html);
                       refetched at most every twelve hours
  guide-seven.json     Seven's Sydney schedule, from tvguidetonight.com.au (seven.html); that
                       site's API does not let other sites read it, so it is copied here

Headline files hold titles and links only, apart from headlines-abc.json.
"""
import html
import json
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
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


SYDNEY = ZoneInfo("Australia/Sydney")
MAX_AGE = timedelta(days=2)   # a ticker carries today's news, not last month's

# Headlines a news ticker would not run: teasers, reader-facing pieces, guides, rankings.
_NOT_TICKER = re.compile(
    r"^\W*(\w+\s)?moment\b"          # "Moment medic realised…", "Beautiful moment as…"
    r"|(^|:\s*)(inside|watch|revealed|what to know|how|why|here’s|here's|the \w+ for)\b"
    r"|\b(you|your|you’re|you're)\b"
    r"|\?"
    r"|\bguide\b|\bbest time\b|\bworst to best\b|\bfind of a lifetime\b"
    r"|\bper cent off\b|%\s*off\b|\$\d[\d,]*\s*off\b|\bsale\b|\bshoppers\b",
    re.IGNORECASE,
)
# opening and closing quote marks; a closing ’ is also an apostrophe, as in "Don’t"
_OPEN, _CLOSE = "'\"‘“", "'\"’”"


def ticker_title(title: str) -> str | None:
    """The headline as a ticker would run it, or None if a ticker would not run it at all."""
    title = " ".join(title.split())
    # a ticker does not open on a quote: "'Felt a zap': Moment medic realised…"
    if re.match(rf"^[{_OPEN}].+?[{_CLOSE}]\s*:", title):
        return None
    # but a quote tacked on the end can go: "Warning as cash withdrawals surge: 'Don't drain…'"
    title = re.sub(rf":\s*[{_OPEN}].*[{_CLOSE}]$", "", title).strip()
    if not title or _NOT_TICKER.search(title):
        return None
    return title


# 7NEWS sections a ticker draws on; entertainment only when someone has died
_SEVEN_SECTIONS = ("news", "politics", "business", "weather", "sport")
_DEATH = re.compile(r"\b(dies|died|dead|death)\b", re.IGNORECASE)

# A bulletin runs news, then sport, then weather; each keeps a few places so a busy news
# day does not crowd the others out. Places a group cannot fill go to news.
_SPORT_PLACES, _WEATHER_PLACES = 3, 2
_WEATHER = re.compile(
    r"\b(weather|forecast|heatwave|swelters?|scorching|temperatures?|degrees?|\d+C"
    r"|storms?|thunderstorms?|rain|rainfall|hail|cyclone|snow)\b",
    re.IGNORECASE,
)


def bulletin(items: list[dict]) -> list[dict]:
    """Newest-first items with a "kind" of news, sport or weather, as news, sport, weather."""
    groups = {k: [i for i in items if i["kind"] == k] for k in ("news", "sport", "weather")}
    sport = groups["sport"][:_SPORT_PLACES]
    weather = groups["weather"][:_WEATHER_PLACES]
    news = groups["news"][:LIMIT - len(sport) - len(weather)]
    # too little news: give its places back to sport
    sport = groups["sport"][:LIMIT - len(news) - len(weather)]
    return [{"title": i["title"], "link": i["link"]} for i in news + sport + weather]


def seven() -> list[dict]:
    root = ET.fromstring(fetch("https://7news.com.au/rss"))
    now = datetime.now(timezone.utc)
    items = []
    for item in root.iter("item"):
        title = ticker_title(item.findtext("title") or "")
        link = (item.findtext("link") or "").strip()
        if not title or not link.startswith("https://7news.com.au/"):
            continue
        section = link.removeprefix("https://7news.com.au/").split("/")[0]
        if section not in _SEVEN_SECTIONS and not (section == "entertainment" and _DEATH.search(title)):
            continue
        try:
            if now - parsedate_to_datetime(item.findtext("pubDate") or "") > MAX_AGE:
                continue
        except (TypeError, ValueError):
            pass
        if section == "sport":
            kind = "sport"
        elif (section == "weather" and "/earthquakes/" not in link) or _WEATHER.search(title):
            kind = "weather"   # earthquakes are filed under weather but are news
        else:
            kind = "news"
        items.append({"title": title, "link": link, "kind": kind})
    return bulletin(items)


def nine() -> list[dict]:
    """nine.com.au has no feed; its front page carries the article list as embedded JSON."""
    page = fetch("https://www.nine.com.au/").decode("utf-8", "replace")
    marker = "window.__APOLLO_STATE__ = "
    state, _ = json.JSONDecoder().raw_decode(page, page.index(marker) + len(marker))
    oldest = (datetime.now(SYDNEY) - MAX_AGE).strftime("%Y%m%d")
    items, seen = [], set()
    for asset in state.values():
        if not isinstance(asset, dict) or asset.get("__typename") != "ArticleAsset":
            continue
        title = ticker_title((asset.get("headlines") or {}).get("headline") or "")
        path = (((asset.get("urls") or {}).get("canonical") or {}).get("path") or "").strip()
        # news sections only: the page also lists sport, celebrity, shopping and so on
        if not title or not path.startswith(("/australia-news/", "/world-news/")) or path in seen:
            continue
        if "/60-minutes/" in path:   # long-form features, not news
            continue
        # the front page keeps old stories for months; the date is in the address
        dated = re.search(r"-(\d{8})-p\w+\.html$", path)
        if dated and dated.group(1) < oldest:
            continue
        seen.add(path)
        items.append({"title": title, "link": "https://www.nine.com.au" + path,
                      "kind": "weather" if _WEATHER.search(title) else "news"})
    return bulletin(items)   # Nine's list here is news sections only, so it has no sport


_ABC_NSW = "https://www.abc.net.au/news/feed/52498/rss.xml"      # NSW: Digital 44 was a Sydney service
_ABC_SPORT = "https://www.abc.net.au/news/feed/2942460/rss.xml"
_ABC_NEWS_PLACES, _ABC_SPORT_PLACES = 12, 9   # four pages of three, then three pages of sport


def _abc_feed(url: str) -> list[dict]:
    """Newest-first stories from an ABC feed: headline, one-line summary and link."""
    now = datetime.now(timezone.utc)
    items = []
    for item in ET.fromstring(fetch(url)).iter("item"):
        title = ticker_title(item.findtext("title") or "")
        link = (item.findtext("link") or "").strip()
        if not title or not link.startswith("https://www.abc.net.au/"):
            continue
        try:
            if now - parsedate_to_datetime(item.findtext("pubDate") or "") > MAX_AGE:
                continue
        except (TypeError, ValueError):
            pass
        summary = html.unescape(re.sub(r"<[^>]+>", " ", item.findtext("description") or ""))
        items.append({"title": title, "summary": " ".join(summary.split()), "link": link})
    return items


def abc() -> list[dict]:
    """NSW news, then sport. Sport stories also filed under NSW are kept for the sport pages."""
    all_sport = _abc_feed(_ABC_SPORT)
    sport = all_sport[:_ABC_SPORT_PLACES]
    sport_links = {i["link"] for i in all_sport}
    news = [i for i in _abc_feed(_ABC_NSW) if i["link"] not in sport_links][:_ABC_NEWS_PLACES]
    return [{**i, "kind": "news"} for i in news] + [{**i, "kind": "sport"} for i in sport]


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


_SHOW_CARD = re.compile(
    r'<h2 class="show_card__name">(.*?)</h2>.*?<source type="image/webp" srcSet="([^"]*)"', re.DOTALL)
SHOWS_MAX_AGE = timedelta(hours=12)   # the genre pages are large and the key art changes rarely


def nine_shows(out_name: str) -> list[dict]:
    """Every show on 9now's genre pages with its 16:9 key art, for the promo panel (nine2003.html)."""
    try:
        saved = json.loads((ROOT / out_name).read_text(encoding="utf-8"))
        age = datetime.now(timezone.utc) - datetime.fromisoformat(saved["updated"].replace("Z", "+00:00"))
        if age < SHOWS_MAX_AGE and saved["items"]:
            return saved["items"]
    except (OSError, ValueError, KeyError):
        pass
    genres = sorted(set(re.findall(r'href="/shows/([a-z0-9-]+)"', fetch("https://www.9now.com.au/genres").decode("utf-8"))))
    shows = {}
    for genre in genres:
        try:
            page = fetch(f"https://www.9now.com.au/shows/{genre}").decode("utf-8")
        except Exception:   # one genre failing leaves the others
            continue
        for name, srcset in _SHOW_CARD.findall(page):
            name = html.unescape(re.sub(r"<[^>]+>", "", name)).strip()
            sizes = {int(w): u for u, w in re.findall(r"(\S+) (\d+)w", srcset)}
            if name and sizes and name not in shows:
                shows[name] = sizes.get(480) or sizes[min(sizes, key=lambda w: abs(w - 480))]
        time.sleep(0.25)   # go gently
    return [{"title": t, "image": shows[t]} for t in sorted(shows)]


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
        ("headlines-abc.json", abc),
        ("captions-nine.json", lambda: airing_flags(18671, "captions-nine.json")),   # Nine, Sydney
        ("guide-seven.json", lambda: tvgt_schedule("104028", "guide-seven.json")),     # 7 Sydney
        ("shows-nine.json", lambda: nine_shows("shows-nine.json")),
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
