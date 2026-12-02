#!/usr/bin/env python3
"""Zero Gate quota guard — Cloudflare D1 daily usage vs free-plan caps, with ntfy alerts.

Pattern (documented, no ready-made tool exists): GraphQL Analytics API
d1AnalyticsAdaptiveGroups -> sum.rowsRead / sum.rowsWritten, via the
custom.cloudflare surrogate token (zero approval cards). Runs on this VM.

Caps (free plan, per account per UTC day): reads 5,000,000 · writes 100,000.
Alerts at 50/80/95% once per threshold per day per account per metric (state file).
The ntfy topic is read from a file and never printed.
"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

ACCOUNTS = {
    "safqaeg": "d8144ffa208839893795dbac81f2438f",
    "sutoor": "8d3e5f42d1547fe22364454f6a57dcf8",
}
CAPS = {"rowsRead": 5_000_000, "rowsWritten": 100_000}
THRESHOLDS = [50, 80, 95]
HERE = Path(__file__).resolve().parent
STATE = HERE / ".quota-state.json"
TOPIC_FILE = Path.home() / "workspace/deals-radar/ntfy-topic.txt"

QUERY = """
query($tag: String!, $day: Date!) {
  viewer {
    accounts(filter: {accountTag: $tag}) {
      d1AnalyticsAdaptiveGroups(limit: 100, filter: {date_geq: $day, date_leq: $day}) {
        sum { rowsRead rowsWritten }
      }
    }
  }
}
"""


def gql(account_tag: str, day: str) -> dict:
    body = json.dumps({"query": QUERY, "variables": {"tag": account_tag, "day": day}}).encode()
    req = urllib.request.Request("https://api.cloudflare.com/client/v4/graphql", data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.cloudflare", allowed_hosts=["api.cloudflare.com"])
    with urllib.request.urlopen(req, timeout=60) as resp:
        return read_json_response(resp)


def ntfy(title: str, body: str, priority: str = "high") -> int:
    try:
        topic = TOPIC_FILE.read_text().strip()
    except Exception:
        return 0
    if not topic:
        return 0
    req = urllib.request.Request(
        f"https://ntfy.sh/{topic}", data=body.encode(), method="POST",
        headers={"Title": title, "Priority": priority, "Tags": "warning"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except Exception:
        pass
    # VM egress blocks ntfy.sh directly — fall back to the proven InstaBox
    # poster (deals-radar/alert.py), which also verifies delivery.
    poster = Path.home() / "workspace/deals-radar/alert.py"
    if poster.exists():
        import subprocess
        try:
            out = subprocess.run(
                ["python3", str(poster), title, body.replace("\n", " | ")],
                capture_output=True, text=True, timeout=360,
            ).stdout
            if "post: True" in out:
                return 200
        except Exception:
            pass
    return 0


def main() -> int:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    state = {}
    if STATE.exists():
        try:
            state = json.loads(STATE.read_text())
        except Exception:
            state = {}
    alerts = []
    print(f"D1 quota guard — {day} UTC")
    for name, tag in ACCOUNTS.items():
        data = gql(tag, day)
        if data.get("errors"):
            print(f"  {name}: GraphQL errors: {json.dumps(data['errors'])[:300]}")
            continue
        groups = (
            data.get("data", {}).get("viewer", {}).get("accounts", [{}])[0].get("d1AnalyticsAdaptiveGroups", [])
        )
        reads = sum(g.get("sum", {}).get("rowsRead", 0) for g in groups)
        writes = sum(g.get("sum", {}).get("rowsWritten", 0) for g in groups)
        for metric, val in (("rowsRead", reads), ("rowsWritten", writes)):
            pct = 100.0 * val / CAPS[metric]
            print(f"  {name} {metric}: {val:,} / {CAPS[metric]:,} = {pct:.1f}%")
            for th in THRESHOLDS:
                key = f"{day}|{name}|{metric}|{th}"
                if pct >= th and not state.get(key):
                    alerts.append((key, name, metric, val, pct, th))
    if alerts:
        lines = [
            f"{name} {metric}: {val:,} ({pct:.1f}% of daily free cap {CAPS[metric]:,}) [>={th}%]"
            for _, name, metric, val, pct, th in alerts
        ]
        st = ntfy(
            "Safqa D1 quota warning",
            " | ".join(lines) + f" — {day} UTC",
            priority="urgent" if any(th >= 95 for *_, th in alerts) else "high",
        )
        print(f"  ALERT x{len(alerts)} -> ntfy HTTP {st}")
        if st == 200:  # only mark sent after real delivery; else retry next run
            for key, *_ in alerts:
                state[key] = True
    STATE.write_text(json.dumps(state, indent=1))
    if not alerts:
        print("  no new threshold crossings")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
