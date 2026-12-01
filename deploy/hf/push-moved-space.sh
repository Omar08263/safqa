#!/usr/bin/env bash
# The old Hugging Face Space (https://safqa-eg-safqa.static.hf.space) is disconnected since 2026-12-01:
# every path redirects to https://safqaeg.pages.dev, no data/media mirror, and demo/snapshot.json is a stub that
# tells pre-5.2 app builds to update. Source: deploy/hf/space/. Run only when that folder changes.
# Needs HF_TOKEN (e.g. `. ~/.hf_env`) and the `hf` CLI.
set -euo pipefail
cd "$(dirname "$0")"
SPACE="${SPACE:-safqa-eg/safqa}"
hf upload "$SPACE" space . --type space --delete '*' --commit-message "Safqa moved to safqaeg.pages.dev (disconnected redirect)"
