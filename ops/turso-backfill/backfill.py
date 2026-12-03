#!/usr/bin/env python3
"""Backfill D1 catalog -> Turso products/offers (Phase ب, Safqa 2026-12-02).

Idempotent + delta-safe: same guarded writes as the hunter dual-write
(products INSERT DO NOTHING; offers INSERT DO NOTHING + guarded price/stock
UPDATEs). Re-running writes ~0 rows for unchanged data. Measures Turso
rows_written before/after via the Platform API and reports rows/item.

Auth: Cloudflare via the custom.cloudflare surrogate; Turso DB token minted
in-process via the Platform API (custom.turso surrogate) — never printed,
filed, or logged.

Usage:
  backfill.py --account <cf-account> --db <d1-uuid> [--limit N] [--dry-run]
              [--state <file>] [--batch 200]
"""
import argparse, json, sys, urllib.request, urllib.error
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

TURSO_ORG = "om3r"
TURSO_DB = "safqa-catalog"
TURSO_HOST = "safqa-catalog-om3r.aws-eu-central-1.turso.io"
COLS = "id,mkey,title,title_ar,brand,category,image,gtin,cond,price,list_price,store,url,in_stock,offers,first_seen,updated_at,checked_at"

def cf_query(account, db, sql):
    body = json.dumps({"sql": sql}).encode()
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{db}/query",
        data=body, method="POST", headers={"Content-Type": "application/json"})
    add_surrogate_to_request(req, "custom.cloudflare", allowed_hosts=["api.cloudflare.com"])
    with urllib.request.urlopen(req, timeout=120) as resp:
        d = read_json_response(resp)
    if not d.get("success"):
        raise RuntimeError(f"D1 query failed: {json.dumps(d.get('errors'))[:300]}")
    return d["result"][0]["results"]

def turso_platform(method, path, body=None):
    req = urllib.request.Request(
        f"https://api.turso.tech{path}",
        data=json.dumps(body).encode() if body is not None else None,
        method=method, headers={"Content-Type": "application/json"})
    add_surrogate_to_request(req, "custom.turso", allowed_hosts=["api.turso.tech"])
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)

def turso_usage():
    d = turso_platform("GET", f"/v1/organizations/{TURSO_ORG}/usage")
    return d["total"]["rows_written"], d["total"]["rows_read"]

def arg(v):
    if v is None: return {"type": "null"}
    if isinstance(v, bool): return {"type": "integer", "value": "1" if v else "0"}
    if isinstance(v, int): return {"type": "integer", "value": str(v)}
    if isinstance(v, float): return {"type": "float", "value": v}
    return {"type": "text", "value": str(v)}

def build_requests(rows):
    reqs = []
    for r in rows:
        reqs.append({"type": "execute", "stmt": {
            "sql": "INSERT INTO products (id,mkey,title,title_ar,brand,category,image,gtin,cond,first_seen,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, title_ar=excluded.title_ar, brand=excluded.brand, category=excluded.category, image=excluded.image, updated_at=excluded.updated_at WHERE products.title IS NOT excluded.title OR products.title_ar IS NOT excluded.title_ar OR products.category IS NOT excluded.category OR products.image IS NOT excluded.image",
            "args": [arg(r["id"]), arg(r.get("mkey") or r["id"]), arg((r.get("title") or "")[:200]), arg(r.get("title_ar")), arg(r.get("brand")), arg(r.get("category")), arg(r.get("image")), arg(r.get("gtin")), arg(r.get("cond") or "new"), arg(r.get("first_seen")), arg(r.get("updated_at"))]}})
        offers = []
        try:
            offers = json.loads(r.get("offers") or "[]")
        except Exception:
            offers = []
        if not offers and r.get("price") and r.get("store") and r.get("url"):
            offers = [{"s": r["store"], "u": r["url"], "p": r["price"], "l": r.get("list_price"), "k": r.get("in_stock", 1), "t": r.get("checked_at") or r.get("updated_at")}]
        for o in offers:
            if not o.get("u") or not o.get("s") or o.get("p") is None: continue
            lp = o.get("l") if (o.get("l") and o["l"] > o["p"]) else None
            ks = 1 if o.get("k") else 0
            at = o.get("t") or r.get("updated_at")
            reqs.append({"type": "execute", "stmt": {
                "sql": "INSERT INTO offers (product_id,store,url,price,list_price,in_stock,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(product_id,url) DO NOTHING",
                "args": [arg(r["id"]), arg(o["s"]), arg(o["u"]), arg(o["p"]), arg(lp), arg(ks), arg(at)]}})
            reqs.append({"type": "execute", "stmt": {
                "sql": "UPDATE offers SET price=?, list_price=?, updated_at=? WHERE product_id=? AND url=? AND (price IS NOT ? OR list_price IS NOT ?)",
                "args": [arg(o["p"]), arg(lp), arg(at), arg(r["id"]), arg(o["u"]), arg(o["p"]), arg(lp)]}})
            reqs.append({"type": "execute", "stmt": {
                "sql": "UPDATE offers SET in_stock=?, updated_at=? WHERE product_id=? AND url=? AND in_stock IS NOT ?",
                "args": [arg(ks), arg(at), arg(r["id"]), arg(o["u"]), arg(ks)]}})
    return reqs

def turso_pipeline(jwt, reqs):
    body = json.dumps({"requests": reqs + [{"type": "close"}]}).encode()
    req = urllib.request.Request(f"https://{TURSO_HOST}/v2/pipeline", data=body, method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {jwt}"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        d = json.load(resp)
    bad = [x for x in d.get("results", []) if x.get("type") == "error"]
    if bad:
        raise RuntimeError(f"turso pipeline error: {bad[0].get('error', {}).get('message')}")
    return len(reqs)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--account", required=True)
    ap.add_argument("--db", required=True)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--batch", type=int, default=200)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--state", default="")
    a = ap.parse_args()

    last_id = ""
    if a.state:
        try:
            last_id = json.load(open(a.state)).get("last_id", "")
        except Exception:
            last_id = ""
    w0, r0 = turso_usage()
    print(f"turso usage before: rows_written={w0} rows_read={r0}")
    jwt = None
    if not a.dry_run:
        jwt = turso_platform("POST", f"/v1/organizations/{TURSO_ORG}/databases/{TURSO_DB}/auth/tokens",
                             {"expiration": "2h", "authorization": "full-access"})["jwt"]
    total = 0
    while True:
        sql = f"SELECT {COLS} FROM catalog WHERE id > '{last_id}' ORDER BY id LIMIT {a.batch}"
        rows = cf_query(a.account, a.db, sql)
        if not rows: break
        reqs = build_requests(rows)
        if a.dry_run:
            print(f"dry-run batch: {len(rows)} products -> {len(reqs)} statements (last {rows[-1]['id']})")
        else:
            # pipeline in chunks of 400 statements
            for i in range(0, len(reqs), 400):
                turso_pipeline(jwt, reqs[i:i+400])
        total += len(rows)
        last_id = rows[-1]["id"]
        if a.state:
            json.dump({"last_id": last_id, "total": total}, open(a.state, "w"))
        print(f"progress: {total} products (last {last_id})")
        if a.limit and total >= a.limit: break
        if len(rows) < a.batch: break
    w1, r1 = turso_usage()
    dw = w1 - w0
    print(f"DONE products={total} rows_written_delta={dw} rows_per_item={dw/total:.2f}" if total else "DONE products=0")
    print(f"turso usage after: rows_written={w1} rows_read={r1}")

if __name__ == "__main__":
    main()
