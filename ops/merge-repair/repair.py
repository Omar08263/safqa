"""Run repair.mjs with the custom.cloudflare surrogate token (never printed)."""
import os, subprocess, sys
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import dynamic_credential_entry

def main() -> int:
    entry = dynamic_credential_entry("custom.cloudflare")
    env = dict(os.environ)
    env["CLOUDFLARE_API_TOKEN"] = str(entry["surrogate"]).strip()
    here = os.path.dirname(os.path.abspath(__file__))
    return subprocess.run(["node", os.path.join(here, "repair.mjs"), *sys.argv[1:]], env=env).returncode

if __name__ == "__main__":
    raise SystemExit(main())
