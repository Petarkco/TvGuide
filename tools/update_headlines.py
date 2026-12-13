"""Refresh the headline files the guide pages read (titles and links only).

Run by .github/workflows/headlines.yml so the pages can read headlines from their own
site instead of going through a third-party relay. Each file is only rewritten when
its headlines change, so "updated" is the time of the last change.

  headlines.json       7NEWS, from its RSS feed          (seven.html)
  headlines-nine.json  nine.com.au, from its front page  (nine.html)
"""
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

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
    print(f"{name}: wrote {len(items)} headlines")


def main() -> int:
    failed = 0
    for name, source in (("headlines.json", seven), ("headlines-nine.json", nine)):
        try:
            items = source()
            if not items:
                raise ValueError("no headlines found")
            write(name, items)
        except Exception as exc:  # one source failing must not block the other
            print(f"{name}: {exc!r}", file=sys.stderr)
            failed += 1
    return 1 if failed == 2 else 0


if __name__ == "__main__":
    sys.exit(main())
