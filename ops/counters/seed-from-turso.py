#!/usr/bin/env python3
"""Seed catalog_counters (migration 0017) — 2026-12-03 D1 read-quota fix.

Modes:
  --turso   Bootstrap values from Turso (the full heavy catalog lives there).
            NOTE semantics: Turso per-store = distinct products with an offer at
            that store; D1 catalog.store = best-price store. Numbers differ
            slightly; the Worker's 6-hourly reconcileCounters() overwrites with
            exact D1 values. Turso per-category NULL -> 'other'.
  --exact   Exact values from one D1 scan via the REST query API (~55k row-reads
            once). Use after --turso (or alone) for immediately-exact counters.
  --apply-migration  CREATE TABLE IF NOT EXISTS catalog_counters (0017) via REST.

Run only AFTER the daily D1 read quota resets (00:00 UTC = 02:00 Cairo): while
exhausted, every table query errors. All Cloudflare calls go through the
card-free custom.cloudflare surrogate (cf_post pattern); Turso uses the DB
token file. No secret is ever printed.
"""
import argparse
import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

ACCOUNT = "d8144ffa208839893795dbac81f2438f"  # safqaeg
DB_ID = "63fe0a16-276c-493c-9889-d7c971422783"  # safqa
TURSO_URL = "https://safqa-catalog-om3r.aws-eu-central-1.turso.io/v2/pipeline"
TURSO_TOKEN_FILE = Path.home() / "workspace/creds/turso_db_token.txt"
SET = "INSERT INTO catalog_counters (key, n) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET n = excluded.n"


def d1(sql: str, params: list | None = None) -> dict:
    body = {"sql": sql}
    if params is not None:
        body["params"] = params
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{DB_ID}/query",
        data=json.dumps(body).encode(), method="POST")
    req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.cloudflare", allowed_hosts=["api.cloudflare.com"])
    with urllib.request.urlopen(req, timeout=120) as resp:
        return read_json_response(resp)


def turso(sqls: list[str]) -> list[list[list]]:
    token = TURSO_TOKEN_FILE.read_text().strip()
    payload = {"requests": [{"type": "execute", "stmt": {"sql": s}} for s in sqls] + [{"type": "close"}]}
    req = urllib.request.Request(TURSO_URL, data=json.dumps(payload).encode(), method="POST")
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = json.loads(resp.read().decode())
    out = []
    for r in data["results"]:
        if r.get("type") != "ok":
            raise RuntimeError(f"Turso error: {json.dumps(r)[:300]}")
        res = r["response"].get("result")
        if res:
            out.append([[c.get("value") if isinstance(c, dict) else c for c in row] for row in res["rows"]])
    return out


def seed(products: int, offers: int, stores: list, cats: list, source: int) -> None:
    import time
    rows = [("products", products), ("offers", offers)]
    rows += [(f"store:{s}", int(n)) for s, n in stores]
    rows += [(f"cat:{c or 'other'}", int(n)) for c, n in cats]
    rows += [("seeded_at", int(time.time())), ("seeded_src", source)]
    for k, n in rows:
        r = d1(SET, [k, n])
        if not r.get("success"):
            raise RuntimeError(f"seed failed at {k}: {json.dumps(r)[:300]}")
    print(f"seeded {len(rows)} counter rows (products={products}, offers={offers}, stores={len(stores)}, cats={len(cats)}, source={source})")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--turso", action="store_true")
    ap.add_argument("--exact", action="store_true")
    ap.add_argument("--apply-migration", action="store_true")
    a = ap.parse_args()
    if a.apply_migration:
        r = d1("CREATE TABLE IF NOT EXISTS catalog_counters (key TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID")
        print("migration 0017:", "ok" if r.get("success") else json.dumps(r)[:300])
        if not r.get("success"):
            return 1
    if a.turso:
        tot, cats, stores = turso([
            "SELECT (SELECT COUNT(*) FROM products), (SELECT COUNT(*) FROM offers)",
            "SELECT category, COUNT(*) FROM products GROUP BY category",
            "SELECT store, COUNT(DISTINCT product_id) FROM offers GROUP BY store",
        ])
        seed(int(tot[0][0]), int(tot[0][1]), stores, cats, source=2)
    if a.exact:
        tot = d1("SELECT COUNT(*) AS products, COALESCE(SUM(n_offers),0) AS offers FROM catalog")["result"][0]["results"][0]
        stores = d1("SELECT store, COUNT(*) AS n FROM catalog GROUP BY store")["result"][0]["results"]
        cats = d1("SELECT category, COUNT(*) AS n FROM catalog GROUP BY category")["result"][0]["results"]
        seed(int(tot["products"]), int(tot["offers"]),
             [(r["store"], r["n"]) for r in stores], [(r["category"], r["n"]) for r in cats], source=1)
    if not (a.apply_migration or a.turso or a.exact):
        ap.print_help()
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
