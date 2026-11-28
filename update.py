"""Downloads the Pointercrate list into demons.json. GitHub runs this every hour."""
import json
import urllib.request
from datetime import datetime, timezone

API = "https://pointercrate.com/api"


def get(path):
    request = urllib.request.Request(
        API + path,
        headers={"Accept": "application/json", "User-Agent": "TheSky-demonlist"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


info = get("/v1/list_information/")
demons = []
after = 0
while True:
    page = get(f"/v2/demons/listed/?limit=100&after={after}")
    demons += page
    if len(page) < 100:
        break
    after = page[-1]["position"]

if not demons:
    raise SystemExit("Pointercrate returned an empty list")

with open("demons.json", "w", encoding="utf-8") as file:
    json.dump(
        {
            "updated": datetime.now(timezone.utc).isoformat(),
            "mainSize": info["list_size"],
            "extSize": info["extended_list_size"],
            "demons": demons,
        },
        file,
    )
print(f"Saved {len(demons)} demons")
