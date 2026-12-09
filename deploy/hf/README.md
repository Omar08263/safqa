# deploy/hf (legacy local pipeline)

Live site: https://safqaeg.pages.dev (Cloudflare Pages) · admin Hub: https://safqa-admin.pages.dev · API: https://safqa-api.safqaeg.workers.dev.

The old Hugging Face Space no longer exists (deleted 2026-12-09); nothing here deploys to it any more.
What is left is the local data tooling used by `deploy/pages/deploy.sh`: `record-snapshot.mjs`, `build-media.py`,
`refresh-live.sh` (local crawl -> snapshot -> Pages) and the single-container `Dockerfile`/`start.sh`.
