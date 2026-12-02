#!/usr/bin/env python3
"""Zero Gate watchdog — dead man's switch for silent Safqa jobs (no new account).

Checks, via the GitHub API + local file mtimes, that critical silent jobs are
still alive. A stale job => ntfy alert (once per job per stale episode).
Healthchecks.io equivalent without an account: we poll the jobs' own
heartbeats instead of waiting for pings.
"""
import json
import os
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATE = HERE / ".watchdog-state.json"
TOPIC_FILE = Path.home() / "workspace/deals-radar/ntfy-topic.txt"
PAT_FILE = Path.home() / "workspace/creds/github_pat_classic_omar08263.txt"

# name -> (kind, target, max_age_minutes)
CHECKS = {
    "mega-hunt (hourly)": ("workflow", "Omar08263/safqa-hunter:safqa-mega-hunt.yml", 150),
    "feed-hunt (2h)": ("workflow", "Omar08263/safqa-hunter:safqa-feed-hunt.yml", 300),
    "hot-lane (24/7 loop)": ("workflow-live", "Omar08263/safqa-hunter:safqa-hot-lane.yml", 450),
    "deals-radar (30m)": ("file", str(Path.home() / "workspace/deals-radar/runs.log"), 90),
    "win-gateway (6h)": ("file", str(Path.home() / "workspace/make-fun/win-gateway/state.json"), 450),
}


def gh(path: str, token: str) -> dict:
    req = urllib.request.Request(
        f"https://api.github.com/{path}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "safqa-zg-watchdog"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def workflow_age_min(repo_file: str, token: str, live_ok: bool) -> float | None:
    repo, wf = repo_file.split(":")
    data = gh(f"repos/{repo}/actions/workflows/{wf}/runs?per_page=5", token)
    runs = data.get("workflow_runs", [])
    if not runs:
        return None
    now = datetime.now(timezone.utc)
    for run in runs:
        if live_ok and run.get("status") in ("in_progress", "queued"):
            return 0.0
        if run.get("status") == "completed":
            ts = datetime.fromisoformat(run["updated_at"].replace("Z", "+00:00"))
            return (now - ts).total_seconds() / 60
    ts = datetime.fromisoformat(runs[0]["created_at"].replace("Z", "+00:00"))
    return (now - ts).total_seconds() / 60


def ntfy(title: str, body: str) -> int:
    try:
        topic = TOPIC_FILE.read_text().strip()
    except Exception:
        return 0
    if not topic:
        return 0
    req = urllib.request.Request(
        f"https://ntfy.sh/{topic}", data=body.encode(), method="POST",
        headers={"Title": title, "Priority": "urgent", "Tags": "skull"},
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
    token = PAT_FILE.read_text().strip()
    state = {}
    if STATE.exists():
        try:
            state = json.loads(STATE.read_text())
        except Exception:
            state = {}
    now = datetime.now(timezone.utc)
    print(f"watchdog — {now.isoformat()}")
    new_stale = []
    for name, (kind, target, max_age) in CHECKS.items():
        try:
            if kind == "workflow":
                age = workflow_age_min(target, token, live_ok=False)
            elif kind == "workflow-live":
                age = workflow_age_min(target, token, live_ok=True)
            else:
                p = Path(target)
                age = (now.timestamp() - p.stat().st_mtime) / 60 if p.exists() else None
        except Exception as e:
            age = None
            print(f"  {name}: check error {type(e).__name__}")
        stale = age is None or age > max_age
        print(f"  {name}: age={age if age is None else round(age, 1)}min max={max_age} -> {'STALE' if stale else 'ok'}")
        if stale and not state.get(name, False):
            new_stale.append((name, age, max_age))
        if not stale:
            state[name] = False
    if new_stale:
        body = " | ".join(
            f"{name} stale (age {round(age, 1) if age is not None else '?'} min, limit {max_age})"
            for name, age, max_age in new_stale
        ) + f" — {now.isoformat()}"
        st = ntfy("Safqa watchdog: silent job stale", body)
        print(f"  ALERT x{len(new_stale)} -> ntfy HTTP {st}")
        if st == 200:  # only mark alerted after real delivery; else retry next run
            for name, _, _ in new_stale:
                state[name] = True
    STATE.write_text(json.dumps(state, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
