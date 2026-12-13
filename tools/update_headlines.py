"""Fetch the 7NEWS RSS feed and write headlines.json (titles and links only).

Run by .github/workflows/headlines.yml so the page can read headlines from its own
site instead of going through a third-party relay. The file is only rewritten when
the headlines change, so "updated" is the time of the last change.
"""
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

FEED = "https://7news.com.au/rss"
OUT = Path(__file__).resolve().parent.parent / "headlines.json"
LIMIT = 12


def main() -> int:
    req = urllib.request.Request(FEED, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36",
        "Accept": "application/rss+xml, application/xml, text/xml",
    })
    with urllib.request.urlopen(req, timeout=30) as res:
        root = ET.fromstring(res.read())

    items = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if title and link.startswith("https://7news.com.au/"):
            items.append({"title": title, "link": link})
        if len(items) == LIMIT:
            break
    if not items:
        print("No headlines found in feed", file=sys.stderr)
        return 1

    try:
        if json.loads(OUT.read_text(encoding="utf-8")).get("items") == items:
            print("Headlines unchanged")
            return 0
    except (OSError, ValueError):
        pass

    data = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items}
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {len(items)} headlines")
    return 0


if __name__ == "__main__":
    sys.exit(main())
