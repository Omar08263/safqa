#!/usr/bin/env node
// 🪞 Publish the static failover snapshot (deploy/fallback/build-static.mjs output) to read-only mirrors that live
// OUTSIDE Cloudflare, so the browser can still fall back when Pages itself is unreachable:
//   GitHub  → served by jsDelivr   https://cdn.jsdelivr.net/gh/<MIRROR_GH_REPO>@main/v5/…
//   Hugging Face dataset           https://huggingface.co/datasets/<MIRROR_HF_REPO>/resolve/main/v5/…
// The snapshot is the same public catalog the site already shows (no secrets, no PII). Uses the git / hf CLIs that are
// already logged in on the box; creating the repos is a one-time owner step (see docs/db-failover.md).
// Usage: MIRROR_GH_REPO=Omar08263/safqa-snapshot [MIRROR_HF_REPO=user/safqa-snapshot] node deploy/fallback/publish-mirrors.mjs
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SRC = process.env.OUT || join(homedir(), '.safqa/pages-assets/fb/v5');
if (!existsSync(join(SRC, 'meta.json'))) { console.error('mirrors: no snapshot at', SRC, '— run build-static.mjs first'); process.exit(1); }
const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

const gh = process.env.MIRROR_GH_REPO;
if (gh) {
  const dir = join(homedir(), '.safqa/mirror', gh.replace('/', '__'));
  if (!existsSync(join(dir, '.git'))) { mkdirSync(dir, { recursive: true }); sh('git', ['clone', '--depth', '1', `https://github.com/${gh}.git`, dir]); }
  else sh('git', ['pull', '--rebase', '-q'], dir);
  rmSync(join(dir, 'v5'), { recursive: true, force: true }); cpSync(SRC, join(dir, 'v5'), { recursive: true });
  writeFileSync(join(dir, 'README.md'), '# safqa-snapshot\n\nRead-only failover mirror of the public Safqa catalog (generated; see docs/db-failover.md in the main repo).\n');
  sh('git', ['add', '-A'], dir);
  if (sh('git', ['status', '--porcelain'], dir).trim()) { sh('git', ['commit', '-q', '-m', `snapshot ${new Date().toISOString()}`], dir); sh('git', ['push', '-q'], dir); console.log('github mirror pushed → https://cdn.jsdelivr.net/gh/' + gh + '@main/v5/meta.json'); }
  else console.log('github mirror: unchanged');
}
const hf = process.env.MIRROR_HF_REPO;
if (hf) { sh('hf', ['upload', hf, SRC, 'v5', '--repo-type', 'dataset', '--commit-message', `snapshot ${new Date().toISOString()}`]); console.log('hf mirror pushed → https://huggingface.co/datasets/' + hf + '/resolve/main/v5/meta.json'); }
if (!gh && !hf) console.log('mirrors: set MIRROR_GH_REPO and/or MIRROR_HF_REPO');
